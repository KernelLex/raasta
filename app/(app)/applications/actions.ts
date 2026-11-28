"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { STATUSES } from "@/lib/applications/statuses";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";

/** Tracker mutations (BUILD.md §12.2). RLS keeps every change on the user's own rows. */
const status = z.enum(STATUSES);

export async function moveApplication(id: string, to: z.infer<typeof status>) {
  await requireUser();
  const supabase = await createClient();
  const s = status.parse(to);
  const patch: { status: typeof s; applied_at?: string } = { status: s };
  if (s === "applied") {
    const { data } = await supabase.from("applications").select("applied_at").eq("id", z.uuid().parse(id)).single();
    if (!data?.applied_at) patch.applied_at = new Date().toISOString();
  }
  await supabase.from("applications").update(patch).eq("id", z.uuid().parse(id));
  revalidatePath("/applications");
  revalidatePath("/dashboard");
}

const updateSchema = z.object({
  id: z.uuid(),
  notes: z.string().max(4000).optional(),
  next_action_at: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
});

export async function updateApplication(input: z.input<typeof updateSchema>) {
  await requireUser();
  const { id, ...rest } = updateSchema.parse(input);
  const supabase = await createClient();
  await supabase
    .from("applications")
    .update({ ...(rest.notes !== undefined ? { notes: rest.notes } : {}), ...(rest.next_action_at !== undefined ? { next_action_at: rest.next_action_at ? `${rest.next_action_at}T09:00:00+05:30` : null } : {}) })
    .eq("id", id);
  revalidatePath("/applications");
  revalidatePath("/dashboard");
}

const manualSchema = z.object({
  company: z.string().trim().min(1, "Add the company").max(160),
  role: z.string().trim().min(1, "Add the role").max(160),
  job_url: z.string().trim().max(1000).optional(),
  status: status.default("applied"),
});

/** "Add manually": for jobs applied to outside Raasta. */
export async function addManualApplication(input: z.input<typeof manualSchema>) {
  const user = await requireUser();
  const parsed = manualSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: parsed.error.issues[0]?.message ?? "Check the fields." };
  const supabase = await createClient();
  const { error } = await supabase.from("applications").insert({
    user_id: user.id,
    company: parsed.data.company,
    role: parsed.data.role,
    job_url: parsed.data.job_url || null,
    status: parsed.data.status,
    via: "manual",
    applied_at: parsed.data.status === "saved" || parsed.data.status === "preparing" ? null : new Date().toISOString(),
  });
  if (error) return { ok: false as const, error: "We couldn't add that. Please try again." };
  revalidatePath("/applications");
  return { ok: true as const };
}

export async function deleteApplication(id: string) {
  await requireUser();
  const supabase = await createClient();
  await supabase.from("applications").delete().eq("id", z.uuid().parse(id));
  revalidatePath("/applications");
}
