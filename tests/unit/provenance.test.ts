import { describe, expect, it } from "vitest";
import { masterResume } from "@/lib/resume/master";
import { checkBullet, checkProvenance, buildVaultIndex, numbersIn } from "@/lib/resume/provenance";
import { unverifiedKeys, type ResumeDoc } from "@/lib/resume/schema";
import { vaultDraftSchema } from "@/lib/vault/draft";

/** BUILD.md §10.4 — the core trust feature, tested heavily. */
const ids = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const vault = vaultDraftSchema.parse({
  basics: { full_name: "Priya Nair", summary: "Backend engineer with 5 years of experience." },
  experiences: [
    {
      id: ids(1),
      company: "Kestrel Payments",
      title: "Senior Software Engineer",
      start: "2023-04",
      is_current: true,
      bullets: [
        { id: ids(11), text: "Led a team of 4 engineers to rebuild the refunds service in Go, cutting failed refunds by 35%." },
        { id: ids(12), text: "Moved 12 services to Kubernetes on AWS, reducing hosting cost by 18%." },
      ],
    },
    { id: ids(2), company: "Tealbox", title: "Software Engineer", start: "2020-07", end: "2023-03", bullets: [{ id: ids(21), text: "Built a shipment tracking API in Node.js handling 2 million requests a day." }] },
  ],
  projects: [{ id: ids(3), name: "Ledger", tech: ["PostgreSQL", "Redis"], bullets: [{ id: ids(31), text: "Wrote a double-entry ledger with 10k daily transactions." }] }],
  skills: [{ name: "Go" }, { name: "Python" }, { name: "Docker" }],
});
const v = buildVaultIndex(vault);

describe("numbersIn", () => {
  it.each([
    ["cut costs by 40%", ["40%"]],
    ["cut costs by 40 percent", ["40%"]],
    ["handled 10k requests", ["10000"]],
    ["handled 10,000 requests", ["10000"]],
    ["raised ₹1,00,000", ["100000"]],
    ["saved 2 lakh rupees", ["200000"]],
    ["2.5x faster", ["2.5x"]],
    ["Mentored three engineers", ["3"]],
    ["Migrated to AWS S3 and ES6", []],
    ["2 million requests", ["2000000"]],
  ])("%s", (text, want) => expect([...numbersIn(text)].sort()).toEqual([...want].sort()));
});

describe("checkBullet", () => {
  it("passes a faithful rewrite that reorders and uses aliases", () => {
    const e = checkBullet("Cut failed refunds by 35% by rebuilding the refunds service in Golang with a team of four engineers.", [ids(11)], ids(1), v);
    expect(e).toEqual({ source_ids: [ids(11)], status: "ok", reasons: [] });
  });

  it("flags an invented number", () => {
    const e = checkBullet("Cut failed refunds by 50% by rebuilding the refunds service in Go.", [ids(11)], ids(1), v);
    expect(e.status).toBe("unverified");
    expect(e.reasons.join()).toMatch(/Number not in your vault: 50%/);
  });

  it("flags an invented number written as a word", () => {
    expect(checkBullet("Led a team of six engineers on the refunds service.", [ids(11)], ids(1), v).status).toBe("unverified");
  });

  it("flags a technology not in the sources, item tech or the user's skills", () => {
    const e = checkBullet("Rebuilt the refunds service in Go and Kafka, cutting failed refunds by 35%.", [ids(11)], ids(1), v);
    expect(e.reasons.join()).toMatch(/Technology not in your vault: Apache Kafka/);
  });

  it("allows a technology from the user's own skills list (spec rule)", () => {
    expect(checkBullet("Rebuilt the refunds service in Go with Docker, cutting failed refunds by 35%.", [ids(11)], ids(1), v).status).toBe("ok");
  });

  it("allows a project's listed tech", () => {
    expect(checkBullet("Wrote a double-entry ledger on PostgreSQL handling 10,000 daily transactions.", [ids(31)], ids(3), v).status).toBe("ok");
  });

  it("requires a source, a real one, from the same role", () => {
    expect(checkBullet("Did great work.", [], ids(1), v).reasons).toContain("No source in your vault");
    expect(checkBullet("Did great work.", ["nope"], ids(1), v).reasons).toContain("Cites something that isn't in your vault");
    expect(checkBullet("Built a shipment tracking API.", [ids(21)], ids(1), v).reasons).toContain("Uses a point from a different role or project");
  });

  it("allows years from the item's own dates, but not other years", () => {
    expect(checkBullet("Since 2023, cut failed refunds by 35% by rebuilding the refunds service in Go.", [ids(11)], ids(1), v).status).toBe("ok");
    expect(checkBullet("Since 2019, cut failed refunds by 35% by rebuilding the refunds service in Go.", [ids(11)], ids(1), v).status).toBe("unverified");
  });

  it("can merge two sources from the same role", () => {
    expect(checkBullet("Moved 12 services to Kubernetes on AWS and cut failed refunds by 35%.", [ids(11), ids(12)], ids(1), v).status).toBe("ok");
  });
});

