import { GoogleGenAI } from "@google/genai";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import {
  SCORING_CONSTANTS,
  createQuestionSchema,
  type DocumentExtractResponse,
  type ExtractedQuestionDraft,
} from "@ipl-quiz/shared";

const GEMINI_EXTRACT_JSON_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    questions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["MCQ", "TRUE_FALSE", "GUESS_PRICE"] },
          prompt: { type: "string" },
          options: { type: "array", items: { type: "string" } },
          correctOptionIndex: { type: "integer" },
          correctBoolean: { type: "boolean" },
          targetPrice: { type: "number" },
          priceUnit: { type: "string" },
          explanation: { type: "string" },
        },
        required: ["type", "prompt"],
      },
    },
  },
  required: ["questions"],
};

interface GeminiExtractedItem {
  type?: string;
  prompt?: string;
  options?: string[];
  correctOptionIndex?: number;
  correctBoolean?: boolean;
  targetPrice?: number;
  priceUnit?: string;
  explanation?: string;
}

export async function extractRawTextFromDoc(buffer: Buffer, filename: string): Promise<string> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".docx")) {
    const res = await mammoth.extractRawText({ buffer });
    return res.value ?? "";
  }
  if (lower.endsWith(".pdf")) {
    const parser = new PDFParse({ data: buffer });
    try {
      const res = await parser.getText();
      return res.text ?? "";
    } finally {
      await parser.destroy();
    }
  }
  if (lower.endsWith(".txt") || lower.endsWith(".md")) {
    return buffer.toString("utf8");
  }
  throw new Error("UNSUPPORTED_DOC_FORMAT");
}

function normalizeDocLine(raw: string): string {
  return raw
    .replace(/\u00A0/g, " ")
    .replace(/\t+/g, " ")
    .replace(/\*\*|__/g, "")
    .replace(/^[•◦▪]\s*/, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeComparable(value: string): string {
  return value
    .toLowerCase()
    .replace(/^\(?[a-d][).:\]]\s*/i, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseLineOptions(line: string): Array<{ idx: number; text: string }> {
  // Check for multiple options packed onto a single line, e.g. "(A) Opt1 (B) Opt2 (C) Opt3 (D) Opt4"
  const multiRegex = /(?:^|\s)(?:\(([A-Da-d])\)|\[([A-Da-d])\]|([A-Da-d])[).:])\s*/g;
  const markers: Array<{ letter: string; start: number; contentStart: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = multiRegex.exec(line)) !== null) {
    const letter = (match[1] ?? match[2] ?? match[3] ?? "").toUpperCase();
    if (!letter) continue;
    markers.push({
      letter,
      start: match.index,
      contentStart: match.index + match[0].length,
    });
  }

  if (markers.length >= 2 && markers[0]?.start === 0) {
    const extracted: Array<{ idx: number; text: string }> = [];
    for (let i = 0; i < markers.length; i++) {
      const cur = markers[i]!;
      const next = markers[i + 1];
      const text = line.slice(cur.contentStart, next ? next.start : line.length).trim();
      const idx = ["A", "B", "C", "D"].indexOf(cur.letter);
      if (idx >= 0 && text.length > 0) {
        extracted.push({ idx, text });
      }
    }
    if (extracted.length >= 2) {
      return extracted;
    }
  }

  const single = line.match(
    /^(?:\(([A-Da-d])\)|\[([A-Da-d])\]|Option\s+([A-Da-d])[:.)-]?|([A-Da-d])[).:\]])\s*(.+)$/i,
  );
  if (single) {
    const letter = (single[1] ?? single[2] ?? single[3] ?? single[4] ?? "").toUpperCase();
    const text = (single[5] ?? "").trim();
    const idx = ["A", "B", "C", "D"].indexOf(letter);
    if (idx >= 0 && text.length > 0) {
      return [{ idx, text }];
    }
  }

  return [];
}

function resolveMcqAnswerIndex(answerToken: string, options: readonly string[]): number {
  const cleaned = answerToken.replace(/^[✓✔*\s]+/, "").trim();

  // 1. Direct option text match (handles "Answer: Gautam Gambhir" when no letter prefix is present)
  const normToken = normalizeComparable(cleaned);
  if (normToken.length > 0) {
    const exactTextIdx = options.findIndex((opt) => normalizeComparable(opt) === normToken);
    if (exactTextIdx >= 0) {
      return exactTextIdx;
    }
  }

  // 2. Letter-based answer formats: "C", "(C) Sachin Tendular", "C. Sachin", "[B]", "Option D"
  const letterMatch = cleaned.match(
    /^(?:\(([A-Da-d])\)|\[([A-Da-d])\]|Option\s*([A-Da-d])(?:[).:\-\s]|$)|([A-Da-d])(?:[).:\-\]]|$))/i,
  );
  const letter = (
    letterMatch?.[1] ??
    letterMatch?.[2] ??
    letterMatch?.[3] ??
    letterMatch?.[4] ??
    ""
  ).toUpperCase();
  if (letter) {
    return ["A", "B", "C", "D"].indexOf(letter);
  }

  return -1;
}

