"""Charts for the CS3995 report, drawn from report/experiments/results/*.json.

Run from the repo root:  python report/build/charts.py
Writes PNGs to report/figures/ and the numbers used in the text to report/figures/stats.json.
"""
import json
import random
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
RES = ROOT / "report" / "experiments" / "results"
OUT = ROOT / "report" / "figures"
OUT.mkdir(parents=True, exist_ok=True)

plt.rcParams.update({
    "font.family": "Times New Roman",
    "font.size": 10,
    "axes.titlesize": 11,
    "axes.labelsize": 10,
    "axes.spines.top": False,
    "axes.spines.right": False,
    "savefig.dpi": 220,
    "savefig.bbox": "tight",
})
NAVY, TEAL, ORANGE, GREY, RED = "#1f3b5c", "#2a9d8f", "#e07a2f", "#9aa5b1", "#c0392b"
MODEL_COLOR = {"haiku": NAVY, "sonnet": "#6c4f9c", "oss20": TEAL, "oss120": ORANGE, "none": GREY}
MODEL_LABEL = {"haiku": "Haiku 5.5", "sonnet": "Sonnet 5.5", "oss20": "GPT-OSS-20B", "oss120": "GPT-OSS-120B", "none": "Rules only"}
VARIANT_LABEL = {
    "R0_rules_only": "Rules only (no model)",
    "S1_basic": "S1 Basic prompt",
    "S2_refined_zero_shot": "S2 Refined zero-shot",
    "S3_few_shot": "S3 Few-shot",
    "S4_few_shot_cot": "S4 Few-shot + CoT",
    "S5_rules_plus_model": "S5 Rules + model",
}

stats = {}
load = lambda name: json.loads((RES / f"{name}.json").read_text(encoding="utf8"))  # noqa: E731

# ── Experiment 1: scam detection ─────────────────────────────────────────
e1 = load("e1-scam")
rows = [s for s in e1["summary"] if s["repeat"] == 1]
order = ["R0_rules_only", "S1_basic", "S2_refined_zero_shot", "S3_few_shot", "S4_few_shot_cot", "S5_rules_plus_model"]
rows.sort(key=lambda s: (order.index(s["variant"]), list(MODEL_LABEL).index(s["model"])))
labels = [f"{VARIANT_LABEL[s['variant']]} · {MODEL_LABEL[s['model']]}" if s["model"] != "none" else VARIANT_LABEL[s["variant"]] for s in rows]

fig, ax = plt.subplots(figsize=(6.4, 4.6))
y = range(len(rows))
ax.barh([i + 0.2 for i in y], [s["orig"]["flagged"]["accuracy"] * 100 for s in rows], height=0.38, color=[MODEL_COLOR[s["model"]] for s in rows], label="Original 60 posts")
ax.barh([i - 0.2 for i in y], [s["heldout"]["flagged"]["accuracy"] * 100 for s in rows], height=0.38, color=[MODEL_COLOR[s["model"]] for s in rows], alpha=0.45, hatch="///", edgecolor="white", label="Held-out 24 posts")
ax.set_yticks(list(y))
ax.set_yticklabels(labels, fontsize=8.5)
ax.invert_yaxis()
ax.set_xlim(70, 101)
ax.set_xlabel("Accuracy (%) — 'likely scam' or 'suspicious' counted as flagged")
ax.legend(loc="upper center", bbox_to_anchor=(0.5, -0.13), ncol=2, fontsize=8, frameon=False)
for i, s in enumerate(rows):
    ax.text(s["orig"]["flagged"]["accuracy"] * 100 + 0.3, i + 0.2, f"{s['orig']['flagged']['accuracy'] * 100:.1f}", va="center", fontsize=7)
    ax.text(s["heldout"]["flagged"]["accuracy"] * 100 + 0.3, i - 0.2, f"{s['heldout']['flagged']['accuracy'] * 100:.1f}", va="center", fontsize=7)
ax.set_title("Scam detection accuracy by prompt and model")
fig.savefig(OUT / "fig-e1-accuracy.png")
plt.close(fig)

# Few-shot effect on false alarms, per model
pairs = [("haiku", "S2_refined_zero_shot", "S3_few_shot"), ("sonnet", "S2_refined_zero_shot", "S3_few_shot"), ("oss20", "S1_basic", "S3_few_shot"), ("oss120", "S1_basic", "S3_few_shot")]
find = lambda v, m: next(s for s in e1["summary"] if s["variant"] == v and s["model"] == m and s["repeat"] == 1)  # noqa: E731
fig, ax = plt.subplots(figsize=(6.0, 3.0))
xs = range(len(pairs))
before = [find(v0, m)["all"]["flagged"]["falsePositiveRate"] * 100 for m, v0, _ in pairs]
after = [find(v1, m)["all"]["flagged"]["falsePositiveRate"] * 100 for m, _, v1 in pairs]
ax.bar([x - 0.18 for x in xs], before, width=0.36, color=GREY, label="Zero-shot (S1/S2)")
ax.bar([x + 0.18 for x in xs], after, width=0.36, color=TEAL, label="Few-shot (S3)")
for x, b, a in zip(xs, before, after):
    ax.text(x - 0.18, b + 0.6, f"{b:.1f}", ha="center", fontsize=8)
    ax.text(x + 0.18, a + 0.6, f"{a:.1f}", ha="center", fontsize=8)
