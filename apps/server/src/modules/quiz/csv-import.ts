import { parse as parseCsv } from "csv-parse/sync";
import ExcelJS from "exceljs";
import {
  SCORING_CONSTANTS,
  createQuestionSchema,
  csvQuestionRowSchema,
  type CreateQuestionInput,
  type CsvImportRowError,
  type QuestionCorrectAnswer,
} from "@ipl-quiz/shared";

export const IMPORT_TEMPLATE_CSV = [
  "type,prompt,optionA,optionB,optionC,optionD,correct,durationSec,basePoints,isPowerplay,imageUrl,explanation",
  'MCQ,"Which phase of a T20 innings has strict fielding restrictions inside the 30-yard circle?",Powerplay,Death Overs,Super Over,Middle Overs,A,30,1000,false,,"Only 2 fielders are allowed outside the 30-yard circle during Powerplay."',
  'TRUE_FALSE,"A player can use a Right to Match card once per quiz match.",,,,,true,30,1000,false,,"RTM unlocks a second chance if your first tap was wrong."',
  'GUESS_PRICE,"Guess the marquee capped player base price bracket (in INR Crores).",,,,,2,30,1000,true,,"The top base price bracket is 2 Cr."',
  'IMAGE,"Identify the stadium zone highlighted in this diagram.",Inner Circle,Boundary Rope,Sightscreen,Dugout,A,30,1000,false,https://example.invalid/assets/pitch.svg,"Replace with your own hosted diagram image URL."',
].join("\n");

const OPTION_LETTER_INDEX: Record<string, number> = {
  A: 0,
  B: 1,
  C: 2,
  D: 3,
};

function parseCorrectAnswer(
  type: "MCQ" | "TRUE_FALSE" | "GUESS_PRICE" | "IMAGE",
  rawCorrect: string,
): { ok: true; value: QuestionCorrectAnswer } | { ok: false; message: string } {
  const trimmed = rawCorrect.trim();
  if (type === "MCQ" || type === "IMAGE") {
    const idx = OPTION_LETTER_INDEX[trimmed.toUpperCase()];
    if (idx === undefined) {
      return { ok: false, message: "For MCQ/IMAGE, 'correct' must be A, B, C, or D." };
    }
    return { ok: true, value: { kind: "OPTION_INDEX", index: idx } };
  }

  if (type === "TRUE_FALSE") {
    const lower = trimmed.toLowerCase();
    if (lower !== "true" && lower !== "false") {
      return { ok: false, message: "For TRUE_FALSE, 'correct' must be true or false." };
    }
    return { ok: true, value: { kind: "BOOLEAN", value: lower === "true" } };
  }

  const [rawNum, rawUnit, rawTol] = trimmed.split("|").map((s) => s.trim());
  const target = Number(rawNum);
  if (!Number.isFinite(target) || target < 0) {
    return {
      ok: false,
      message: "For GUESS_PRICE, 'correct' must be a non-negative number (e.g. 27 or 27|Cr|0.25).",
    };
  }
  const toleranceRatio = rawTol ? Number(rawTol) : SCORING_CONSTANTS.GUESS_PRICE_TOLERANCE_RATIO;
  if (!Number.isFinite(toleranceRatio) || toleranceRatio <= 0 || toleranceRatio > 1) {
    return { ok: false, message: "Price tolerance ratio must be between 0.01 and 1." };
  }

  return {
    ok: true,
    value: {
      kind: "PRICE",
      target,
      unit: rawUnit && rawUnit.length > 0 ? rawUnit : "Cr",
      toleranceRatio,
    },
  };
}

function normalizeRowKeys(rawRow: Record<string, unknown>): Record<string, unknown> {
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawRow)) {
    const cleanKey = key.trim();
    if (cleanKey.length > 0) {
      normalized[cleanKey] = typeof value === "string" ? value.trim() : value;
    }
  }
  return normalized;
}

