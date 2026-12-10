import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowDown, ArrowLeft, ArrowUp, Edit2, Plus, Save, Trash2, Zap } from "lucide-react";
import type { CreateQuestionInput, QuestionDto, QuizDetailDto } from "@ipl-quiz/shared";
import { ApiClientError, apiRequest } from "../../lib/api.js";
import { CsvImportPanel } from "./CsvImportPanel.js";
import { QuestionEditorModal } from "./QuestionEditorModal.js";

export function QuizEditorPage() {
  const { quizId } = useParams<{ quizId: string }>();
  const [quiz, setQuiz] = useState<QuizDetailDto | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [loading, setLoading] = useState(true);
  const [savingMeta, setSavingMeta] = useState(false);
  const [savingQuestion, setSavingQuestion] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [modalState, setModalState] = useState<{ open: boolean; editing: QuestionDto | null }>({
    open: false,
    editing: null,
  });

  const loadQuiz = useCallback(async () => {
    if (!quizId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await apiRequest<{ quiz: QuizDetailDto }>(`/api/quizzes/${quizId}`);
      setQuiz(data.quiz);
      setTitle(data.quiz.title);
      setDescription(data.quiz.description);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to load quiz.");
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    void loadQuiz();
  }, [loadQuiz]);

  async function handleSaveMeta(e: FormEvent) {
    e.preventDefault();
    if (!quizId) return;
    setSavingMeta(true);
    setError(null);
    try {
      const res = await apiRequest<{ quiz: QuizDetailDto }>(`/api/quizzes/${quizId}`, {
        method: "PATCH",
        body: JSON.stringify({ title: title.trim(), description: description.trim() }),
      });
      setQuiz(res.quiz);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save quiz metadata.");
    } finally {
      setSavingMeta(false);
    }
  }

  async function handleSaveQuestion(input: CreateQuestionInput) {
    if (!quizId) return;
    setSavingQuestion(true);
    setError(null);
    try {
      if (modalState.editing) {
        const res = await apiRequest<{ question: QuestionDto }>(
          `/api/quizzes/${quizId}/questions/${modalState.editing.id}`,
          { method: "PATCH", body: JSON.stringify(input) },
        );
        setQuiz((prev) =>
          prev
            ? {
                ...prev,
                questions: prev.questions.map((q) =>
                  q.id === res.question.id ? res.question : q,
                ),
              }
            : prev,
        );
      } else {
        const res = await apiRequest<{ question: QuestionDto }>(`/api/quizzes/${quizId}/questions`, {
          method: "POST",
          body: JSON.stringify(input),
        });
        setQuiz((prev) =>
          prev ? { ...prev, questions: [...prev.questions, res.question] } : prev,
        );
      }
      setModalState({ open: false, editing: null });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to save question.");
    } finally {
      setSavingQuestion(false);
    }
  }

  async function handleDeleteQuestion(questionId: string) {
    if (!quizId || !window.confirm("Delete this question?")) return;
    setError(null);
    try {
      await apiRequest(`/api/quizzes/${quizId}/questions/${questionId}`, { method: "DELETE" });
      await loadQuiz();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Failed to delete question.");
    }
  }

  async function handleMove(index: number, direction: -1 | 1) {
    if (!quizId || !quiz) return;
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= quiz.questions.length) return;

    const reordered = [...quiz.questions];
    const [moved] = reordered.splice(index, 1);
    if (!moved) return;
    reordered.splice(targetIdx, 0, moved);

    setQuiz({ ...quiz, questions: reordered });
    try {
      const res = await apiRequest<{ questions: QuestionDto[] }>(
        `/api/quizzes/${quizId}/questions/reorder`,
        {
          method: "POST",
          body: JSON.stringify({ questionIds: reordered.map((q) => q.id) }),
        },
      );
      setQuiz((prev) => (prev ? { ...prev, questions: res.questions } : prev));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Reorder failed.");
      await loadQuiz();
    }
  }

  if (loading) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-center text-sm text-slate-400">
        Loading quiz editor...
      </main>
    );
  }

  if (!quiz) {
    return (
      <main className="min-h-screen bg-slate-950 p-8 text-center">
        <p className="text-rose-300">{error ?? "Quiz not found."}</p>
        <Link to="/admin" className="mt-4 inline-block text-sm text-amber-300 underline">
          Back to Admin Dashboard
        </Link>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 bg-slate-900/70">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-300 hover:text-amber-300"
          >
            <ArrowLeft className="h-4 w-4" />
            All Quizzes
          </Link>
          <span className="text-xs text-slate-400">{quiz.questions.length} question(s)</span>
        </div>
      </header>

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-200">
            {error}
          </div>
        )}

        <form
          onSubmit={handleSaveMeta}
          className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5"
        >
          <div className="grid gap-3 sm:grid-cols-12">
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-slate-400">Quiz Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs font-semibold text-slate-400">Description</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button
                type="submit"
                disabled={savingMeta}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-sm font-bold text-slate-950 hover:bg-amber-400"
              >
                <Save className="h-4 w-4" />
                {savingMeta ? "Saving" : "Save"}
              </button>
            </div>
          </div>
        </form>

        <CsvImportPanel
          quizId={quiz.id}
          onImported={(imported) =>
            setQuiz((prev) =>
              prev ? { ...prev, questions: [...prev.questions, ...imported] } : prev,
            )
          }
        />

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-bold text-white">Questions</h2>
            <button
              type="button"
              onClick={() => setModalState({ open: true, editing: null })}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-amber-400"
            >
              <Plus className="h-4 w-4" />
              Add Question
            </button>
          </div>

          {quiz.questions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">
              No questions yet. Add one manually or import a CSV / Excel file above.
            </div>
          ) : (
            quiz.questions.map((q, idx) => (
              <article
                key={q.id}
                className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded bg-slate-800 px-2 py-0.5 font-bold text-slate-200">
                      Q{idx + 1}
                    </span>
                    <span className="rounded bg-blue-500/20 px-2 py-0.5 font-semibold text-blue-300">
                      {q.type}
                    </span>
                    <span className="text-slate-400">{q.durationSec}s</span>
                    <span className="text-slate-400">{q.basePoints} pts</span>
                    {q.isPowerplay && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                        <Zap className="h-3 w-3" />
                        Powerplay
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white">{q.prompt}</p>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    aria-label="Move up"
                    className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:border-amber-400/50 disabled:opacity-30"
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === quiz.questions.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    aria-label="Move down"
                    className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:border-amber-400/50 disabled:opacity-30"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setModalState({ open: true, editing: q })}
                    aria-label="Edit question"
                    className="rounded-lg border border-slate-700 p-2 text-slate-200 hover:border-amber-400/50"
                  >
                    <Edit2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteQuestion(q.id)}
                    aria-label="Delete question"
                    className="rounded-lg border border-slate-800 p-2 text-rose-300 hover:border-rose-500/50 hover:bg-rose-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </article>
            ))
          )}
        </section>
      </main>

      {modalState.open && (
        <QuestionEditorModal
          initial={modalState.editing}
          saving={savingQuestion}
          onClose={() => setModalState({ open: false, editing: null })}
          onSave={handleSaveQuestion}
        />
      )}
    </div>
  );
}