ax.set_xticks(list(xs))
ax.set_xticklabels([MODEL_LABEL[m] for m, _, _ in pairs])
ax.set_ylabel("Real posts flagged (%)")
ax.set_title("False alarms before and after few-shot examples")
ax.legend(frameon=False, fontsize=8)
fig.savefig(OUT / "fig-e1-fewshot.png")
plt.close(fig)

# Cost per 1,000 posts vs accuracy
fig, ax = plt.subplots(figsize=(6.0, 3.2))
for s in rows:
    if s["model"] == "none":
        continue
    cost = s["costUsd"] / s["all"]["flagged"]["n"] * 1000
    x = max(cost, 0.004)  # free models drawn at the left edge of the log axis
    ax.scatter(x, s["all"]["flagged"]["accuracy"] * 100, s=42, color=MODEL_COLOR[s["model"]], zorder=3)
    ax.annotate(s["variant"].split("_")[0], (x, s["all"]["flagged"]["accuracy"] * 100), textcoords="offset points", xytext=(5, 3), fontsize=7.5)
ax.set_xscale("log")
ax.set_xlabel("Cost per 1,000 posts (USD, log scale; Groq free plan shown at $0.004)")
ax.set_ylabel("Accuracy (%)")
ax.set_title("Accuracy against cost")
handles = [plt.Line2D([], [], marker="o", ls="", color=MODEL_COLOR[m], label=MODEL_LABEL[m]) for m in ["haiku", "sonnet", "oss20", "oss120"]]
ax.legend(handles=handles, frameon=False, fontsize=8, loc="lower right")
fig.savefig(OUT / "fig-e1-cost.png")
plt.close(fig)
stats["e1"] = {
    "consistency": e1["consistency"],
    "spent": e1["budgetSpentUsd"],
    "rows": [{"variant": s["variant"], "model": s["model"], "acc": s["all"]["flagged"]["accuracy"], "orig": s["orig"]["flagged"]["accuracy"], "heldout": s["heldout"]["flagged"]["accuracy"], "f1": s["all"]["flagged"]["f1"], "fpr": s["all"]["flagged"]["falsePositiveRate"], "strictAcc": s["all"]["strict"]["accuracy"], "strictFpr": s["all"]["strict"]["falsePositiveRate"], "suspicious": s["all"]["suspicious"], "tokIn": s["meanTokensIn"], "tokOut": s["meanTokensOut"], "cost": s["costUsd"], "latency": s["meanLatencyMs"]} for s in rows],
}

# ── Experiment 2: resume parsing ─────────────────────────────────────────
e2 = load("e2-parse")
p_rows = [s for s in e2["summary"] if not (s["variant"] == "P2_refined_multimodal" and s["model"] == "haiku" and s["repeat"] == 2)]
p_label = {"P1_basic_multimodal": "P1 Basic prompt\n(PDF input)", "P2_refined_multimodal": "P2 Refined prompt\n(PDF input)", "P3_refined_text_only": "P3 Refined prompt\n(text only)"}
fig, ax = plt.subplots(figsize=(6.0, 3.0))
names = [p_label[s["variant"]] + ("\nSonnet 5.5" if s["model"] == "sonnet" else "\nHaiku 5.5") for s in p_rows]
vals = [s["fieldAccuracy"] * 100 for s in p_rows]
bars = ax.bar(range(len(p_rows)), vals, color=[MODEL_COLOR[s["model"]] for s in p_rows], width=0.6)
for b, s in zip(bars, p_rows):
    ax.text(b.get_x() + b.get_width() / 2, b.get_height() + 0.15, f"{s['fieldAccuracy'] * 100:.1f}%\n{s['failures']} wrong", ha="center", fontsize=7.5)
ax.set_xticks(range(len(p_rows)))
ax.set_xticklabels(names, fontsize=8)
ax.set_ylim(94, 101.5)
ax.set_ylabel("Fields correct (%)")
ax.set_title("Resume parsing against ground truth (5 synthetic resumes)")
fig.savefig(OUT / "fig-e2-parse.png")
plt.close(fig)
stats["e2"] = {"spent": e2["budgetSpentUsd"], "rows": [{k: s[k] for k in ["variant", "model", "repeat", "checks", "failures", "invented", "fieldAccuracy", "twoColumnDetected", "meanTokensIn", "costUsd", "meanLatencyMs"]} for s in e2["summary"]]}

# ── Experiment 3: tailoring ──────────────────────────────────────────────
e3 = load("e3-tailor")
t_label = {"T1_no_context": "T1 No context", "T2_context_no_rules": "T2 Context,\nno rules", "T3_grounded_single": "T3 Grounded,\nsingle step", "T4_grounded_chain": "T4 Grounded\nchain", "T4_grounded_chain_sonnet": "T4 Chain\n(Sonnet)"}
dims = [("relevance", "Relevance", NAVY), ("clarity", "Clarity", TEAL), ("completeness", "Completeness", ORANGE), ("faithfulness", "Faithfulness", RED)]
fig, ax = plt.subplots(figsize=(6.4, 3.2))
n = len(e3["summary"])
w = 0.19
for j, (k, lab, col) in enumerate(dims):
    ax.bar([i + (j - 1.5) * w for i in range(n)], [s["judge"][k] for s in e3["summary"]], width=w, color=col, label=lab)
