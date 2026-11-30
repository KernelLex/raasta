"""Workflow and architecture diagrams for the CS3995 report.

Run from the repo root:  python report/build/diagrams.py   → report/figures/diag-*.png
"""
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib.patches import FancyArrowPatch, FancyBboxPatch  # noqa: E402

OUT = Path(__file__).resolve().parents[2] / "report" / "figures"
OUT.mkdir(parents=True, exist_ok=True)
plt.rcParams.update({"font.family": "Times New Roman", "savefig.dpi": 220, "savefig.bbox": "tight"})

NAVY, TEAL, ORANGE, GREY, PALE, PALE2, PALE3 = "#1f3b5c", "#2a9d8f", "#e07a2f", "#6b7785", "#e8eef5", "#e3f3f1", "#fbeadf"
NL = chr(10)


def canvas(w, h):
    fig, ax = plt.subplots(figsize=(w, h))
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 100)
    ax.axis("off")
    return fig, ax


def lines(*parts):
    return NL.join(parts)


def box(ax, x, y, w, h, title, body="", fc=PALE, ec=NAVY, size=9.0):
    """Rounded box; the body starts below however many lines the title takes."""
    ax.add_patch(FancyBboxPatch((x, y), w, h, boxstyle="round,pad=0.4,rounding_size=1.6", fc=fc, ec=ec, lw=1.1))
    if body:
        n = title.count(NL) + 1
        ax.text(x + w / 2, y + h - 2.0, title, ha="center", va="top", fontsize=size, fontweight="bold", color="#1b1b1b", linespacing=1.1)
        ax.text(x + w / 2, y + h - 3.4 - n * size * 0.66, body, ha="center", va="top", fontsize=size - 1.4, color="#333", linespacing=1.22)
    else:
        ax.text(x + w / 2, y + h / 2, title, ha="center", va="center", fontsize=size, fontweight="bold", color="#1b1b1b", linespacing=1.2)
    return (x, y, w, h)