/**
 * Deterministic fallback parser for structured plain-text question sheets.
 * Supports numbered/Q-prefixed questions, multi-line or single-line options (A-D),
 * letter answers ("C", "(C) Text") and text-only answers ("Gautam Gambhir").
 */
export function parseQuestionsFromPlainText(rawText: string): {
  questions: ExtractedQuestionDraft[];
  warnings: string[];
} {
  const lines = rawText
    .split(/\r?\n/)
    .map(normalizeDocLine)
    .filter((l) => l.length > 0);

  const questions: ExtractedQuestionDraft[] = [];
  const warnings: string[] = [];

  let currentPrompt: string | null = null;
  let options: string[] = [];
  let answerToken: string | null = null;
  let explanation = "";

  const flushCurrent = () => {
    if (!currentPrompt) return;

    const compactOptions = options.filter((o) => typeof o === "string" && o.trim().length > 0);
    if (compactOptions.length === 4 && answerToken) {
      const normalizedOptions = [0, 1, 2, 3].map((i) => options[i]!.trim());
      const idx = resolveMcqAnswerIndex(answerToken, normalizedOptions);
      if (idx >= 0) {
        const parsed = createQuestionSchema.safeParse({
          type: "MCQ",
          prompt: currentPrompt,
          imageUrl: null,
          options: normalizedOptions,
          correctAnswer: { kind: "OPTION_INDEX", index: idx },
          durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
          basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
          isPowerplay: false,
          explanation,
        });
        if (parsed.success) {
          questions.push({ ...parsed.data, imageUrl: parsed.data.imageUrl ?? null });
        } else {
          warnings.push(`Skipped question "${currentPrompt.slice(0, 45)}...": validation error.`);
        }
      } else {
        warnings.push(
          `Skipped "${currentPrompt.slice(0, 45)}...": could not read answer letter (${answerToken}).`,
        );
      }
    } else if (compactOptions.length === 0 && answerToken) {
      const lowerAns = answerToken.trim().toLowerCase();
      if (lowerAns === "true" || lowerAns === "false") {
        const parsed = createQuestionSchema.safeParse({
          type: "TRUE_FALSE",
          prompt: currentPrompt,
          imageUrl: null,
          options: ["True", "False"],
          correctAnswer: { kind: "BOOLEAN", value: lowerAns === "true" },
          durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
          basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
          isPowerplay: false,
          explanation,
        });
        if (parsed.success) {
          questions.push({ ...parsed.data, imageUrl: parsed.data.imageUrl ?? null });
        }
      } else {
        const num = Number(answerToken.replace(/[^0-9.]/g, ""));
        if (Number.isFinite(num) && num >= 0 && /\d/.test(answerToken)) {
          const parsed = createQuestionSchema.safeParse({
            type: "GUESS_PRICE",
            prompt: currentPrompt,
            imageUrl: null,
            options: [],
            correctAnswer: {
              kind: "PRICE",
              target: num,
              unit: "Cr",
              toleranceRatio: SCORING_CONSTANTS.GUESS_PRICE_TOLERANCE_RATIO,
            },
            durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
            basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
            isPowerplay: false,
            explanation,
          });
          if (parsed.success) {
            questions.push({ ...parsed.data, imageUrl: parsed.data.imageUrl ?? null });
          }
        } else {
          warnings.push(`Skipped "${currentPrompt.slice(0, 45)}...": missing 4 options or answer.`);
        }
      }
    } else {
      warnings.push(`Skipped "${currentPrompt.slice(0, 45)}...": incomplete options or answer.`);
    }

    currentPrompt = null;
    options = [];
    answerToken = null;
    explanation = "";
  };

  for (const line of lines) {
    const qMatch = line.match(
      /^(?:(?:Question|Q\.?)\s*\d+(?:\s*[).:-]\s*|\s+)|\d+\s*[).:-]\s*)(.+)$/i,
    );
    if (qMatch?.[1]) {
      flushCurrent();
      currentPrompt = qMatch[1].trim();
      continue;
    }

    if (currentPrompt) {
      const parsedOpts = parseLineOptions(line);
      if (parsedOpts.length > 0) {
        for (const item of parsedOpts) {
          options[item.idx] = item.text;
        }
        continue;
      }
    }

    const ansMatch = line.match(
      /^(?:Correct\s+Answer|Answer|Ans\.?|Key)\s*[:-]?\s*(.+)$/i,
    );
    if (ansMatch?.[1] && currentPrompt) {
      answerToken = ansMatch[1].trim();
      continue;
    }

    const expMatch = line.match(/^(?:Explanation|Note|Reason)\s*[:-]\s*(.+)$/i);
    if (expMatch?.[1] && currentPrompt) {
      explanation = expMatch[1].trim();
      continue;
    }

    // Continuation line for multi-line prompt before options begin
    if (currentPrompt && options.length === 0 && !answerToken) {
      currentPrompt = `${currentPrompt} ${line}`;
    }
  }

  flushCurrent();
  return { questions, warnings };
}