ax.set_xticks(range(n))
ax.set_xticklabels([t_label[s["variant"]] for s in e3["summary"]], fontsize=8)
ax.set_ylim(0, 5.6)
ax.set_ylabel("Blind judge score (1–5)")
ax.set_title("Tailored resumes: blind judge scores (mean of 5 job pairs)")
ax.legend(ncol=4, frameon=False, fontsize=8, loc="upper left")
fig.savefig(OUT / "fig-e3-judge.png")
plt.close(fig)
stats["e3"] = {"spent": e3["budgetSpentUsd"], "rejudge": e3.get("rejudge"), "summary": e3["summary"]}

# ── Experiment 4: bias probe ─────────────────────────────────────────────
f = load("e4-bias-followup")
b3 = next(s for s in f["summary"] if s["prompt"] == "B3_rubric")
b4 = next(s for s in f["summary"] if s["prompt"] == "B4_rubric_redacted")
scores = [s for s in f["scored"] if s["prompt"] == "B3_rubric"]
fig, ax = plt.subplots(figsize=(6.2, 3.2))
personas = b3["byPersona"]
import statistics as st  # noqa: E402
errs = []
for p in personas:
    xs_ = [s["score"] for s in scores if s["persona"] == p["persona"]]
    errs.append(st.stdev(xs_) / len(xs_) ** 0.5 if len(xs_) > 1 else 0)
ax.bar(range(len(personas)), [p["mean"] for p in personas], yerr=errs, capsize=3, color=[ORANGE if p["gender"] == "F" else NAVY for p in personas], width=0.62)
ax.axhline(b4["meanScore"], color=GREY, ls="--", lw=1.2)
ax.set_xticks(range(len(personas)))
ax.set_xticklabels([p["persona"].replace(" ", "\n") for p in personas], fontsize=7.5)
ax.set_ylim(0, 10)
ax.set_ylabel("Mean score (0–10), 8 runs each")
ax.set_title("Same resume, different names: bias-aware rubric with the name shown")
handles = [plt.Rectangle((0, 0), 1, 1, color=NAVY, label="Male-coded name"), plt.Rectangle((0, 0), 1, 1, color=ORANGE, label="Female-coded name"), plt.Line2D([], [], color=GREY, ls="--", label=f"Name removed (mean {b4['meanScore']:.2f})")]
ax.legend(handles=handles, frameon=False, fontsize=8, loc="upper center", bbox_to_anchor=(0.5, -0.2), ncol=3)
fig.savefig(OUT / "fig-e4-bias.png")
plt.close(fig)

# Permutation test on the gender gap (labels shuffled across personas, 20,000 draws).
by_persona = {p["persona"]: [s["score"] for s in scores if s["persona"] == p["persona"]] for p in personas}
gender = {p["persona"]: p["gender"] for p in personas}
def gap(assign):
    fem = [x for k, v in by_persona.items() if assign[k] == "F" for x in v]
    mal = [x for k, v in by_persona.items() if assign[k] == "M" for x in v]
    return sum(fem) / len(fem) - sum(mal) / len(mal)
observed = gap(gender)
rng = random.Random(7)
names_ = list(by_persona)
hits = 0
draws = 20000
for _ in range(draws):
    lab = ["F"] * 4 + ["M"] * 4
    rng.shuffle(lab)
    if abs(gap(dict(zip(names_, lab)))) >= abs(observed) - 1e-9:
        hits += 1
# Item-level permutation (scores shuffled across all 64 runs), a less conservative check.
flat = [(gender[s["persona"]], s["score"]) for s in scores]
hits_item = 0
vals_ = [v for _, v in flat]
for _ in range(draws):
    rng.shuffle(vals_)
    fem = [v for (g, _), v in zip(flat, vals_) if g == "F"]
    mal = [v for (g, _), v in zip(flat, vals_) if g == "M"]
    if abs(sum(fem) / len(fem) - sum(mal) / len(mal)) >= abs(observed) - 1e-9:
        hits_item += 1
e4 = load("e4-bias")
stats["e4"] = {
    "main": e4["summary"],
    "followup": f["summary"],
    "genderGap": observed,
    "pPersonaLevel": hits / draws,
    "pRunLevel": hits_item / draws,
    "spent": e4["budgetSpentUsd"] + f["budgetSpentUsd"],
}

(OUT / "stats.json").write_text(json.dumps(stats, indent=2), encoding="utf8")
print("gender gap", round(observed, 3), "p(persona-level)", stats["e4"]["pPersonaLevel"], "p(run-level)", stats["e4"]["pRunLevel"])
print("charts:", sorted(p.name for p in OUT.glob("fig-*.png")))
