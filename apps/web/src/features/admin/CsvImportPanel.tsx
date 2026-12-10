import { useState, type ChangeEvent } from "react";
import { Check, Download, FileSpreadsheet, FileText, Trash2, Upload } from "lucide-react";
import type {
  CsvImportRowError,
  DocumentExtractResponse,
  ExtractedQuestionDraft,
  QuestionDto,
} from "@ipl-quiz/shared";
import { ApiClientError, apiRequest } from "../../lib/api.js";

interface CsvImportPanelProps {
  quizId: string;
  onImported: (questions: QuestionDto[]) => void;
}

export function CsvImportPanel({ quizId, onImported }: CsvImportPanelProps) {
  const [uploading, setUploading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [savingDrafts, setSavingDrafts] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rowErrors, setRowErrors] = useState<CsvImportRowError[]>([]);
  const [extractMethod, setExtractMethod] = useState<"gemini" | "pattern" | null>(null);
  const [extractWarnings, setExtractWarnings] = useState<readonly string[]>([]);
  const [drafts, setDrafts] = useState<ExtractedQuestionDraft[]>([]);

  async function handleSpreadsheetUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setUploading(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    setRowErrors([]);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await apiRequest<{ importedCount: number; questions: QuestionDto[] }>(
        `/api/quizzes/${quizId}/import`,
        {
          method: "POST",
          body: formData,
        },
      );
      setSuccessMsg(`Imported ${res.importedCount} question(s) successfully.`);
      onImported(res.questions);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
        const details = err.details as { rowErrors?: CsvImportRowError[] } | undefined;
        if (Array.isArray(details?.rowErrors)) {
          setRowErrors(details.rowErrors);
        }
      } else {
        setErrorMsg("Failed to upload file.");
      }
    } finally {
      setUploading(false);
    }
  }

  async function handleDocumentExtract(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setExtracting(true);
    setSuccessMsg(null);
    setErrorMsg(null);
    setRowErrors([]);
    setExtractWarnings([]);
    setDrafts([]);

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await apiRequest<DocumentExtractResponse>(
        `/api/quizzes/${quizId}/extract-document`,
        {
          method: "POST",
          body: formData,
        },
      );
      setExtractMethod(res.method);
      setExtractWarnings(res.warnings);
      setDrafts([...res.questions]);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Failed to extract document.");
    } finally {
      setExtracting(false);
    }
  }

  async function handleImportDrafts() {
    if (drafts.length === 0) return;
    setSavingDrafts(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ importedCount: number; questions: QuestionDto[] }>(
        `/api/quizzes/${quizId}/questions/bulk`,
        {
          method: "POST",
          body: JSON.stringify({ questions: drafts }),
        },
      );
      setSuccessMsg(`Imported ${res.importedCount} extracted question(s) into the quiz.`);
      setDrafts([]);
      setExtractWarnings([]);
      setExtractMethod(null);
      onImported(res.questions);
    } catch (err) {
      setErrorMsg(err instanceof ApiClientError ? err.message : "Could not save extracted questions.");
    } finally {
      setSavingDrafts(false);
    }
  }

  return (
    <section className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/60 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <FileSpreadsheet className="h-5 w-5 text-emerald-400" />
          <div>
            <h2 className="text-sm font-bold text-white">
              Bulk Import (CSV / Excel / Word .docx / PDF)
            </h2>
            <p className="text-xs text-slate-400">
              Upload a CSV/XLSX template directly, or upload a Word/PDF document to extract &amp;
              review questions first.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href="/api/quizzes/import-template"
            download="ipl-quiz-template.csv"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-amber-400/60"
          >
            <Download className="h-3.5 w-3.5" />
            CSV Template
          </a>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400">
            <Upload className="h-3.5 w-3.5" />
            {uploading ? "Importing..." : "Upload CSV / XLSX"}
            <input
              type="file"
              accept=".csv,.xlsx"
              disabled={uploading}
              onChange={handleSpreadsheetUpload}
              className="hidden"
            />
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400">
            <FileText className="h-3.5 w-3.5" />
            {extracting ? "Extracting..." : "Extract Word / PDF"}
            <input
              type="file"
              accept=".docx,.pdf,.txt,.md"
              disabled={extracting}
              onChange={handleDocumentExtract}
              className="hidden"
            />
          </label>
        </div>
      </div>

      {successMsg && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
          {successMsg}
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
          <p className="font-semibold">{errorMsg}</p>
          {rowErrors.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-4">
              {rowErrors.map((re, i) => (
                <li key={i}>
                  Row {re.row}
                  {re.field ? ` (${re.field})` : ""}: {re.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {extractWarnings.length > 0 && (
        <div className="rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
          <p className="font-semibold">
            Extraction notes ({extractMethod === "gemini" ? "Gemini AI" : "Pattern Parser"}):
          </p>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {extractWarnings.map((w, idx) => (
              <li key={idx}>{w}</li>
            ))}
          </ul>
        </div>
      )}

      {drafts.length > 0 && (
        <div className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/75 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-bold text-amber-300">
              Preview Extracted Questions ({drafts.length}) —{" "}
              {extractMethod === "gemini" ? "Extracted via Gemini AI" : "Pattern Parser"}
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setDrafts([])}
                className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
              >
                Discard
              </button>
              <button
                type="button"
                disabled={savingDrafts}
                onClick={handleImportDrafts}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-slate-950"
              >
                <Check className="h-3.5 w-3.5" />
                {savingDrafts ? "Saving..." : `Import ${drafts.length} Question(s)`}
              </button>
            </div>
          </div>

          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {drafts.map((d, idx) => (
              <div
                key={idx}
                className="flex items-start justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900 p-3 text-xs"
              >
                <div className="space-y-1">
                  <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-300">
                    {d.type} • {d.basePoints} pts • {d.durationSec}s
                  </span>
                  <p className="font-semibold text-white">{d.prompt}</p>
                  {d.options.length > 0 && (
                    <p className="text-slate-400">
                      Options: {d.options.map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`).join(" | ")}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Remove extracted question"
                  className="rounded p-1 text-rose-300 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
