import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/database.types";

/**
 * Long-running work reports progress through the `tasks` table; the UI subscribes with
 * Supabase Realtime (BUILD.md §6). Only the server writes these rows.
 */
export type TaskStatus = "queued" | "running" | "done" | "failed";

export async function createTask(userId: string, type: string, message = "Queued"): Promise<string> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from("tasks")
    .insert({ user_id: userId, type, status: "queued", progress: 0, message })
    .select("id")
    .single();
  if (error || !data) throw new Error(`createTask failed: ${error?.message}`);
  return data.id;
}

export async function updateTask(
  taskId: string,
  patch: { status?: TaskStatus; progress?: number; message?: string; result?: Json },
): Promise<void> {
  const admin = createAdminClient();
  const { error } = await admin.from("tasks").update(patch).eq("id", taskId);
  if (error) throw new Error(`updateTask failed: ${error.message}`);
}