describe("checkProvenance on a whole document", () => {
  const tailored = (): ResumeDoc => {
    const m = masterResume(vault);
    m.summary = "Backend engineer with 5 years of experience in Go and Kubernetes.";
    m.experience[0].bullets = [
      { id: "b1", text: "Cut failed refunds by 35% by leading 4 engineers to rebuild the refunds service in Go.", source_bullet_ids: [ids(11)] },
      { id: "b2", text: "Moved 20 services to Kubernetes on AWS.", source_bullet_ids: [ids(12)] },
    ];
    m.skills = [{ group: "Languages", items: ["Go", "Rust"] }];
    m.projects[0].tech = ["PostgreSQL", "MongoDB"];
    return m;
  };

  it("marks ok vs unverified per bullet and removes invented list items", () => {
    const r = checkProvenance(tailored(), vault);
    expect(r.provenance.b1.status).toBe("ok");
    expect(r.provenance.b2.status).toBe("unverified");
    expect(r.provenance.summary.status).toBe("ok");
    expect(r.doc.skills[0].items).toEqual(["Go"]);
    expect(r.doc.projects[0].tech).toEqual(["PostgreSQL"]);
    expect(r.removed).toEqual(["Ledger: MongoDB", "Skills: Rust"]);
    expect(unverifiedKeys(r.provenance)).toEqual(["b2"]);
  });

  it("flags summary claims and first person", () => {
    const d = tailored();
    d.summary = "I am a backend engineer with 9 years of Scala.";
    const r = checkProvenance(d, vault);
    expect(r.provenance.summary.status).toBe("unverified");
    expect(r.provenance.summary.reasons.join(" ")).toMatch(/9[\s\S]*Scala[\s\S]*first person/);
  });

  it("keeps an approval while the text is unchanged, drops it when the text changes", () => {
    const first = checkProvenance(tailored(), vault);
    first.provenance.b2 = { ...first.provenance.b2, status: "approved" };
    const same = checkProvenance(tailored(), vault, { doc: first.doc, provenance: first.provenance });
    expect(same.provenance.b2.status).toBe("approved");
    const changed = tailored();
    changed.experience[0].bullets[1].text = "Moved 30 services to Kubernetes on AWS.";
    expect(checkProvenance(changed, vault, { doc: first.doc, provenance: first.provenance }).provenance.b2.status).toBe("unverified");
  });

  it("treats the user's own edits as approved", () => {
    const first = checkProvenance(tailored(), vault);
    const edited = tailored();
    edited.experience[0].bullets[1].text = "Moved 25 services to Kubernetes on AWS.";
    const r = checkProvenance(edited, vault, { doc: first.doc, provenance: first.provenance, userEdited: new Set(["b2"]) });
    expect(r.provenance.b2.status).toBe("approved");
    expect(r.provenance.b2.reasons).toContain("Edited by you");
  });

  it("the master resume itself is fully verified", () => {
    const r = checkProvenance(masterResume(vault), vault);
    expect(unverifiedKeys(r.provenance)).toEqual([]);
  });
});
