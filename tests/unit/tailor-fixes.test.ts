import { describe, expect, it, vi } from "vitest";
import type { RunDeps } from "@/lib/ai/run";
import { buildIdMap, runApplyFixes, TAILOR_SYSTEM, type TailorOutput } from "@/lib/ai/tasks/tailor";
import { emptyUsage, type ProviderCall } from "@/lib/ai/types";
import { applyFixPatch, assembleDoc } from "@/lib/resume/assemble";
import { checkProvenance } from "@/lib/resume/provenance";
import { selectCandidates } from "@/lib/resume/select";
import { vaultDraftSchema } from "@/lib/vault/draft";
import { FIXTURES } from "../fixtures/resumes/truth";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
function vault(name: string) {
  const d = vaultDraftSchema.parse(FIXTURES.find((f) => f.name === name)!.truth);
  let n = 0;
  for (const x of [...d.experiences, ...d.projects]) {
    x.id = id(++n);
    for (const b of x.bullets) b.id = id(++n);
  }
  return d;
}

function scripted(reply: unknown) {
  const provider = vi.fn<ProviderCall>(async (route) => ({ text: JSON.stringify(reply), model: route.model, usage: emptyUsage(), stopReason: "end_turn" }));
  const deps: RunDeps = { checkQuota: async () => {}, recordUsage: async () => {}, providers: { anthropic: provider, xai: provider }, xaiEnabled: false, now: () => 0 };
  return { provider, deps };
}

describe("recruiter fix pass as a patch (D-031)", () => {
  const d = vault("midlevel");
  const ids = buildIdMap(d);
  const sel = selectCandidates(d, { title: "Backend Engineer", req: { must_have_skills: ["Go"] } });
  const out: TailorOutput = {
    summary: "Backend engineer.",
    skills: [{ group: "Languages", items: ["Go"] }],
    experience: [{ id: "E1", bullets: [{ text: d.experiences[0].bullets[0].text, source_bullet_ids: ["E1.B1"] }, { text: d.experiences[0].bullets[1].text, source_bullet_ids: ["E1.B2"] }] }],
    projects: [],
    missing_requirements: [],
  };
  const doc = assembleDoc(out, d, sel, ids);

  it("asks only for what changes, and parses the patch", async () => {
    const patch = { summary: null, bullets: [{ id: "b2", text: "Rewrote it in Go.", source_bullet_ids: ["E1.B2"] }] };
    const { provider, deps } = scripted(patch);
    const r = await runApplyFixes("VAULT", "{}", "- [b2] (high) vague → name the tool", "u1", deps);
    expect(r.output).toEqual(patch);
    const sent = JSON.stringify(provider.mock.calls[0][1]);
    expect(sent).toContain("Return ONLY what you change");
  });

  it("replaces only the bullets it names, maps short source ids, ignores unknown ids", () => {
    const patched = applyFixPatch(doc, { summary: "Backend engineer who ships in Go.", bullets: [{ id: "b2", text: "  Second point, sharper.  ", source_bullet_ids: ["E1.B2"] }, { id: "b99", text: "ghost", source_bullet_ids: [] }] }, ids);
    expect(patched.summary).toBe("Backend engineer who ships in Go.");
    expect(patched.experience[0].bullets[0]).toEqual(doc.experience[0].bullets[0]);
    expect(patched.experience[0].bullets[1]).toMatchObject({ id: "b2", text: "Second point, sharper.", source_bullet_ids: [d.experiences[0].bullets[1].id] });
    expect(JSON.stringify(patched)).not.toContain("ghost");
  });

  it("keeps the summary when the patch gives null", () => {
    expect(applyFixPatch(doc, { summary: null, bullets: [] }, ids).summary).toBe(doc.summary);
  });
});

describe("a project's own tech counts as evidence for its bullets", () => {
  it("the prompt allows it, and provenance accepts it", () => {
    expect(TAILOR_SYSTEM).toContain("that project's own tech list in VAULT also counts");
    const d = vault("fresher");
    const p = d.projects.find((x) => x.tech.length && x.bullets.length)!;
    const tech = p.tech[0];
    const ids = buildIdMap(d);
    const sel = selectCandidates(d, { title: "Developer", req: { must_have_skills: [tech] } }, { pinned: [p.id!] });
    const short = ids.toShort.get(p.id!)!;
    const out: TailorOutput = {
      summary: "",
      skills: [],
      experience: [],
      projects: [{ id: short, tech: p.tech, bullets: [{ text: `${p.bullets[0].text.replace(/\.$/, "")} using ${tech}.`, source_bullet_ids: [ids.toShort.get(p.bullets[0].id!)!] }] }],
      missing_requirements: [],
    };
    const doc = assembleDoc(out, d, sel, ids);
    const bullet = doc.projects.find((x) => x.id === p.id)!.bullets[0];
    expect(bullet.text).toContain(tech);
    expect(checkProvenance(doc, d).provenance[bullet.id].status).toBe("ok");
  });
});
