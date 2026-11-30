import { AlertTriangle } from "lucide-react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/app/page-header";
import { Chip } from "@/components/ui/chip";
import { VaultEditor } from "@/components/vault/vault-editor";
import { requireUser } from "@/lib/auth/roles";
import { createClient } from "@/lib/supabase/server";
import { mergeDrafts, vaultDraftSchema } from "@/lib/vault/draft";
import { loadVaultDraft } from "@/lib/vault/store";

export const metadata: Metadata = { title: "Check your resume" };

type Flags = {
  multi_column?: boolean;
  uses_tables?: boolean;
  uses_images_or_icons?: boolean;
  contact_in_header_footer?: boolean;
  text_extractable?: boolean;
  nonstandard_section_names?: string[];
};

/** Plain-language notes about how an ATS will see the original file. */
function layoutNotes(f: Flags): string[] {
  const notes: string[] = [];
  if (f.text_extractable === false) notes.push("This looks like a scan, so many hiring systems can't read its text.");
  if (f.multi_column) notes.push("Two-column layouts are often read out of order by hiring systems.");
  if (f.uses_tables) notes.push("Content inside tables can get scrambled by hiring systems.");
  if (f.uses_images_or_icons) notes.push("Icons and images are skipped by hiring systems.");
  if (f.contact_in_header_footer) notes.push("Contact details in the page header or footer are often missed.");
  if (f.nonstandard_section_names?.length) notes.push(`Unusual section names: ${f.nonstandard_section_names.join(", ")}.`);
  return notes;
}

export default async function ReviewPage({ params }: { params: Promise<{ uploadId: string }> }) {
  const { uploadId } = await params;
  const user = await requireUser();
  const supabase = await createClient();

  const { data: upload } = await supabase
    .from("uploads")
    .select("id, file_name, mime, storage_path, parse_status, parse_result, parseability, extracted_text")
    .eq("id", uploadId)
    .maybeSingle();
  if (!upload) notFound();
  if (upload.parse_status !== "done") redirect("/onboarding");

  const incoming = vaultDraftSchema.safeParse((upload.parse_result as { draft?: unknown } | null)?.draft);
  if (!incoming.success) redirect("/onboarding");
  const current = await loadVaultDraft(supabase, user.id);
  const merged = mergeDrafts(current, incoming.data);

  const isPdf = upload.mime === "application/pdf";
  const signed = isPdf ? await supabase.storage.from("uploads").createSignedUrl(upload.storage_path, 600) : null;
  const notes = layoutNotes((upload.parseability ?? {}) as Flags);

  return (
    <div data-wide className="flex flex-col gap-6">
      <PageHeader
        title="Check what we found"
        description="Fix anything that's off. We only copied what your resume says, and nothing is saved until you press save."
      />

      {notes.length ? (
        <div className="flex flex-col gap-2 rounded-card border border-border bg-card p-5">
          <p className="text-body font-medium">About your original file</p>
          <ul className="flex flex-col gap-1.5">
            {notes.map((n) => (
              <li key={n} className="flex items-start gap-2 text-body text-muted-foreground">
                <AlertTriangle className="mt-1 size-4 shrink-0 stroke-[1.5] text-warning" aria-hidden />
                {n}
              </li>
            ))}
          </ul>
          <p className="text-meta text-muted-foreground">The resumes we make for you later avoid all of these.</p>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <aside aria-label="Your original resume" className="lg:sticky lg:top-8 lg:self-start">
          <div className="mb-2 flex items-center justify-between gap-2">
            <p className="truncate text-meta text-muted-foreground">{upload.file_name}</p>
            <Chip>Original</Chip>
          </div>
          {isPdf && signed?.data?.signedUrl ? (
            <iframe title="Original resume" src={signed.data.signedUrl} className="h-[75vh] w-full rounded-card border border-border bg-paper shadow-paper" />
          ) : (
            <pre className="h-[75vh] overflow-auto whitespace-pre-wrap rounded-card border border-border bg-paper p-6 font-sans text-meta text-foreground shadow-paper dark:text-background">
              {upload.extracted_text}
            </pre>
          )}
        </aside>
        <VaultEditor initial={merged} mode="review" />
      </div>
    </div>
  );
}
