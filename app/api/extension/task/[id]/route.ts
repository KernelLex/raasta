import { z } from "zod";
import { fail, json, withExtension } from "@/lib/extension/auth";

/** Task progress for the side panel (it has no Realtime session, so it polls). */
export const GET = withExtension<{ id: string }>(async ({ db, userId }, { id }) => {
  if (!z.uuid().safeParse(id).success) return fail("Not found", 404);
  const { data } = await db.from("tasks").select("status, progress, message").eq("id", id).eq("user_id", userId).maybeSingle();
  return data ? json({ status: data.status, progress: data.progress ?? 0, message: data.message }) : fail("Not found", 404);
});
