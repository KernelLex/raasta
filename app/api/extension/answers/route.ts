import { defaultRunDeps } from "@/lib/ai";
import { QuotaExceededError } from "@/lib/ai/errors";
import { runFormAnswers } from "@/lib/ai/tasks/form-answer";
import { classifyQuestion } from "@/lib/applications/questions";
import { standardAnswer } from "@/lib/extension/answers";
import { fail, json, readBody, withExtension } from "@/lib/extension/auth";
import { answersInput, type FormAnswer } from "@/lib/extension/contract";
import { loadProfile, visibleJob } from "@/lib/extension/server";

/**
 * Answers for the custom questions on a form (BUILD.md §12.3 step 3). Sensitive questions are refused
 * without any AI call; standard ones come from the user's own answers; open ones are drafted (form_answer).
 */
export const POST = withExtension(async ({ db, userId, request }) => {
  const body = await readBody(request, answersInput);
  if (!body.ok) return body.response;
  const job = await visibleJob(db, userId, body.data.jobId);
  if (!job) return fail("Not found", 404);
  const { vault, profile } = await loadProfile(db, userId);

  const answers: FormAnswer[] = [];
  const open: { id: string; label: string }[] = [];
  for (const q of body.data.questions) {
    const kind = classifyQuestion(q.label);
    if (kind.kind === "sensitive") answers.push({ id: q.id, kind: "sensitive", answer: null, status: "sensitive", reasons: [] });
    else if (kind.kind === "standard") {
      const answer = standardAnswer(kind.key, q.label, profile);
      answers.push({ id: q.id, kind: "standard", answer: answer || null, status: answer ? "ok" : "missing", reasons: answer ? [] : ["Add this to your standard answers in Raasta."] });
    } else open.push(q);
  }

  if (open.length) {
    if (vault.experiences.length + vault.projects.length === 0) {
      for (const q of open) answers.push({ id: q.id, kind: "open", answer: null, status: "missing", reasons: ["Add experience or projects to your vault first."] });
    } else {
      try {
        const res = await runFormAnswers({ vault, job, questions: open.map((q) => q.label) }, userId, defaultRunDeps());
        res.answers.forEach((a, i) => answers.push({ id: open[i].id, kind: "open", answer: a.answer, status: a.status, reasons: a.reasons }));
      } catch (err) {
        if (err instanceof QuotaExceededError) return fail(err.userMessage, 429);
        throw err;
      }
    }
  }
  const order = new Map(body.data.questions.map((q, i) => [q.id, i]));
  return json({ answers: answers.sort((a, b) => order.get(a.id)! - order.get(b.id)!) });
});
