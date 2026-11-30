"use client";

import { ChevronDown, ChevronUp, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { saveVaultAction } from "@/app/(app)/vault/actions";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { vaultDraftSchema, type VaultDraft } from "@/lib/vault/draft";

// ── Editor state: the draft plus a stable React key on every list item ──
type K = { _k: string };
type Bullet = VaultDraft["experiences"][number]["bullets"][number] & K;
type Exp = Omit<VaultDraft["experiences"][number], "bullets"> & K & { bullets: Bullet[] };
type Proj = Omit<VaultDraft["projects"][number], "bullets"> & K & { bullets: Bullet[] };
type Edu = VaultDraft["education"][number] & K;
type Cert = VaultDraft["certifications"][number] & K;
type Ach = VaultDraft["achievements"][number] & K;
type Skill = VaultDraft["skills"][number] & K;
type Link = VaultDraft["basics"]["links"][number] & K;
type EditorDraft = {
  basics: Omit<VaultDraft["basics"], "links"> & { links: Link[] };
  experiences: Exp[];
  projects: Proj[];
  education: Edu[];
  certifications: Cert[];
  achievements: Ach[];
  skills: Skill[];
};

const key = () => crypto.randomUUID();
const withKey = <T extends { id?: string }>(x: T): T & K => ({ ...x, _k: x.id ?? key() });

function toEditor(d: VaultDraft): EditorDraft {
  return {
    basics: { ...d.basics, links: d.basics.links.map((l) => ({ ...l, _k: key() })) },
    experiences: d.experiences.map((e) => ({ ...withKey(e), bullets: e.bullets.map(withKey) })),
    projects: d.projects.map((p) => ({ ...withKey(p), bullets: p.bullets.map(withKey) })),
    education: d.education.map(withKey),
    certifications: d.certifications.map(withKey),
    achievements: d.achievements.map(withKey),
    skills: d.skills.map(withKey),
  };
}

const move = <T,>(list: T[], i: number, by: -1 | 1): T[] => {
  const j = i + by;
  if (j < 0 || j >= list.length) return list;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
};
const replaceAt = <T,>(list: T[], i: number, item: T) => list.map((x, idx) => (idx === i ? item : x));
const removeAt = <T,>(list: T[], i: number) => list.filter((_, idx) => idx !== i);

type Errors = Record<string, string>;

export function VaultEditor({ initial, mode }: { initial: VaultDraft; mode: "vault" | "review" }) {
  const router = useRouter();
  const [draft, setDraft] = useState<EditorDraft>(() => toEditor(initial));
  const [errors, setErrors] = useState<Errors>({});
  const [dirty, setDirty] = useState(mode === "review");
  const [saving, startSaving] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const update = (fn: (d: EditorDraft) => EditorDraft) => {
    setDraft((d) => fn(d));
    setDirty(true);
  };

  const save = () => {
    const check = vaultDraftSchema.safeParse(draft);
    if (!check.success) {
      const next: Errors = {};
      for (const issue of check.error.issues) next[issue.path.join(".")] ??= issue.message;
      setErrors(next);
      toast("A few fields need attention.");
      requestAnimationFrame(() => document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus());
      return;
    }
    setErrors({});
    startSaving(async () => {
      const res = await saveVaultAction({ draft, mode });
      if (!res.ok) {
        if (res.issues) setErrors(Object.fromEntries(res.issues.map((i) => [i.path, i.message])));
        toast(res.error);
        return;
      }
      setDirty(false);
      if (mode === "review") {
        router.push("/onboarding/missing");
      } else {
        toast(`Saved. Your vault is ${res.percent}% complete.`);
        router.refresh();
      }
    });
  };

  const e = (path: string) => errors[path];

  return (
    <div className="flex flex-col gap-12 pb-28">
      {/* ── Basics ── */}
      <Section id="basics" title="About you">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <TextField id="b-name" label="Full name" value={draft.basics.full_name} onChange={(v) => update((d) => ({ ...d, basics: { ...d.basics, full_name: v } }))} autoComplete="name" />
          <TextField id="b-headline" label="Headline" hint="e.g. Final-year CSE student" value={draft.basics.headline} onChange={(v) => update((d) => ({ ...d, basics: { ...d.basics, headline: v } }))} />
          <TextField id="b-email" label="Email" type="email" value={draft.basics.email} onChange={(v) => update((d) => ({ ...d, basics: { ...d.basics, email: v } }))} autoComplete="email" />
          <TextField id="b-phone" label="Phone" type="tel" value={draft.basics.phone} onChange={(v) => update((d) => ({ ...d, basics: { ...d.basics, phone: v } }))} autoComplete="tel" />
          <TextField id="b-location" label="City" value={draft.basics.location} onChange={(v) => update((d) => ({ ...d, basics: { ...d.basics, location: v } }))} />
        </div>
        <Field id="b-summary" label="Summary" hint="Two or three lines. Optional.">
          <Textarea id="b-summary" value={draft.basics.summary} onChange={(ev) => update((d) => ({ ...d, basics: { ...d.basics, summary: ev.target.value } }))} />
        </Field>
        <div className="flex flex-col gap-2">
          <p className="text-body font-medium">Links</p>
          {draft.basics.links.map((l, i) => (
            <div key={l._k} className="flex items-start gap-2">
              <Input aria-label="Link label" placeholder="LinkedIn" className="w-36 shrink-0" value={l.label} onChange={(ev) => update((d) => ({ ...d, basics: { ...d.basics, links: replaceAt(d.basics.links, i, { ...l, label: ev.target.value }) } }))} />
              <div className="flex-1">
                <Input aria-label="Link URL" placeholder="linkedin.com/in/you" value={l.url} aria-invalid={Boolean(e(`basics.links.${i}.url`))} onChange={(ev) => update((d) => ({ ...d, basics: { ...d.basics, links: replaceAt(d.basics.links, i, { ...l, url: ev.target.value }) } }))} />
                {e(`basics.links.${i}.url`) ? <p className="mt-1 text-meta text-destructive">Add the link or remove this row.</p> : null}
              </div>
              <IconButton label="Remove link" danger onClick={() => update((d) => ({ ...d, basics: { ...d.basics, links: removeAt(d.basics.links, i) } }))}>
                <X />
              </IconButton>
            </div>
          ))}
          <AddButton onClick={() => update((d) => ({ ...d, basics: { ...d.basics, links: [...d.basics.links, { label: "", url: "", _k: key() }] } }))}>Add link</AddButton>
        </div>
      </Section>

      {/* ── Experience ── */}
      <Section id="experience" title="Experience" empty={draft.experiences.length === 0 ? "No jobs or internships yet." : undefined}>
        {draft.experiences.map((x, i) => {
          const set = (patch: Partial<Exp>) => update((d) => ({ ...d, experiences: replaceAt(d.experiences, i, { ...x, ...patch }) }));
          const p = `experiences.${i}`;
          return (
            <ItemCard
              key={x._k}
              anchor={`experience-${x.id ?? x._k}`}
              title={[x.title, x.company].filter(Boolean).join(" · ") || "New role"}
              onUp={i > 0 ? () => update((d) => ({ ...d, experiences: move(d.experiences, i, -1) })) : undefined}
              onDown={i < draft.experiences.length - 1 ? () => update((d) => ({ ...d, experiences: move(d.experiences, i, 1) })) : undefined}
              onRemove={() => update((d) => ({ ...d, experiences: removeAt(d.experiences, i) }))}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField id={`${x._k}-title`} label="Title" value={x.title} error={e(`${p}.title`)} onChange={(v) => set({ title: v })} />
                <TextField id={`${x._k}-company`} label="Company" value={x.company} error={e(`${p}.company`)} onChange={(v) => set({ company: v })} />
                <TextField id={`${x._k}-location`} label="Location" value={x.location} onChange={(v) => set({ location: v })} />
                <TextField id={`${x._k}-type`} label="Type" hint="Internship, Full-time…" value={x.employment_type} onChange={(v) => set({ employment_type: v })} />
                <DateField id={`${x._k}-start`} label="Started" value={x.start} error={e(`${p}.start`)} onChange={(v) => set({ start: v })} />
                {x.is_current ? (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-body font-medium">Ended</span>
                    <p className="flex h-10 items-center text-body text-muted-foreground">Present</p>
                  </div>
                ) : (
                  <DateField id={`${x._k}-end`} label="Ended" value={x.end} error={e(`${p}.end`)} onChange={(v) => set({ end: v })} />
                )}
              </div>
              <label className="flex items-center gap-2 text-body">
                <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={x.is_current} onChange={(ev) => set({ is_current: ev.target.checked, end: ev.target.checked ? "" : x.end })} />
                I work here now
              </label>
              <BulletsEditor idPrefix={x._k} bullets={x.bullets} errorAt={(j) => e(`${p}.bullets.${j}.text`)} onChange={(bullets) => set({ bullets })} />
            </ItemCard>
          );
        })}
        <AddButton
          onClick={() =>
            update((d) => ({
              ...d,
              experiences: [...d.experiences, { _k: key(), company: "", title: "", location: "", employment_type: "", start: "", end: "", is_current: false, description: "", source: "manual", verified: true, bullets: [] }],
            }))
          }
        >
          Add experience
        </AddButton>
      </Section>

      {/* ── Projects ── */}
      <Section id="projects" title="Projects" empty={draft.projects.length === 0 ? "No projects yet." : undefined}>
        {draft.projects.map((x, i) => {
          const set = (patch: Partial<Proj>) => update((d) => ({ ...d, projects: replaceAt(d.projects, i, { ...x, ...patch }) }));
          const p = `projects.${i}`;
          return (
            <ItemCard
              key={x._k}
              anchor={`project-${x.id ?? x._k}`}
              title={x.name || "New project"}
              onUp={i > 0 ? () => update((d) => ({ ...d, projects: move(d.projects, i, -1) })) : undefined}
              onDown={i < draft.projects.length - 1 ? () => update((d) => ({ ...d, projects: move(d.projects, i, 1) })) : undefined}
              onRemove={() => update((d) => ({ ...d, projects: removeAt(d.projects, i) }))}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField id={`${x._k}-name`} label="Name" value={x.name} error={e(`${p}.name`)} onChange={(v) => set({ name: v })} />
                <TextField id={`${x._k}-url`} label="Link" placeholder="https://" value={x.url} onChange={(v) => set({ url: v })} />
                <TextField id={`${x._k}-repo`} label="Code repository" placeholder="github.com/you/project" value={x.repo_url} onChange={(v) => set({ repo_url: v })} />
                <div className="grid grid-cols-2 gap-4">
                  <DateField id={`${x._k}-start`} label="Started" value={x.start} error={e(`${p}.start`)} onChange={(v) => set({ start: v })} />
                  <DateField id={`${x._k}-end`} label="Ended" value={x.end} error={e(`${p}.end`)} onChange={(v) => set({ end: v })} />
                </div>
              </div>
              <ChipsInput id={`${x._k}-tech`} label="Tech used" placeholder="Type and press Enter" values={x.tech} onChange={(tech) => set({ tech })} />
              <BulletsEditor idPrefix={x._k} bullets={x.bullets} errorAt={(j) => e(`${p}.bullets.${j}.text`)} onChange={(bullets) => set({ bullets })} />
              {!x.verified || x.bullets.some((b) => !b.verified) ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-warning/40 bg-warning/5 px-4 py-3" role="note">
                  <p className="text-meta text-muted-foreground">
                    <span className="font-medium text-warning">Draft{x.source === "github" ? " from GitHub" : ""}.</span> Check the details and points, then confirm. It isn&apos;t used in resumes until you do.
                  </p>
                  <Button size="sm" variant="secondary" onClick={() => set({ verified: true, bullets: x.bullets.map((b) => ({ ...b, verified: true })) })}>
                    Looks right, use it
                  </Button>
                </div>
              ) : null}
            </ItemCard>
          );
        })}
        <AddButton
          onClick={() =>
            update((d) => ({
              ...d,
              projects: [...d.projects, { _k: key(), name: "", url: "", repo_url: "", tech: [], start: "", end: "", description: "", source: "manual", verified: true, bullets: [] }],
            }))
          }
        >
          Add project
        </AddButton>
      </Section>

      {/* ── Education ── */}
      <Section id="education" title="Education" empty={draft.education.length === 0 ? "No education added yet." : undefined}>
        {draft.education.map((x, i) => {
          const set = (patch: Partial<Edu>) => update((d) => ({ ...d, education: replaceAt(d.education, i, { ...x, ...patch }) }));
          const p = `education.${i}`;
          return (
            <ItemCard
              key={x._k}
              anchor={`education-${x.id ?? x._k}`}
              title={x.institution || "New entry"}
              onUp={i > 0 ? () => update((d) => ({ ...d, education: move(d.education, i, -1) })) : undefined}
              onDown={i < draft.education.length - 1 ? () => update((d) => ({ ...d, education: move(d.education, i, 1) })) : undefined}
              onRemove={() => update((d) => ({ ...d, education: removeAt(d.education, i) }))}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField id={`${x._k}-inst`} label="Institution" value={x.institution} error={e(`${p}.institution`)} onChange={(v) => set({ institution: v })} />
                <TextField id={`${x._k}-degree`} label="Degree" placeholder="B.Tech" value={x.degree} onChange={(v) => set({ degree: v })} />
                <TextField id={`${x._k}-field`} label="Field" placeholder="Computer Science" value={x.field} onChange={(v) => set({ field: v })} />
                <TextField id={`${x._k}-grade`} label="Grade" placeholder="8.6 CGPA" value={x.grade} onChange={(v) => set({ grade: v })} />
                <DateField id={`${x._k}-start`} label="Started" value={x.start} error={e(`${p}.start`)} onChange={(v) => set({ start: v })} />
                <DateField id={`${x._k}-end`} label="Finished (or expected)" value={x.end} error={e(`${p}.end`)} onChange={(v) => set({ end: v })} />
              </div>
            </ItemCard>
          );
        })}
        <AddButton onClick={() => update((d) => ({ ...d, education: [...d.education, { _k: key(), institution: "", degree: "", field: "", start: "", end: "", grade: "", details: "" }] }))}>
          Add education
        </AddButton>
      </Section>

      {/* ── Skills ── */}
      <Section id="skills" title="Skills">
        <ChipsInput
          id="skills-input"
          label="Your skills"
          hint="We tidy up names, so “js” becomes JavaScript."
          placeholder="Type a skill and press Enter"
          values={draft.skills.map((s) => s.name)}
          onChange={(names) =>
            update((d) => ({
              ...d,
              skills: names.map((name) => d.skills.find((s) => s.name === name) ?? { _k: key(), name, source: "manual" as const }),
            }))
          }
        />
      </Section>

      {/* ── Certifications ── */}
      <Section id="certifications" title="Certifications" empty={draft.certifications.length === 0 ? "No certifications yet." : undefined}>
        {draft.certifications.map((x, i) => {
          const set = (patch: Partial<Cert>) => update((d) => ({ ...d, certifications: replaceAt(d.certifications, i, { ...x, ...patch }) }));
          const p = `certifications.${i}`;
          return (
            <ItemCard
              key={x._k}
              anchor={`certification-${x.id ?? x._k}`}
              title={x.name || "New certification"}
              onUp={i > 0 ? () => update((d) => ({ ...d, certifications: move(d.certifications, i, -1) })) : undefined}
              onDown={i < draft.certifications.length - 1 ? () => update((d) => ({ ...d, certifications: move(d.certifications, i, 1) })) : undefined}
              onRemove={() => update((d) => ({ ...d, certifications: removeAt(d.certifications, i) }))}
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TextField id={`${x._k}-name`} label="Name" value={x.name} error={e(`${p}.name`)} onChange={(v) => set({ name: v })} />
                <TextField id={`${x._k}-issuer`} label="Issued by" value={x.issuer} onChange={(v) => set({ issuer: v })} />
                <DateField id={`${x._k}-date`} label="Date" value={x.date} error={e(`${p}.date`)} onChange={(v) => set({ date: v })} />
                <TextField id={`${x._k}-url`} label="Link" value={x.url} onChange={(v) => set({ url: v })} />
              </div>
            </ItemCard>
          );
        })}
        <AddButton onClick={() => update((d) => ({ ...d, certifications: [...d.certifications, { _k: key(), name: "", issuer: "", date: "", url: "" }] }))}>Add certification</AddButton>
      </Section>

      {/* ── Achievements ── */}
      <Section id="achievements" title="Achievements" empty={draft.achievements.length === 0 ? "No achievements yet." : undefined}>
        {draft.achievements.map((x, i) => {
          const set = (patch: Partial<Ach>) => update((d) => ({ ...d, achievements: replaceAt(d.achievements, i, { ...x, ...patch }) }));
          const p = `achievements.${i}`;
          return (
            <ItemCard
              key={x._k}
              anchor={`achievement-${x.id ?? x._k}`}
              title={x.text ? x.text.slice(0, 70) : "New achievement"}
              onUp={i > 0 ? () => update((d) => ({ ...d, achievements: move(d.achievements, i, -1) })) : undefined}
              onDown={i < draft.achievements.length - 1 ? () => update((d) => ({ ...d, achievements: move(d.achievements, i, 1) })) : undefined}
              onRemove={() => update((d) => ({ ...d, achievements: removeAt(d.achievements, i) }))}
            >
              <Field id={`${x._k}-text`} label="What you achieved" error={e(`${p}.text`)}>
                <Textarea id={`${x._k}-text`} value={x.text} aria-invalid={Boolean(e(`${p}.text`))} onChange={(ev) => set({ text: ev.target.value })} />
              </Field>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DateField id={`${x._k}-date`} label="Date" value={x.date} error={e(`${p}.date`)} onChange={(v) => set({ date: v })} />
                <TextField id={`${x._k}-url`} label="Link" value={x.url} onChange={(v) => set({ url: v })} />
              </div>
            </ItemCard>
          );
        })}
        <AddButton onClick={() => update((d) => ({ ...d, achievements: [...d.achievements, { _k: key(), text: "", date: "", url: "" }] }))}>Add achievement</AddButton>
      </Section>

      {/* ── Save bar: the one primary action ── */}
      <div className="fixed inset-x-0 bottom-16 z-10 border-t border-border bg-background/95 backdrop-blur-[2px] md:bottom-0 md:left-56">
        <div className="mx-auto flex max-w-[960px] items-center justify-between gap-4 px-5 py-3 md:px-10">
          <p className="text-meta text-muted-foreground" aria-live="polite">
            {saving ? "Saving…" : dirty ? (mode === "review" ? "Nothing is saved until you press save." : "You have unsaved changes.") : "All changes saved."}
          </p>
          <Button variant="primary" onClick={save} disabled={saving || (!dirty && mode === "vault")}>
            {mode === "review" ? "Save to my vault" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Building blocks ─────────────────────────────────────

function Section({ id, title, empty, children }: { id: string; title: string; empty?: string; children: ReactNode }) {
  return (
    <section id={id} className="flex scroll-mt-8 flex-col gap-4">
      <h2 className="text-section font-medium">{title}</h2>
      {empty ? <p className="text-body text-muted-foreground">{empty}</p> : null}
      {children}
    </section>
  );
}

function ItemCard({
  anchor,
  title,
  onUp,
  onDown,
  onRemove,
  children,
}: {
  anchor: string;
  title: string;
  onUp?: () => void;
  onDown?: () => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  return (
    <div id={anchor} className="flex scroll-mt-8 flex-col gap-4 rounded-card border border-border bg-card p-5 target:border-primary">
      <div className="flex items-center justify-between gap-3">
        <p className="truncate text-body font-medium">{title}</p>
        <div className="flex shrink-0 items-center">
          <IconButton label="Move up" onClick={onUp} disabled={!onUp}>
            <ChevronUp />
          </IconButton>
          <IconButton label="Move down" onClick={onDown} disabled={!onDown}>
            <ChevronDown />
          </IconButton>
          <IconButton label="Remove" danger onClick={onRemove}>
            <Trash2 />
          </IconButton>
        </div>
      </div>
      {children}
    </div>
  );
}

function IconButton({ label, onClick, disabled, danger, children }: { label: string; onClick?: () => void; disabled?: boolean; danger?: boolean; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex size-8 items-center justify-center rounded-control text-muted-foreground transition-colors disabled:opacity-30 [&_svg]:size-4 [&_svg]:stroke-[1.5]",
        danger ? "hover:bg-destructive/10 hover:text-destructive" : "hover:bg-muted hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <Button variant="ghost" size="sm" onClick={onClick} className="self-start text-primary">
      <Plus /> {children}
    </Button>
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  error,
  hint,
  placeholder,
  type = "text",
  autoComplete,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  hint?: string;
  placeholder?: string;
  type?: string;
  autoComplete?: string;
}) {
  return (
    <Field id={id} label={label} hint={hint} error={error}>
      <Input
        id={id}
        type={type}
        value={value}
        placeholder={placeholder}
        autoComplete={autoComplete}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        onChange={(ev) => onChange(ev.target.value)}
      />
    </Field>
  );
}

function DateField(props: { id: string; label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return <TextField {...props} placeholder="YYYY-MM" hint={props.error ? undefined : "YYYY-MM, or just YYYY"} error={props.error ? "Use YYYY-MM or YYYY" : undefined} />;
}

function BulletsEditor({
  idPrefix,
  bullets,
  onChange,
  errorAt,
}: {
  idPrefix: string;
  bullets: Bullet[];
  onChange: (b: Bullet[]) => void;
  errorAt: (i: number) => string | undefined;
}) {
  return (
    <div className="flex flex-col gap-2">
      <p className="text-body font-medium">What you did</p>
      {bullets.length === 0 ? <p className="text-meta text-muted-foreground">Add a few points, each starting with what you did.</p> : null}
      {bullets.map((b, i) => (
        <div key={b._k} className="flex items-start gap-2">
          <div className="flex-1">
            <Textarea
              id={`${idPrefix}-bullet-${i}`}
              aria-label={`Point ${i + 1}`}
              className="min-h-10"
              rows={1}
              value={b.text}
              aria-invalid={Boolean(errorAt(i))}
              onChange={(ev) => onChange(replaceAt(bullets, i, { ...b, text: ev.target.value }))}
            />
            {errorAt(i) ? <p className="mt-1 text-meta text-destructive">Write something here or remove the point.</p> : null}
          </div>
          <div className="flex pt-1">
            <IconButton label="Move point up" onClick={i > 0 ? () => onChange(move(bullets, i, -1)) : undefined} disabled={i === 0}>
              <ChevronUp />
            </IconButton>
            <IconButton label="Move point down" onClick={i < bullets.length - 1 ? () => onChange(move(bullets, i, 1)) : undefined} disabled={i === bullets.length - 1}>
              <ChevronDown />
            </IconButton>
            <IconButton label="Remove point" danger onClick={() => onChange(removeAt(bullets, i))}>
              <X />
            </IconButton>
          </div>
        </div>
      ))}
      <AddButton onClick={() => onChange([...bullets, { _k: key(), text: "", source: "manual", verified: true }])}>Add a point</AddButton>
    </div>
  );
}

function ChipsInput({
  id,
  label,
  hint,
  placeholder,
  values,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  placeholder?: string;
  values: string[];
  onChange: (v: string[]) => void;
}) {
  const [text, setText] = useState("");
  const add = () => {
    const parts = text.split(",").map((t) => t.trim()).filter(Boolean);
    const fresh = parts.filter((p) => !values.some((v) => v.toLowerCase() === p.toLowerCase()));
    if (fresh.length) onChange([...values, ...fresh]);
    setText("");
  };
  return (
    <Field id={id} label={label} hint={hint}>
      {values.length ? (
        <ul className="flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-chip bg-muted py-0.5 pl-3 pr-1 text-meta">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))} className="inline-flex size-5 items-center justify-center rounded-chip text-muted-foreground hover:bg-card hover:text-foreground">
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <Input
        id={id}
        value={text}
        placeholder={placeholder}
        onChange={(ev) => setText(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Enter" || ev.key === ",") {
            ev.preventDefault();
            add();
          }
        }}
        onBlur={add}
      />
    </Field>
  );
}