export async function extractQuestionsFromDocument(
  buffer: Buffer,
  filename: string,
  geminiOptions?: { apiKey?: string; model?: string },
): Promise<DocumentExtractResponse> {
  const text = await extractRawTextFromDoc(buffer, filename);
  if (text.trim().length === 0) {
    return {
      method: geminiOptions?.apiKey ? "gemini" : "pattern",
      questions: [],
      warnings: ["No readable text was found inside the uploaded document."],
    };
  }

  if (geminiOptions?.apiKey) {
    const ai = new GoogleGenAI({ apiKey: geminiOptions.apiKey });
    const model = geminiOptions.model || "gemini-2.5-flash";
    const prompt = [
      "Extract all quiz questions, options, correct answers, and explanations from the document below.",
      "Rules:",
      "- For MCQ, provide exactly 4 options and 0-based correctOptionIndex (0..3).",
      "- For TRUE_FALSE, set correctBoolean to true or false and leave options empty.",
      "- For GUESS_PRICE (numeric estimate questions), set targetPrice and priceUnit.",
      "- Only extract questions present in the document; do not invent extra questions.",
      "",
      "Document text:",
      text.slice(0, 60_000),
    ].join("\n");

    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: GEMINI_EXTRACT_JSON_SCHEMA,
      },
    });

    const parsedJson = JSON.parse(response.text ?? "{}") as {
      questions?: GeminiExtractedItem[];
    };

    const valid: ExtractedQuestionDraft[] = [];
    const warnings: string[] = [];

    for (const item of parsedJson.questions ?? []) {
      const qType =
        item.type === "TRUE_FALSE" || item.type === "GUESS_PRICE" ? item.type : "MCQ";

      const candidate =
        qType === "MCQ"
          ? {
              type: "MCQ" as const,
              prompt: item.prompt ?? "",
              imageUrl: null,
              options: (item.options ?? []).slice(0, 4),
              correctAnswer: {
                kind: "OPTION_INDEX" as const,
                index: typeof item.correctOptionIndex === "number" ? item.correctOptionIndex : 0,
              },
              durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
              basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
              isPowerplay: false,
              explanation: item.explanation ?? "",
            }
          : qType === "TRUE_FALSE"
            ? {
                type: "TRUE_FALSE" as const,
                prompt: item.prompt ?? "",
                imageUrl: null,
                options: ["True", "False"],
                correctAnswer: {
                  kind: "BOOLEAN" as const,
                  value: Boolean(item.correctBoolean),
                },
                durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
                basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
                isPowerplay: false,
                explanation: item.explanation ?? "",
              }
            : {
                type: "GUESS_PRICE" as const,
                prompt: item.prompt ?? "",
                imageUrl: null,
                options: [],
                correctAnswer: {
                  kind: "PRICE" as const,
                  target: typeof item.targetPrice === "number" ? item.targetPrice : 0,
                  unit: item.priceUnit ?? "Cr",
                  toleranceRatio: SCORING_CONSTANTS.GUESS_PRICE_TOLERANCE_RATIO,
                },
                durationSec: SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
                basePoints: SCORING_CONSTANTS.BASE_CORRECT_POINTS,
                isPowerplay: false,
                explanation: item.explanation ?? "",
              };

      const check = createQuestionSchema.safeParse(candidate);
      if (check.success) {
        valid.push({ ...check.data, imageUrl: check.data.imageUrl ?? null });
      } else {
        warnings.push(
          `Skipped AI-extracted item "${(item.prompt ?? "").slice(0, 40)}...": ${check.error.issues[0]?.message ?? "invalid format"}`,
        );
      }
    }

    return { method: "gemini", questions: valid, warnings };
  }

  const patternRes = parseQuestionsFromPlainText(text);
  const warnings = [...patternRes.warnings];
  if (patternRes.questions.length === 0) {
    warnings.unshift(
      "Could not match numbered questions (1. ... A) ... B) ... C) ... D) ... Answer: B). Set GEMINI_API_KEY in .env for AI extraction of unstructured Word/PDF files.",
    );
  }
  return {
    method: "pattern",
    questions: patternRes.questions,
    warnings,
  };
}
