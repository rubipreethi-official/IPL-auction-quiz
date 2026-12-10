import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import {
  QUESTION_TYPES,
  SCORING_CONSTANTS,
  type CreateQuestionInput,
  type QuestionDto,
  type QuestionType,
} from "@ipl-quiz/shared";

interface QuestionEditorModalProps {
  initial?: QuestionDto | null;
  saving: boolean;
  onClose: () => void;
  onSave: (input: CreateQuestionInput) => Promise<void>;
}

export function QuestionEditorModal({
  initial,
  saving,
  onClose,
  onSave,
}: QuestionEditorModalProps) {
  const [type, setType] = useState<QuestionType>(initial?.type ?? "MCQ");
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  const [imageUrl, setImageUrl] = useState(initial?.imageUrl ?? "");
  const [options, setOptions] = useState<string[]>(() => {
    if (initial && (initial.type === "MCQ" || initial.type === "IMAGE")) {
      return [
        initial.options[0] ?? "",
        initial.options[1] ?? "",
        initial.options[2] ?? "",
        initial.options[3] ?? "",
      ];
    }
    return ["", "", "", ""];
  });
  const [correctIndex, setCorrectIndex] = useState<number>(
    initial?.correctAnswer.kind === "OPTION_INDEX" ? initial.correctAnswer.index : 0,
  );
  const [correctBool, setCorrectBool] = useState<boolean>(
    initial?.correctAnswer.kind === "BOOLEAN" ? initial.correctAnswer.value : true,
  );
  const [priceTarget, setPriceTarget] = useState<string>(
    initial?.correctAnswer.kind === "PRICE" ? String(initial.correctAnswer.target) : "10",
  );
  const [priceUnit, setPriceUnit] = useState<string>(
    initial?.correctAnswer.kind === "PRICE" ? initial.correctAnswer.unit : "Cr",
  );
  const [durationSec, setDurationSec] = useState<number>(
    initial?.durationSec ?? SCORING_CONSTANTS.DEFAULT_QUESTION_DURATION_SEC,
  );
  const [basePoints, setBasePoints] = useState<number>(
    initial?.basePoints ?? SCORING_CONSTANTS.BASE_CORRECT_POINTS,
  );
  const [isPowerplay, setIsPowerplay] = useState<boolean>(initial?.isPowerplay ?? false);
  const [explanation, setExplanation] = useState<string>(initial?.explanation ?? "");
  const [localError, setLocalError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLocalError(null);

    let payload: CreateQuestionInput;
    if (type === "MCQ" || type === "IMAGE") {
      const cleanedOpts = options.map((o) => o.trim());
      if (cleanedOpts.some((o) => o.length === 0)) {
        setLocalError("All 4 answer options are required.");
        return;
      }
      if (type === "IMAGE" && !imageUrl.trim()) {
        setLocalError("Image URL is required for IMAGE questions.");
        return;
      }
      payload = {
        type,
        prompt: prompt.trim(),
        imageUrl: type === "IMAGE" ? imageUrl.trim() : null,
        options: cleanedOpts,
        correctAnswer: { kind: "OPTION_INDEX", index: correctIndex },
        durationSec,
        basePoints,
        isPowerplay,
        explanation: explanation.trim(),
      };
    } else if (type === "TRUE_FALSE") {
      payload = {
        type,
        prompt: prompt.trim(),
        imageUrl: null,
        options: ["True", "False"],
        correctAnswer: { kind: "BOOLEAN", value: correctBool },
        durationSec,
        basePoints,
        isPowerplay,
        explanation: explanation.trim(),
      };
    } else {
      const targetNum = Number(priceTarget);
      if (!Number.isFinite(targetNum) || targetNum < 0) {
        setLocalError("Enter a valid non-negative target price.");
        return;
      }
      payload = {
        type,
        prompt: prompt.trim(),
        imageUrl: null,
        options: [],
        correctAnswer: {
          kind: "PRICE",
          target: targetNum,
          unit: priceUnit.trim() || "Cr",
          toleranceRatio: SCORING_CONSTANTS.GUESS_PRICE_TOLERANCE_RATIO,
        },
        durationSec,
        basePoints,
        isPowerplay,
        explanation: explanation.trim(),
      };
    }

    await onSave(payload);
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4">
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-700 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <h2 className="text-lg font-bold text-white">
            {initial ? "Edit Question" : "Add Question"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          {localError && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {localError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300">Question Type</label>
              <select
                value={type}
                onChange={(e) => setType(e.target.value as QuestionType)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              >
                {QUESTION_TYPES.map((qt) => (
                  <option key={qt} value={qt}>
                    {qt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Timer (sec)</label>
              <input
                type="number"
                min={SCORING_CONSTANTS.MIN_QUESTION_DURATION_SEC}
                max={SCORING_CONSTANTS.MAX_QUESTION_DURATION_SEC}
                value={durationSec}
                onChange={(e) => setDurationSec(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300">Base Points</label>
              <input
                type="number"
                min={100}
                max={5000}
                step={50}
                value={basePoints}
                onChange={(e) => setBasePoints(Number(e.target.value))}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-300">Question Prompt</label>
            <textarea
              required
              minLength={3}
              maxLength={500}
              rows={2}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          {type === "IMAGE" && (
            <div>
              <label className="block text-xs font-semibold text-slate-300">Image URL</label>
              <input
                type="url"
                required
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
          )}

          {(type === "MCQ" || type === "IMAGE") && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-300">
                Options (select the correct option)
              </p>
              {[0, 1, 2, 3].map((idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="correctOption"
                    checked={correctIndex === idx}
                    onChange={() => setCorrectIndex(idx)}
                    aria-label={`Mark option ${String.fromCharCode(65 + idx)} correct`}
                  />
                  <span className="w-6 text-xs font-bold text-amber-400">
                    {String.fromCharCode(65 + idx)}
                  </span>
                  <input
                    type="text"
                    required
                    value={options[idx] ?? ""}
                    onChange={(e) => {
                      const next = [...options];
                      next[idx] = e.target.value;
                      setOptions(next);
                    }}
                    placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                    className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                  />
                </div>
              ))}
            </div>
          )}

          {type === "TRUE_FALSE" && (
            <div>
              <p className="text-xs font-semibold text-slate-300">Correct Answer</p>
              <div className="mt-1.5 flex gap-3">
                {[true, false].map((val) => (
                  <button
                    key={String(val)}
                    type="button"
                    onClick={() => setCorrectBool(val)}
                    className={`rounded-xl border px-4 py-2 text-sm font-semibold ${
                      correctBool === val
                        ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                        : "border-slate-700 bg-slate-950 text-slate-300"
                    }`}
                  >
                    {val ? "True" : "False"}
                  </button>
                ))}
              </div>
            </div>
          )}

          {type === "GUESS_PRICE" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300">
                  Target Auction Price
                </label>
                <input
                  type="number"
                  step="0.1"
                  min={0}
                  value={priceTarget}
                  onChange={(e) => setPriceTarget(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300">Unit Label</label>
                <input
                  type="text"
                  maxLength={20}
                  value={priceUnit}
                  onChange={(e) => setPriceUnit(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-300">
              Explanation (shown after reveal)
            </label>
            <textarea
              rows={2}
              maxLength={1000}
              value={explanation}
              onChange={(e) => setExplanation(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-200">
            <input
              type="checkbox"
              checked={isPowerplay}
              onChange={(e) => setIsPowerplay(e.target.checked)}
            />
            Mark as Powerplay round (2x points when Powerplay is enabled)
          </label>

          <div className="flex justify-end gap-2 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:bg-slate-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-amber-500 px-5 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400 disabled:opacity-60"
            >
              {saving ? "Saving..." : "Save Question"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
