import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { TaskSnapshot } from "@/components/app/task-progress";
import { EVENTS, inngest } from "@/inngest/client";
import type { Database } from "@/lib/supabase/database.types";
import { createTask, updateTask } from "@/lib/tasks";

type Db = SupabaseClient<Database>;

/**
 * Recomputing a person's matches runs in the background (Inngest "match-user", debounced). Every rematch a person
 * starts (saving preferences, saving the vault) carries a `match_jobs` task, so the dashboard and the jobs list can
 * say "Finding jobs that fit you" and refresh themselves when it's done, instead of showing an empty list.
 */
export const MATCH_TASK = "match_jobs";
/** A task older than this is ignored by the pages (its event may never have been sent). */
const SHOW_FOR_MS = 10 * 60_000;

/**
 * Starts a person's rematch, with its task, after their save has gone through (plus any events that go with it).
 * The save stands even if Inngest can't be reached: the task is closed and the caller says matches refresh later
 * (the nightly crawl rematches everyone). Returns whether matching started.
 */
export async function startRematch(userId: string, also: { name: string; data: Record<string, unknown> }[] = []): Promise<boolean> {
  let taskId: string | null = null;
  try {
    taskId = await createTask(userId, MATCH_TASK, "Starting…");
    await inngest.send([...also, { name: EVENTS.jobsMatchUser, data: { userId, taskId } }]);
    return true;
  } catch (e) {
    console.error(`startRematch: ${e instanceof Error ? e.message : String(e)}`);
    if (taskId) await updateTask(taskId, { status: "failed", progress: 100, message: "Matching couldn't start; your matches refresh tonight." }).catch(() => undefined);
    return false;
  }
}

/** The newest unfinished rematch for this person, if any (read with their own client). */
export async function pendingMatchTask(supabase: Db, userId: string): Promise<TaskSnapshot | null> {
  const { data } = await supabase
    .from("tasks")
    .select("id, status, progress, message")
    .eq("user_id", userId)
    .eq("type", MATCH_TASK)
    .in("status", ["queued", "running"])
    .gte("created_at", new Date(Date.now() - SHOW_FOR_MS).toISOString())
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return data ?? null;
}

/**
 * Moves every unfinished rematch task this run covers: the ones created before the run started (debouncing folds
 * several requests into one run). Later ones belong to the next run. Inngest only (secret-key client).
 */
export async function settleMatchTasks(admin: Db, userId: string, createdBefore: string, patch: { status: "running" | "done" | "failed"; progress: number; message: string }) {
  const { error } = await admin
    .from("tasks")
    .update(patch)
    .eq("user_id", userId)
    .eq("type", MATCH_TASK)
    .in("status", ["queued", "running"])
    .lte("created_at", createdBefore);
  if (error) throw new Error(`settleMatchTasks: ${error.message}`);
}
