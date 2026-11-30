"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { savePreferencesAction } from "@/app/(app)/settings/actions";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { NumberInput } from "@/components/ui/number-input";
import {
  COUNTRY_RULES,
  CURRENCIES,
  EMPLOYMENT_LABEL,
  EMPLOYMENT_TYPES,
  preferencesSchema,
  REMOTE,
  SENIORITY,
  SENIORITY_LABEL,
  type Preferences,
} from "@/lib/preferences/schema";
import { parseNumberText } from "@/lib/format/number";
import { cn } from "@/lib/utils";

const ROLE_SUGGESTIONS = ["Software Engineer", "Full Stack Developer", "Frontend Developer", "Backend Developer", "Data Analyst", "Data Scientist", "UI/UX Designer", "Product Manager", "DevOps Engineer", "QA Engineer"];
const REMOTE_LABEL = { onsite: "On-site", hybrid: "Hybrid", remote: "Remote" } as const;

export function PreferencesForm({ initial, mode }: { initial: Preferences; mode: "onboarding" | "settings" }) {
  const router = useRouter();
  const [p, setP] = useState<Preferences>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, start] = useTransition();
  const isInr = p.salary_currency === "INR";
  const [payText, setPayText] = useState(() => (p.salary_min === null ? "" : String(isInr ? p.salary_min / 100_000 : p.salary_min)));

  const set = <K extends keyof Preferences>(k: K, v: Preferences[K]) => setP((x) => ({ ...x, [k]: v }));
  const toggle = <T extends string>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const cityOptions = p.countries.flatMap((c) => COUNTRY_RULES[c]?.cities ?? []);

  const save = () => {
    const typed = parseNumberText(payText);
    const payError = typed !== null && !(Number.isFinite(typed) && typed >= 0) ? (isInr ? "Enter pay in lakhs, e.g. 6 or 7.5" : "Enter pay as a number, e.g. 60000") : null;
    const draft = { ...p, salary_min: typed === null || payError ? null : typed * (isInr ? 100_000 : 1) };
    const check = preferencesSchema.safeParse(draft);
    if (!check.success || payError) {
      setErrors({ ...(check.success ? {} : Object.fromEntries(check.error.issues.map((i) => [String(i.path[0]), i.message]))), ...(payError ? { salary_min: payError } : {}) });
      toast("A few fields need attention.");
      return;
    }
    setErrors({});
    start(async () => {
      const res = await savePreferencesAction({ prefs: check.data, mode });
      if (!res.ok) {
        if (res.issues) setErrors(Object.fromEntries(res.issues.map((i) => [i.path.split(".")[0], i.message])));
        toast(res.error);
        return;
      }
      if (mode === "onboarding") router.push("/dashboard");
      else {
        toast(res.note ?? "Preferences saved.");
        router.refresh();
      }
    });
  };

  return (
    <div className="flex flex-col gap-10">
      <Group title="What you're looking for">
        <ChipList
          id="roles"
          label="Roles you want"
          values={p.target_titles}
          onChange={(v) => set("target_titles", v)}
          suggestions={ROLE_SUGGESTIONS}
          placeholder="e.g. Software Engineer"
          error={errors.target_titles}
        />
        <PillGroup label="Level">
          {SENIORITY.map((s) => (
            <Pill key={s} pressed={p.seniority === s} onClick={() => set("seniority", p.seniority === s ? null : s)}>
              {SENIORITY_LABEL[s]}
            </Pill>
          ))}
        </PillGroup>
        <PillGroup label="Type of work" error={errors.employment_types}>
          {EMPLOYMENT_TYPES.map((t) => (
            <Pill key={t} pressed={p.employment_types.includes(t)} onClick={() => set("employment_types", toggle(p.employment_types, t))}>
              {EMPLOYMENT_LABEL[t]}
            </Pill>
          ))}
        </PillGroup>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="years" label="Years of work experience" hint="0 if you're a fresher." error={errors.years_experience}>
            <NumberInput id="years" decimal value={p.years_experience} onValueChange={(v) => set("years_experience", v)} aria-invalid={Boolean(errors.years_experience)} />
          </Field>
          <Field id="notice" label="Notice period (days)" hint="Leave empty if you can join right away." error={errors.notice_period_days}>
            <NumberInput id="notice" value={p.notice_period_days} onValueChange={(v) => set("notice_period_days", v)} aria-invalid={Boolean(errors.notice_period_days)} />
          </Field>
        </div>
      </Group>

      <Group title="Where">
        <PillGroup label="Countries" error={errors.countries}>
          {Object.entries(COUNTRY_RULES).map(([code, c]) => (
            <Pill
              key={code}
              pressed={p.countries.includes(code)}
              onClick={() => {
                const countries = toggle(p.countries, code);
                setP((x) => ({ ...x, countries, salary_currency: countries.length === 1 ? COUNTRY_RULES[countries[0]].currency : x.salary_currency }));
              }}
            >
              {c.name}
            </Pill>
          ))}
        </PillGroup>
        <ChipList id="cities" label="Cities" values={p.cities} onChange={(v) => set("cities", v)} suggestions={cityOptions} placeholder="e.g. Bengaluru" />
        <PillGroup label="Work setup" error={errors.remote_pref}>
          {REMOTE.map((r) => (
            <Pill key={r} pressed={p.remote_pref.includes(r)} onClick={() => set("remote_pref", toggle(p.remote_pref, r))}>
              {REMOTE_LABEL[r]}
            </Pill>
          ))}
        </PillGroup>
        <Check label="I'm open to relocating" checked={p.open_to_relocate} onChange={(v) => set("open_to_relocate", v)} />
        <Check label="I need visa sponsorship" checked={p.needs_visa_sponsorship} onChange={(v) => set("needs_visa_sponsorship", v)} />
      </Group>

      <Group title="Pay">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto]">
          <Field id="pay" label={isInr ? "Minimum pay you'd accept (LPA)" : "Minimum yearly pay you'd accept"} hint={isInr ? "Lakhs per year, e.g. 6 or 7.5" : undefined} error={errors.salary_min}>
            <Input id="pay" inputMode="decimal" value={payText} onChange={(e) => setPayText(e.target.value)} aria-invalid={Boolean(errors.salary_min)} />
          </Field>
          <Field id="currency" label="Currency">
            <select
              id="currency"
              value={p.salary_currency}
              onChange={(e) => {
                set("salary_currency", e.target.value);
                setPayText("");
              }}
              className="h-10 rounded-control border border-input bg-card px-3 text-body"
            >
              {CURRENCIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
      </Group>

      <Group title="Education" hint="Some fresher jobs ask for a batch, branch or CGPA. We use this to filter them for you.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field id="grad" label="Graduation year (batch)" error={errors.graduation_year}>
            <NumberInput id="grad" placeholder="2026" value={p.graduation_year} onValueChange={(v) => set("graduation_year", v)} aria-invalid={Boolean(errors.graduation_year)} />
          </Field>
          <Field id="cgpa" label="CGPA (out of 10)" error={errors.cgpa}>
            <NumberInput id="cgpa" decimal placeholder="8.5" value={p.cgpa} onValueChange={(v) => set("cgpa", v)} aria-invalid={Boolean(errors.cgpa)} />
          </Field>
          <Field id="degree" label="Degree">
            <Input id="degree" placeholder="B.Tech" value={p.degree} onChange={(e) => set("degree", e.target.value)} />
          </Field>
          <Field id="branch" label="Branch">
            <Input id="branch" placeholder="Computer Science" value={p.branch} onChange={(e) => set("branch", e.target.value)} />
          </Field>
        </div>
      </Group>

      <div>
        <Button variant="primary" onClick={save} disabled={saving}>
          {saving ? "Saving…" : mode === "onboarding" ? "Save and finish" : "Save preferences"}
        </Button>
      </div>
    </div>
  );
}

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-5">
      <div>
        <h2 className="text-section font-medium">{title}</h2>
        {hint ? <p className="mt-1 text-meta text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function PillGroup({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-body font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
      {error ? <p className="text-meta text-destructive">{error}</p> : null}
    </fieldset>
  );
}