async function extractSpreadsheetRows(
  buffer: Buffer,
  filename: string,
): Promise<Array<Record<string, unknown>>> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".csv")) {
    const records = parseCsv(buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      bom: true,
    }) as Array<Record<string, unknown>>;
    return records.map(normalizeRowKeys);
  }

  if (lower.endsWith(".xlsx")) {
    const workbook = new ExcelJS.Workbook();
    // ExcelJS accepts Uint8Array/ArrayBuffer cleanly without Buffer subtype mismatches
    const arrayBuffer = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength,
    ) as ArrayBuffer;
    await workbook.xlsx.load(arrayBuffer);
    const worksheet = workbook.worksheets[0];
    if (!worksheet) {
      return [];
    }

    const headerRow = worksheet.getRow(1);
    const headers: string[] = [];
    headerRow.eachCell({ includeEmpty: true }, (cell, colNum) => {
      headers[colNum] = String(cell.text ?? "").trim();
    });

    const rows: Array<Record<string, unknown>> = [];
    worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, unknown> = {};
      let hasValue = false;
      for (let col = 1; col < headers.length; col++) {
        const header = headers[col];
        if (!header) continue;
        const cellVal = row.getCell(col).text ?? "";
        const trimmed = String(cellVal).trim();
        if (trimmed.length > 0) hasValue = true;
        obj[header] = trimmed;
      }
      if (hasValue) {
        rows.push(obj);
      }
    });
    return rows;
  }

  throw new Error("UNSUPPORTED_FORMAT");
}

export async function parseQuestionImportFile(
  buffer: Buffer,
  filename: string,
): Promise<{ questions: CreateQuestionInput[]; errors: CsvImportRowError[] }> {
  const rawRows = await extractSpreadsheetRows(buffer, filename);
  const questions: CreateQuestionInput[] = [];
  const errors: CsvImportRowError[] = [];

  if (rawRows.length === 0) {
    errors.push({ row: 1, message: "The uploaded file contains no question rows." });
    return { questions, errors };
  }

  for (let i = 0; i < rawRows.length; i++) {
    const spreadsheetRow = i + 2;
    const rawRow = rawRows[i];
    if (!rawRow) continue;

    // Clean empty optional strings so Zod defaults kick in cleanly
    const cleaned: Record<string, unknown> = { ...rawRow };
    if (cleaned.durationSec === "") delete cleaned.durationSec;
    if (cleaned.basePoints === "") delete cleaned.basePoints;
    if (cleaned.isPowerplay === "") delete cleaned.isPowerplay;

    const rowParsed = csvQuestionRowSchema.safeParse(cleaned);
    if (!rowParsed.success) {
      for (const issue of rowParsed.error.issues) {
        errors.push({
          row: spreadsheetRow,
          field: issue.path.join(".") || undefined,
          message: issue.message,
        });
      }
      continue;
    }

    const rowData = rowParsed.data;
    const correctRes = parseCorrectAnswer(rowData.type, rowData.correct);
    if (!correctRes.ok) {
      errors.push({ row: spreadsheetRow, field: "correct", message: correctRes.message });
      continue;
    }

    const options =
      rowData.type === "MCQ" || rowData.type === "IMAGE"
        ? [rowData.optionA, rowData.optionB, rowData.optionC, rowData.optionD].filter(
            (opt) => opt.length > 0,
          )
        : rowData.type === "TRUE_FALSE"
          ? ["True", "False"]
          : [];

    const candidate = {
      type: rowData.type,
      prompt: rowData.prompt,
      imageUrl: rowData.imageUrl.length > 0 ? rowData.imageUrl : null,
      options,
      correctAnswer: correctRes.value,
      durationSec: rowData.durationSec,
      basePoints: rowData.basePoints,
      isPowerplay: rowData.isPowerplay,
      explanation: rowData.explanation,
    };

    const questionParsed = createQuestionSchema.safeParse(candidate);
    if (!questionParsed.success) {
      for (const issue of questionParsed.error.issues) {
        errors.push({
          row: spreadsheetRow,
          field: issue.path.join(".") || undefined,
          message: issue.message,
        });
      }
      continue;
    }

    questions.push(questionParsed.data);
  }

  return { questions, errors };
}
