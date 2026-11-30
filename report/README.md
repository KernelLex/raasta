# CS3995 Prompt Engineering: project report materials

Everything behind the project report, the Prompt Engineering Logbook and the presentation.

## Deliverables (`report/output/`)

| File | What it is |
|---|---|
| `CS3995_Raasta_Project_Report.docx` (+ `.pdf`) | The project report in the department format (32 pages: 6 front matter, 21 chapters, references, appendix) |
| `CS3995_Raasta_Prompt_Engineering_Logbook.docx` (+ `.pdf`) | Deliverable 2: all 27 significant prompts with objective, text, model, output, refinements, observations, contribution |
| `CS3995_Raasta_Presentation.pptx` | 8-slide jury presentation with speaker notes |

## Experiments (`report/experiments/`)

All experiments use synthetic data only and go through the app's own `runAI()` path (same prompts, schemas, validation and cost logging). Spend is recorded in `ai_usage` under a temporary admin test user that is deleted afterwards. Total spend for everything below was about 1.2 US dollars.

| Experiment | Run | Output |
|---|---|---|
| E1 scam detection (84 posts, 5 prompts, 4 models) | `pnpm tsx --conditions=react-server report/experiments/e1-scam.ts` | `results/e1-scam.json` |
| E2 resume parsing (5 resumes, basic/refined, PDF/text) | `pnpm tsx --conditions=react-server report/experiments/e2-parse.ts` | `results/e2-parse.json` |
| E3 resume tailoring (5 pairs, 5 variants, blind judge) | `pnpm vitest run --config report/experiments/vitest.config.mts e3-tailor` | `results/e3-tailor.json` |
| E3 judge re-run with complete ground truth | `pnpm tsx --conditions=react-server report/experiments/e3-rejudge.ts` | updates `results/e3-tailor.json` |
| E4 name-swap bias probe | `pnpm tsx --conditions=react-server report/experiments/e4-bias.ts` | `results/e4-bias.json` |
| E4 follow-up (8 runs per name) | `EXP_REPEATS=8 EXP_ONLY=intern EXP_OUT=e4-bias-followup pnpm tsx --conditions=react-server report/experiments/e4-bias.ts` | `results/e4-bias-followup.json` |

`EXP_LIMIT=2` (E1) or `EXP_LIMIT=1` (E3) runs a small smoke test first. E3 runs under vitest because PDF rendering needs the normal React build. Groq's free plan rate-limits the open models, so E1 takes about 30 minutes.

Data: `tests/fixtures/scam/posts.json` (60 posts), `report/experiments/data/scam-heldout.json` (24 held-out posts written for this report), `tests/fixtures/resumes` (synthetic resumes with ground truth), `tests/fixtures/jds.ts` (synthetic jobs).

## Rebuilding the documents (`report/build/`)

Needs Python with matplotlib, pypdf and PyMuPDF, LibreOffice, and Node.

```bash
python report/build/charts.py        # charts + stats.json from the results
python report/build/diagrams.py      # architecture and workflow diagrams
node report/build/report.js          # pass 1
soffice --headless --convert-to pdf --outdir report/output report/output/CS3995_Raasta_Project_Report.docx
python report/build/pages.py report/output/CS3995_Raasta_Project_Report.pdf report/build/index.json report/build/pages.json
node report/build/report.js report/build/pages.json   # pass 2: contents with page numbers
node report/build/logbook.js
NODE_PATH=<folder with pptxgenjs, react-icons, sharp> PPTX_SKILL_DIR=<pptx skill folder> node report/build/deck.js
```

Screenshots (`report/screenshots/`) were taken from the live site with a synthetic test person by `report/screenshots/capture.ts` (step by step: `setup`, `upload`, `act`, `shot`, `admin`, `cleanup`).