function Pill({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "h-8 rounded-chip border px-3 text-meta transition-colors",
        pressed ? "border-primary bg-primary/12 font-medium text-primary" : "border-border bg-card text-muted-foreground hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex items-center gap-2 text-body">
      <input type="checkbox" className="size-4 accent-[var(--primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function ChipList({
  id,
  label,
  values,
  onChange,
  suggestions,
  placeholder,
  error,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (v: string[]) => void;
  suggestions: string[];
  placeholder?: string;
  error?: string;
}) {
  const [text, setText] = useState("");
  const add = (raw: string) => {
    const v = raw.trim();
    if (v && !values.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...values, v]);
    setText("");
  };
  const open = suggestions.filter((s) => !values.includes(s)).slice(0, 8);
  return (
    <Field id={id} label={label} error={error}>
      {values.length ? (
        <ul className="flex flex-wrap gap-2">
          {values.map((v) => (
            <li key={v} className="inline-flex items-center gap-1 rounded-chip bg-primary/12 py-0.5 pl-3 pr-1 text-meta font-medium text-primary">
              {v}
              <button type="button" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))} className="inline-flex size-5 items-center justify-center rounded-chip hover:bg-card">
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
        aria-invalid={Boolean(error)}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add(text);
          }
        }}
        onBlur={() => add(text)}
      />
      {open.length ? (
        <div className="flex flex-wrap gap-1.5">
          {open.map((s) => (
            <button key={s} type="button" onClick={() => add(s)} className="rounded-chip px-2 py-0.5 text-meta text-muted-foreground hover:bg-muted hover:text-foreground">
              + {s}
            </button>
          ))}
        </div>
      ) : null}
    </Field>
  );
}
