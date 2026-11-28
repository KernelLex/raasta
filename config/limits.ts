import type { TaskName } from "@/lib/ai/router";

/**
 * Free-user limits per task (BUILD.md §15). Admins bypass these, but NOT the
 * monthly hard cap (DECISIONS.md D-002). Tasks without an entry are only budget-limited.
 */
export type TaskLimit = { day: number; month: number };

export const FREE_TASK_LIMITS: Partial<Record<TaskName, TaskLimit>> = {
  ping: { day: 20, month: 100 },
  ping_grok: { day: 20, month: 100 },
  parse_resume: { day: 3, month: 5 },
  resume_score_rubric: { day: 5, month: 30 },
  career_fit: { day: 2, month: 5 },
  tailor_resume: { day: 10, month: 40 },
  recruiter_critique: { day: 10, month: 60 },
  external_job_fetch: { day: 15, month: 100 },
  external_job_parse: { day: 15, month: 100 },
  application_answers: { day: 30, month: 200 },
  cover_letter: { day: 10, month: 40 },
  cold_email: { day: 10, month: 40 },
  linkedin_note: { day: 10, month: 40 },
  salary_explain: { day: 5, month: 20 },
  salary_web_data: { day: 5, month: 20 },
  company_intel: { day: 5, month: 20 },
  interview_prep: { day: 3, month: 10 },
  interview_feedback: { day: 30, month: 200 },
  learning_roadmap: { day: 2, month: 5 },
  // One call per repo; about two runs of up to 6 repos a day (BUILD.md §15 "GitHub import runs 2/5", D-021).
  github_project_draft: { day: 12, month: 30 },
  form_answer: { day: 50, month: 500 },
  form_answer_long: { day: 50, month: 500 },
};