def arrow(ax, a, b, label="", color=GREY, rad=0.0, lw=1.2, fs=7.5, at=None):
    """Arrow from a to b; the label goes at `at` (left-aligned) or just above the midpoint."""
    ax.add_patch(FancyArrowPatch(a, b, arrowstyle="-|>", mutation_scale=11, color=color, lw=lw, connectionstyle=f"arc3,rad={rad}", shrinkA=2, shrinkB=2))
    if label:
        if at:
            ax.text(at[0], at[1], label, ha="left", va="center", fontsize=fs, color="#444")
        else:
            ax.text((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 1.6, label, ha="center", va="bottom", fontsize=fs, color="#444")


def R(b):
    return (b[0] + b[2], b[1] + b[3] / 2)


def L(b):
    return (b[0], b[1] + b[3] / 2)


def T(b):
    return (b[0] + b[2] / 2, b[1] + b[3])


def B(b):
    return (b[0] + b[2] / 2, b[1])


# ── 1. System architecture ───────────────────────────────────────────────
fig, ax = canvas(7.4, 4.8)
user = box(ax, 0.5, 36, 15.5, 28, "Job seeker", lines("Web browser", "Chrome", "extension", "(fills forms,", "never submits)"), fc="#f4f4f4", ec=GREY)
app = box(ax, 21, 32, 23, 36, lines("Next.js app", "(Vercel)"), lines("Pages, Server Actions", "Supabase Auth", "RLS-scoped queries", "Resume editor", "PDF / DOCX export"))
db = box(ax, 21, 1, 23, 24, "Supabase", lines("Postgres + pgvector", "Auth, Storage, Realtime", "embed function", "(gte-small, 384-d)"), fc=PALE2, ec=TEAL)
jobs = box(ax, 50, 32, 21, 36, lines("Inngest", "background jobs"), lines("Resume parsing", "Tailoring chain", "Nightly crawl", "Harvester (30 min)", "Matching, emails"), fc=PALE3, ec=ORANGE)
ai = box(ax, 76.5, 57, 23, 41, "AI layer: runAI()", lines("Quota check", "($10 a month)", "Prompt + JSON schema", "Model call, fallback", "Zod validation", "Cost logged"), fc="#eeeaf6", ec="#6c4f9c")
claude = box(ax, 76.5, 31, 23, 19, "Claude Haiku 5.5", lines("23 user-facing tasks", "PDF input, web search"), fc="#f7f4fb", ec="#6c4f9c")
groq = box(ax, 76.5, 4, 23, 20, "GPT-OSS 20B/120B", lines("Groq free plan;", "harvester only", "(public posts)"), fc="#f7f4fb", ec="#6c4f9c")
src = box(ax, 50, 1, 21, 24, "Job sources", lines("ATS boards (6 types)", "Telegram, job blogs", "Himalayas, Remote OK", "HN Who is hiring"), fc="#f4f4f4", ec=GREY)
arrow(ax, R(user), L(app))
arrow(ax, B(app), T(db), "SQL (RLS)", at=(app[0] + app[2] / 2 + 1.5, 28.5))
arrow(ax, R(app), L(jobs), "events")
arrow(ax, (jobs[0] + 4, jobs[1]), (db[0] + db[2], db[1] + 17), rad=-0.2)
arrow(ax, T(src), (src[0] + src[2] / 2, jobs[1]), "crawl, poll", at=(src[0] + src[2] / 2 + 1.5, 28.5))
arrow(ax, (jobs[0] + jobs[2], 62), (ai[0], 70))
arrow(ax, (app[0] + app[2] - 3, app[1] + app[3]), (ai[0], 88), rad=-0.25)
arrow(ax, B(ai), T(claude))
arrow(ax, (ai[0] + 2.5, ai[1]), (groq[0] + 2.5, groq[1] + groq[3]), rad=0.3)
fig.savefig(OUT / "diag-architecture.png")
plt.close(fig)

# ── 2. Tailoring prompt chain ────────────────────────────────────────────
fig, ax = canvas(7.4, 4.0)
W, H = 17.5, 27
inp = box(ax, 0.3, 60, 15, 34, "Inputs", lines("Confirmed vault", "(short ids E1.B2)", "Job requirements", "(wrapped as", "untrusted)"), fc="#f4f4f4", ec=GREY)
s1 = box(ax, 19, 64, W, H, "1. Select", lines("Rank vault items", "by skill and word", "overlap (code)"), fc=PALE2, ec=TEAL)
s2 = box(ax, 39.5, 64, W, H, "2. Tailor", lines("Hard rules; cite", "source ids; no new", "facts (Haiku)"))
s3 = box(ax, 60, 64, W, H, "3. Provenance", lines("Numbers, tools,", "same-item sources", "checked (code)"), fc=PALE2, ec=TEAL)
s4 = box(ax, 80.5, 64, W, H, "4. Trim", lines("Only if longer", "than one page", "(up to 3 tries)"))
s5 = box(ax, 80.5, 22, W, H, "5. Critique", lines("Recruiter persona,", "contact removed;", "verdict + issues"), fc=PALE3, ec=ORANGE)
s6 = box(ax, 60, 22, W, H, "6. Apply fixes", lines("Fix the listed", "issues under the", "same hard rules"))
s7 = box(ax, 39.5, 22, W, H, "7. Keep if better", lines("Provenance, ATS", "score, one page,", "PDF self-test"), fc=PALE2, ec=TEAL)
out = box(ax, 19, 22, W, H, "Output", lines("PDF and DOCX;", "unverified points", "block download"), fc="#f4f4f4", ec=GREY)
for a, b in [(inp, s1), (s1, s2), (s2, s3), (s3, s4)]:
    arrow(ax, R(a), L(b))
arrow(ax, B(s4), T(s5))
for a, b in [(s5, s6), (s6, s7), (s7, out)]:
    arrow(ax, L(a), R(b))
ax.text(50, 6, "Blue: model prompts.  Teal: deterministic code checks.  Orange: persona (role-based) prompt.", ha="center", fontsize=8, color="#444")
fig.savefig(OUT / "diag-tailor-chain.png")
plt.close(fig)

# ── 3. Prompt development lifecycle ──────────────────────────────────────
fig, ax = canvas(7.2, 3.8)
stages = [
    (lines("Problem", "understanding"), lines("user need, risks", "(fabrication, scams)")),
    (lines("Initial prompt", "design"), lines("basic prompt", "(S1, P1, T1)")),
    (lines("Prompt", "execution"), lines("same runAI path,", "cost logged")),
    (lines("Output", "evaluation"), lines("ground truth,", "checks, judge")),
    (lines("Prompt", "refinement"), lines("rules, schema,", "examples (S2-S4)")),
    (lines("Comparative", "testing"), lines("variants x models,", "held-out data")),
    (lines("Final prompt", "selection"), lines("accuracy, cost,", "consistency")),
    (lines("Output", "validation"), lines("provenance, zod,", "human approval")),
]
w, h = 21, 33
pos = [(2, 60), (27, 60), (52, 60), (77, 60), (77, 10), (52, 10), (27, 10), (2, 10)]
bxs = []
for (t, b), (x, y) in zip(stages, pos):
    top = y > 50
    bxs.append(box(ax, x, y, w, h, t, b, fc=PALE if top else PALE2, ec=NAVY if top else TEAL))
for i in range(3):
    arrow(ax, R(bxs[i]), L(bxs[i + 1]))
arrow(ax, B(bxs[3]), T(bxs[4]))
for i in range(4, 7):
    arrow(ax, L(bxs[i]), R(bxs[i + 1]))
arrow(ax, (bxs[5][0] + 4, bxs[5][1] + bxs[5][3]), (bxs[1][0] + bxs[1][2] - 4, bxs[1][1]), "refine again", color=ORANGE)
fig.savefig(OUT / "diag-prompt-lifecycle.png")
plt.close(fig)

# ── 4. Harvester pipeline ────────────────────────────────────────────────
fig, ax = canvas(7.4, 2.6)
hs = [
    ("Poll sources", lines("Telegram, feeds,", "APIs, careers", "(robots.txt,", "2 per host)"), "#f4f4f4", GREY),
    ("Capture", lines("NFKC text,", "content hash", "(reposts", "dropped)"), PALE2, TEAL),
    ("Prefilter", lines("keyword rules:", "job post", "or not"), PALE2, TEAL),
    ("Extract", lines("post_extract", "prompt on", "GPT-OSS", "(strict JSON)"), PALE, NAVY),
    ("Resolve", lines("follow short", "links; find", "employer or", "ATS listing"), PALE2, TEAL),
    ("Scam check", lines("weighted rules;", "borderline", "goes to the", "scam_judge"), PALE3, ORANGE),
    ("Ingest", lines("ingest_jobs():", "merge, verify;", "scams kept", "apart"), "#f4f4f4", GREY),
]
for i, (t, b, fc, ec) in enumerate(hs):
    x = 0.3 + i * 14.4
    box(ax, x, 34, 11.8, 56, t, b, fc=fc, ec=ec, size=8.4)
    if i:
        arrow(ax, (x - 2.6, 62), (x, 62))
ax.text(50, 18, "Model steps run on Groq's free plan and only ever see public posts; the rest is deterministic code.", ha="center", fontsize=8, color="#444")
fig.savefig(OUT / "diag-harvester.png")
plt.close(fig)

# ── 5. Evaluation workflow (methodology) ────────────────────────────────
fig, ax = canvas(7.4, 3.4)
cols = [
    ("Test data", lines("5 synthetic resumes", "with ground truth", "10 synthetic jobs", "84 labelled posts", "(24 held out)", "8 name personas"), "#f4f4f4", GREY),
    ("Prompt variants", lines("basic vs refined", "zero vs few-shot", "+ chain of thought", "PDF vs text only", "grounded vs not", "single vs chained"), PALE, NAVY),
    ("Models", lines("Claude Haiku 5.5", "Claude Sonnet 5.5", "(one-off)", "GPT-OSS-20B", "GPT-OSS-120B"), "#eeeaf6", "#6c4f9c"),
    ("Same run path", lines("runAI(): schema,", "validation, retry;", "cost and tokens", "logged; temporary", "test user"), PALE2, TEAL),
    ("Metrics", lines("accuracy, F1, FPR", "fields correct", "unsupported claims", "blind judge (1-5)", "consistency, bias", "cost, latency"), PALE3, ORANGE),
]
for i, (t, b, fc, ec) in enumerate(cols):
    x = 0.4 + i * 20
    box(ax, x, 6, 17.6, 88, t, b, fc=fc, ec=ec, size=9.5)
    if i:
        arrow(ax, (x - 2.3, 50), (x, 50))
fig.savefig(OUT / "diag-evaluation.png")
plt.close(fig)
print(sorted(p.name for p in OUT.glob("diag-*.png")))
