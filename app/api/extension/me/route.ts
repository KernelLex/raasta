import { json, withExtension } from "@/lib/extension/auth";

/** Popup status: who is connected (first name only). */
export const GET = withExtension(async ({ db, userId, request }) => {
  const { data } = await db.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  return json({ name: (data?.full_name ?? "").split(/\s+/)[0] ?? "", appUrl: new URL(request.url).origin });
});
