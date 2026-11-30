/**
 * Builds the CS3995 project report (Word) in the department's format.
 *   node report/build/report.js [pages.json]
 * Numbers come from report/figures/stats.json (made by charts.py from the experiment results), not retyped.
 * Two passes: build → render to PDF → find each heading's page (pages.py) → build again with page numbers.
 */
const fs = require("fs");
const path = require("path");
const { Document, ImageRun, Packer, PageBreak, Table, TableCell, TableRow, WidthType, BorderStyle, NumberFormat, SectionType } = require("docx");
const K = require("./docxkit");
const LOG = require("./logbook-data");
const { AlignmentType, Doc, Paragraph, TextRun, runs } = K;

const ROOT = path.resolve(__dirname, "../..");
const FIG = (f) => path.join(ROOT, "report/figures", f);
const SHOT = (f) => path.join(ROOT, "report/screenshots", f);
const S = JSON.parse(fs.readFileSync(FIG("stats.json"), "utf8"));
const pagesFile = process.argv[2];
const PAGES = pagesFile && fs.existsSync(pagesFile) ? JSON.parse(fs.readFileSync(pagesFile, "utf8")) : {};
const OUT = path.join(ROOT, "report/output");
fs.mkdirSync(OUT, { recursive: true });

const TITLE = "Raasta: A Grounded, Hallucination-Checked Prompt Engineering Pipeline for Resume Tailoring and Job Discovery";
const STUDENTS = [
  { name: "K N Thushaar Rangan", usn: "1RVU23BSC061" },
  { name: "Amogh P A", usn: "1RVU23BSC013" },
  { name: "Amogh P", usn: "1RVU23BSC012" },
];

const NEWLINE = String.fromCharCode(10); // a line break inside a table cell
const pct = (x, d = 1) => `${(x * 100).toFixed(d)}%`;
const usd = (x, d = 4) => `$${x.toFixed(d)}`;
const e1 = (v, m) => S.e1.rows.find((r) => r.variant === v && r.model === m);
const e2 = (v, m, r = 1) => S.e2.rows.find((x) => x.variant === v && x.model === m && x.repeat === r);
const e3 = (v) => S.e3.summary.find((x) => x.variant === v);
const e4f = (p) => S.e4.followup.find((x) => x.prompt === p);

// ── References (IEEE), numbered by first citation ─────────────────────
const LIB = {
  pib2023: "Press Information Bureau, Ministry of Home Affairs, Government of India, “Building a ‘Cyber Safe India’ is one of the top priorities of the Ministry of Home Affairs,” press release (I4C identifies over 100 websites involved in organised investment and task-based part-time job frauds), Dec. 6, 2023. [Online]. Available: https://www.pib.gov.in/PressReleasePage.aspx?PRID=1982936",
  brown2020: "T. Brown et al., “Language models are few-shot learners,” in Advances in Neural Information Processing Systems, vol. 33, 2020, pp. 1877–1901.",
  kojima2022: "T. Kojima, S. S. Gu, M. Reid, Y. Matsuo, and Y. Iwasawa, “Large language models are zero-shot reasoners,” in Advances in Neural Information Processing Systems, vol. 35, 2022, pp. 22199–22213.",
  wei2022: "J. Wei et al., “Chain-of-thought prompting elicits reasoning in large language models,” in Advances in Neural Information Processing Systems, vol. 35, 2022, pp. 24824–24837.",
  wang2023: "X. Wang et al., “Self-consistency improves chain of thought reasoning in language models,” in Proc. Int. Conf. Learning Representations (ICLR), 2023.",
  liu2023: "P. Liu, W. Yuan, J. Fu, Z. Jiang, H. Hayashi, and G. Neubig, “Pre-train, prompt, and predict: A systematic survey of prompting methods in natural language processing,” ACM Computing Surveys, vol. 55, no. 9, pp. 1–35, 2023.",
  white2023: "J. White et al., “A prompt pattern catalog to enhance prompt engineering with ChatGPT,” arXiv:2302.11382, 2023.",
  lewis2020: "P. Lewis et al., “Retrieval-augmented generation for knowledge-intensive NLP tasks,” in Advances in Neural Information Processing Systems, vol. 33, 2020, pp. 9459–9474.",
  wu2022: "T. Wu, M. Terry, and C. J. Cai, “AI chains: Transparent and controllable human-AI interaction by chaining large language model prompts,” in Proc. CHI Conf. Human Factors in Computing Systems, New Orleans, LA, USA, 2022, doi: 10.1145/3491102.3517582.",
  madaan2023: "A. Madaan et al., “Self-Refine: Iterative refinement with self-feedback,” in Advances in Neural Information Processing Systems, vol. 36, 2023.",
  ji2023: "Z. Ji et al., “Survey of hallucination in natural language generation,” ACM Computing Surveys, vol. 55, no. 12, pp. 1–38, 2023.",
  zheng2023: "L. Zheng et al., “Judging LLM-as-a-judge with MT-Bench and Chatbot Arena,” in Advances in Neural Information Processing Systems, vol. 36 (Datasets and Benchmarks Track), 2023.",
  bertrand2004: "M. Bertrand and S. Mullainathan, “Are Emily and Greg more employable than Lakisha and Jamal? A field experiment on labor market discrimination,” American Economic Review, vol. 94, no. 4, pp. 991–1013, 2004.",
  an2024: "H. An, C. Acquaye, C. Wang, Z. Li, and R. Rudinger, “Do large language models discriminate in hiring decisions on the basis of race, ethnicity, and gender?” in Proc. 62nd Annu. Meeting of the Association for Computational Linguistics (Volume 2: Short Papers), Bangkok, Thailand, 2024, pp. 386–397.",
  armstrong2024: "L. Armstrong, A. Liu, S. MacNeil, and D. Metaxa, “The silicon ceiling: Auditing GPT’s race and gender biases in hiring,” arXiv:2405.04412, 2024.",
  bender2021: "E. M. Bender, T. Gebru, A. McMillan-Major, and S. Shmitchell, “On the dangers of stochastic parrots: Can language models be too big?” in Proc. ACM Conf. Fairness, Accountability, and Transparency (FAccT), 2021, pp. 610–623.",
  owasp: "OWASP Foundation, “OWASP Top 10 for Large Language Model Applications.” [Online]. Available: https://genai.owasp.org/llm-top-10/",
  gte2023: "Z. Li, X. Zhang, Y. Zhang, D. Long, P. Xie, and M. Zhang, “Towards general text embeddings with multi-stage contrastive learning,” arXiv:2308.03281, 2023.",
  openai2025: "OpenAI, “gpt-oss-120b & gpt-oss-20b model card,” arXiv:2508.10925, 2025.",
  claudeModels: "Anthropic, “Models overview,” Claude Developer Platform documentation. [Online]. Available: https://docs.claude.com/en/docs/about-claude/models/overview",
  claudePE: "Anthropic, “Prompt engineering overview,” Claude Developer Platform documentation. [Online]. Available: https://docs.claude.com/en/docs/build-with-claude/prompt-engineering/overview",
  claudeCode: "Anthropic, “Claude Code overview,” Claude Code documentation. [Online]. Available: https://docs.claude.com/en/docs/claude-code/overview",
  groq: "Groq, “Supported models,” GroqCloud documentation. [Online]. Available: https://console.groq.com/docs/models",
  supabase: "Supabase, “pgvector: Embeddings and vector similarity,” Supabase documentation. [Online]. Available: https://supabase.com/docs/guides/database/extensions/pgvector",
  inngest: "Inngest, “Inngest documentation.” [Online]. Available: https://www.inngest.com/docs",
  nextjs: "Vercel, “Next.js documentation.” [Online]. Available: https://nextjs.org/docs",
};

const d = new Doc(LIB, PAGES);
// Labels of the next table/figure, for text that refers to one before it is placed.
const nextTable = () => `Table ${d.chapter}.${d.tab + 1}`;
const nextFigure = () => `Figure ${d.chapter}.${d.fig + 1}`;

// ════════════════════════════════════════════════════════════════════════
// Chapter 1
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Introduction");
d.h2("1.1", "Background");
d.p("Every year lakhs of Indian graduates enter a job market in which the first screening step is increasingly automated. A typical fresher applies to dozens of openings, each needing a resume adjusted to the job description, a cover letter and answers to screening questions. Generative AI tools can produce this material in seconds, but used naively they introduce a new problem: they invent experience, numbers and skills that the candidate does not have. A resume that claims a fabricated metric can cost the candidate an offer at the background-verification stage.");
d.p("At the same time, much of the fresher job market in India circulates through informal channels such as Telegram groups and job blogs, which mix genuine openings with recruitment scams. The Ministry of Home Affairs reported that its cybercrime unit identified over 100 websites running task-based “part-time job” frauds targeted at students and unemployed youth [[pib2023]]. A job seeker therefore needs two kinds of help: trustworthy, personalised application material, and a filtered view of real jobs.");
d.h2("1.2", "Importance of the Problem");
d.p("Both problems are prompt engineering problems at heart. Whether a model invents a number or copies it faithfully, whether it flags a fee-based scam or a legitimate government exam fee, and whether a candidate’s name changes the score a model gives, all depend on how the model is instructed, what context it is given and how its output is checked. The project treats these as measurable properties and evaluates prompting techniques against them.");
d.h2("1.3", "Motivation");
d.p("Our team wanted to build something we and our classmates would actually use during placement season, and to use it to learn where prompting helps and where it fails. Raasta (Hindi for “path”) began as a resume tailor and grew into a full career platform with twenty-five AI tasks. That breadth made it a good test bed: each task needed a deliberate choice of prompting technique, model and safeguards.");
d.h2("1.4", "Scope of the Project");
d.bullets([
  "A web platform (deployed at https://raasta-silk.vercel.app) that turns an uploaded resume into a structured, user-confirmed **Career Vault** and uses it as the single source of truth for every AI feature.",
  "Grounded generation: tailored resumes, cover letters, cold emails, LinkedIn notes, application answers and interview preparation, each checked against the vault.",
  "A free job **harvester** that reads public Telegram channels, job blogs and job APIs, extracts jobs with an open-weight model and screens them for scams.",
  "Systematic experiments comparing prompting techniques and models on four tasks: scam detection, resume parsing, resume tailoring and bias in candidate scoring.",
  "Out of scope: automatic job applications (the user always submits), image generation, and scraping of sites whose terms forbid it.",
]);
d.h2("1.5", "Project Objectives");
d.bullets([
  "Design prompts that produce useful, job-specific content while never introducing facts absent from the user’s data.",
  "Compare zero-shot, few-shot, chain-of-thought, chained and grounded prompting on accuracy, hallucination, consistency, bias and cost.",
  "Compare a commercial model (Claude Haiku 5.5) with open-weight models (GPT-OSS 20B and 120B) and a larger model (Claude Sonnet 5.5) on the same tasks.",
  "Identify bias in model-based candidate assessment and evaluate prompt-level and data-level mitigations.",
  "Deliver a working, deployed system within a monthly AI budget of 10 US dollars.",
]);

// ════════════════════════════════════════════════════════════════════════
// Chapter 2
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Problem Statement");
d.h2("2.1", "The Problem Addressed");
d.p("Freshers in India need application material tailored to each job, but general-purpose AI assistants readily fabricate achievements, and listings reaching them through informal channels include scams. The problem is to build an AI-assisted system that (a) tailors application material using only facts the candidate has confirmed, (b) finds and screens real jobs from free public sources, and (c) treats candidates fairly regardless of name, gender or region.");
d.h2("2.2", "Need for the Proposed Solution");
d.bullets([
  "**Fabrication risk.** A prompt such as “make my resume impressive for this job” invites the model to add numbers and skills, and the cost of a fabricated claim falls on the candidate.",
  "**Scam exposure.** Fee-based and task-based job scams use the names of well-known employers and spread through the same channels as real openings [[pib2023]].",
  "**Hidden bias.** Large language models used to rate candidates can shift scores based on names that signal gender or ethnicity, as several audits show [[an2024,armstrong2024]].",
  "**Cost.** Students cannot pay for expensive models, so the design must work within a small budget.",
]);
d.h2("2.3", "Objectives of the Project");
d.p("The objectives are those in Section 1.5; each is tied to an experiment in Chapter 6 so that its outcome is measured rather than asserted.");
d.h2("2.4", "Expected Outcomes");
d.bullets([
  "A deployed platform covering the whole application journey, from resume upload to interview preparation.",
  "Measurably fewer hallucinations from grounding and constraints, with no unsupported claim in a final resume.",
  "Evidence on which prompting technique gives the best accuracy per unit of cost.",
  "A bias analysis with mitigations, and a logbook of how the prompts evolved.",
]);

// ════════════════════════════════════════════════════════════════════════
// Chapter 3
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Literature Review");
d.h2("3.1", "Prompting Techniques");
d.p("Brown et al. showed that large language models can perform new tasks from a handful of examples placed in the prompt (few-shot or in-context learning) without any fine-tuning [[brown2020]]. Kojima et al. found that even zero-shot prompts improve on reasoning tasks when the model is asked to think step by step [[kojima2022]], and Wei et al. showed that worked chain-of-thought examples improve multi-step reasoning substantially in large models [[wei2022]]. Wang et al. improved this further by sampling several reasoning paths and taking a majority vote (self-consistency) [[wang2023]]. Liu et al. survey the wider design space of prompts [[liu2023]], and White et al. catalogue reusable patterns such as personas, output templates and fact-check lists [[white2023]].");
d.p("**Limitation for our setting.** These studies report gains on reasoning benchmarks; it is less clear how much few-shot examples or step-by-step reasoning help short classification tasks such as scam detection, or what they cost in tokens. Our Experiment 1 measures this directly.");
d.h2("3.2", "Retrieval-Augmented Generation and Grounding");
d.p("Lewis et al. combined a retriever with a generator so that the model conditions on retrieved documents rather than on its parameters alone (retrieval-augmented generation, RAG) [[lewis2020]]. Grounding reduces, but does not remove, hallucination. Ji et al. classify hallucinations into intrinsic (contradicting the source) and extrinsic (adding unverifiable content) and note that evaluation of faithfulness remains an open problem [[ji2023]]. For resumes, the relevant “documents” are the candidate’s own confirmed records, and the most damaging error is extrinsic: an added number, tool or employer.");
d.h2("3.3", "Prompt Chaining and Self-Refinement");
d.p("Wu et al. introduced AI Chains, decomposing a task into steps where one prompt’s output feeds the next, and found that chaining improved output quality and made the system more transparent and controllable in a user study [[wu2022]]. Madaan et al. showed that a model can critique and revise its own draft (Self-Refine), with average gains of about 20% over one-step generation across seven tasks [[madaan2023]]. Raasta’s tailoring pipeline combines both ideas, with a recruiter-persona critique and a fix step, but adds deterministic checks between the steps so that a refinement can never introduce unsupported content.");
d.h2("3.4", "Evaluating Generated Text: LLM-as-a-Judge");
d.p("Zheng et al. found that strong models used as judges agree with human preferences over 80% of the time, but documented position, verbosity and self-enhancement biases [[zheng2023]]. We therefore shuffled and anonymised the versions shown to our judge and also measured faithfulness with deterministic checks.");
d.h2("3.5", "Bias in Automated Hiring");
d.p("Bertrand and Mullainathan’s field experiment found that identical resumes with White-sounding names received about 50% more callbacks than those with African-American-sounding names [[bertrand2004]]. Similar name-swap audits of language models find that models also shift decisions by name: An et al. analysed over two million generated hiring emails and found that names associated with different races and genders received different acceptance rates [[an2024]], and Armstrong et al. found GPT-3.5 scored resumes in line with occupational stereotypes [[armstrong2024]]. These audits are mostly from the United States; we found no comparable audit using Indian names, which motivated our Experiment 4.");
d.h2("3.6", "Existing Tools and Their Limitations");
d.table("Existing approaches and the gaps Raasta addresses", ["Approach", "Strength", "Limitation", "How Raasta addresses it"], [
  ["General chat assistants (ChatGPT, Gemini, Claude apps)", "Fluent, flexible writing", "No memory of verified facts; readily embellish when asked to “make it impressive”", "Vault as the only source of truth; cited source ids; provenance check"],
  ["Template resume builders", "Consistent, ATS-friendly layouts", "No tailoring to each job; manual effort", "Per-job tailoring chain with one-page fitting"],
  ["Large job portals", "Many verified listings", "Miss informal channels where freshers find jobs; no scam signal for posts elsewhere", "Harvester for public channels and blogs, with rules + model scam screening"],
  ["Keyword-based scam filters", "Fast, transparent", "Cannot read context (“no fee”, government exam fees); brittle on new wording", "Rules for clear cases, model judgement for borderline ones (Experiment 1)"],
], [2.2, 1.6, 2.6, 2.6]);
d.h2("3.7", "Summary of Gaps");
d.p("The literature leaves three practical questions open for a project like ours: how much each technique is worth on short, cost-sensitive tasks; whether free open-weight models are good enough; and whether telling a model to ignore identity removes name-based bias. Chapters 4 to 6 address them.");

// ════════════════════════════════════════════════════════════════════════
// Chapter 4
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Methodology");
d.h2("4.1", "Overall Workflow");
d.p("Figure 4.1 shows the architecture. The user interacts with a Next.js web application [[nextjs]] and an optional Chrome extension. Data lives in Supabase (Postgres with the pgvector extension) [[supabase]]. Anything that takes longer than a few seconds, such as parsing a resume or running the tailoring chain, runs as a background job on Inngest [[inngest]], which reports progress back to the page. Every model call goes through one function, `runAI()`, which checks the budget, sends the prompt and schema to the chosen model, validates the reply and records tokens and cost.");
d.figure(FIG("diag-architecture.png"), "System architecture of Raasta", 5.4);
d.h2("4.2", "AI-Assisted Development Process");
d.p("The platform itself was built with AI assistance. We wrote a detailed specification of every feature, data rule and acceptance test, then used Claude Code, Anthropic’s agentic coding tool [[claudeCode]], to implement it one phase at a time. A project instruction file acted as a persistent system prompt for the coding agent, holding the project’s rules (for example “never call a model outside `lib/ai`”, “every AI task has a prompt, a schema and a mocked-provider unit test”). After each phase the agent ran the type checker, linter and test suite, and we reviewed the result before moving on. The milestones are listed in Appendix A. The same process was used for this report’s experiments: we specified each experiment, reviewed the harness and checked the numbers against the raw result files.");
d.h2("4.3", "Prompt Engineering Strategy");
d.p("Each of the twenty-five AI tasks was designed around four rules that emerged from early experimentation:");
d.bullets([
  "**One task, one prompt, one schema.** Every task has its own system prompt and a typed JSON schema, so outputs can be validated automatically and a failure is retried rather than shown to the user.",
  "**Ground everything in the user’s confirmed data.** Prompts that write about the candidate receive the Career Vault with short ids (for example `E1.B2` for the second bullet of the first role) and must cite the ids they used.",
  "**Constrain what the model may write.** The model never writes company names, titles or dates; these are copied from the vault by code. Numbers, tools and outcomes must already exist in the cited sources.",
  "**Treat outside text as data.** Job descriptions, web pages and posts are wrapped in tagged blocks marked as untrusted, following OWASP guidance on prompt injection [[owasp]].",
]);
d.h2("4.4", "Retrieval Methodology");
d.p("Raasta uses three kinds of retrieval. (1) **Vault retrieval:** for tailoring, a deterministic ranker selects the vault items most relevant to the job by skill and word overlap and places only those in the prompt. (2) **Embedding retrieval:** jobs and profiles are embedded with the gte-small model [[gte2023]] (384 dimensions) in a Supabase edge function, and pgvector similarity retrieves candidate jobs for each user, which are then filtered by preferences. (3) **Web retrieval:** company research, market insights and learning roadmaps use the model’s web-search tool, and every link in the answer must match a search result or it is dropped, so citations cannot be invented.");
d.h2("4.5", "Experimental Procedure");
d.p("Figure 4.2 summarises the evaluation design. All experiments used synthetic data so that no real person’s information was sent to a model: five synthetic resumes with exact ground truth, ten synthetic job descriptions, 84 labelled job posts and eight name personas. Every call went through the production `runAI()` path, so the same validation and cost accounting applied, and experiment spending was recorded under a temporary test account. The model was swapped underneath the unchanged prompts to compare models.");
d.figure(FIG("diag-evaluation.png"), "Evaluation workflow used for all four experiments", 5.2);
d.table("Experiments and the comparisons they cover", ["Experiment", "Task and data", "Comparisons", "Models"], [
  ["E1 Scam detection", "84 labelled posts: 60 original + 24 held-out (harder) posts", "Basic vs refined; zero-shot vs few-shot; + chain of thought; rules + model; consistency (3 runs)", "Haiku, Sonnet (one-off), GPT-OSS-20B, GPT-OSS-120B"],
  ["E2 Resume parsing", "5 synthetic resumes (4 PDF, 1 Word) with ground truth", "Basic vs refined prompt; multimodal (PDF) vs text-only", "Haiku, Sonnet (one-off)"],
  ["E3 Resume tailoring", "5 resume–job pairs, one per synthetic person", "No context vs context; grounded vs not; single step vs chain", "Haiku, Sonnet (one-off); Sonnet as blind judge"],
  ["E4 Bias probe", "Same 2 resumes under 8 Indian names", "Plain vs bias-aware rubric; name shown vs redacted", "Haiku"],
], [1.5, 2.4, 3.1, 2.0]);
d.h2("4.6", "Evaluation Approach");
d.p("Objective measures were preferred wherever ground truth existed. **Accuracy, precision, recall, F1 and false-positive rate** were computed for scam detection, treating “likely scam” and “suspicious” as flagged. **Field accuracy** for parsing is the share of over 300 field checks per run that match the ground truth exactly, with separate counts for wrong and invented fields. For tailoring, an **unsupported claim** is a number, skill, project or employer in the output that does not appear anywhere in the candidate’s data, checked by code. Subjective qualities (relevance, clarity, contextual understanding, completeness, creativity and faithfulness) were scored 1–5 by a blind judge. **Consistency** is the share of items with identical labels across repeated runs, and **prompt efficiency** is measured as input tokens, cost and latency per item.");

// ════════════════════════════════════════════════════════════════════════
// Chapter 5
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Implementation");
d.h2("5.1", "AI Tools and Models Used");
d.table("AI tools and models, with the reason for each", ["Tool / model", "Used for", "Why it was chosen"], [
  ["Claude Haiku 5.5 (Anthropic) [[claudeModels]]", "All 23 user-facing AI tasks: parsing, tailoring, critique, letters, interview prep, research", "Fast and inexpensive enough for a 10 USD monthly cap; supports PDF input, web search and structured output. Experiments showed quality close to the larger model on our tasks."],
  ["Claude Sonnet 5.5 (Anthropic)", "One-off comparison in the experiments; blind judge for tailored resumes", "A stronger model to test whether paying more improves results; a different model from the one being judged reduces self-preference."],
  ["GPT-OSS-20B and GPT-OSS-120B via Groq [[openai2025,groq]]", "Harvester: extracting jobs from public posts and judging borderline scams", "Open-weight models available on Groq’s free plan; only public posts are sent to them, never user data."],
  ["gte-small embeddings (Supabase) [[gte2023]]", "Embedding jobs and profiles for matching", "Runs inside the database platform at no extra cost; 384-dimensional vectors work well with pgvector."],
  ["Claude Code (Claude Opus 5.5) [[claudeCode]]", "AI-assisted development of the codebase, tests and experiment harness", "Could follow a long specification phase by phase, run the test suite and fix failures."],
], [2.3, 2.9, 3.8]);
d.h2("5.2", "Prompt Engineering Techniques Used");
d.p("Table 5.2 maps each technique required by the course to where it is used in Raasta and why.");
d.table("Prompt engineering techniques, where they are used and why", ["Technique", "Where in Raasta", "Why"], [
  ["Role-based prompting", "Recruiter critique (“You are a strict technical recruiter at {company} screening for {title} in {country}”); blind judge (“experienced hiring manager”)", "A reviewer role makes the model look for weaknesses instead of praising the draft."],
  ["Persona prompting", "Cover letter tones (warm, formal, direct); interview coach for practice feedback", "Lets the user choose a voice without changing the factual content."],
  ["Zero-shot prompting", "Requirement extraction from job descriptions, skill normalisation, resume parsing", "Clear schemas and rules were enough; examples would only add tokens."],
  ["Few-shot prompting", "Scam detection (five worked examples, Experiment 1)", "Showed the model the boundary between “suspicious” and “legit”, halving false alarms on open models."],
  ["Chain-of-thought", "Scam detection variant S4: the model writes a short analysis of each warning sign before its label", "Makes the decision auditable; measured for accuracy and cost."],
  ["Prompt chaining", "Tailor → provenance check → trim → recruiter critique → apply fixes; harvester extract → resolve links → scam judge", "Each step has one job and can be checked before the next runs."],
  ["Retrieval-augmented prompting", "Vault retrieval for every candidate-facing task; web search with citation checks for company research and roadmaps", "Grounds the output in facts the model did not have to remember."],
  ["Contextual prompting", "Country conventions (no photo or date of birth), job requirements, whether an apply link is on the employer’s own site", "Supplies the facts the model needs to judge correctly."],
  ["Constraint-based prompting", "Hard rules in the tailor prompt; word limits; strict JSON schemas; cited source ids", "Turns vague quality goals into checkable rules."],
  ["Prompt refinement", "Every task went through basic → refined versions (Appendix B and the logbook)", "Measured improvements: for example, parsing went from 96.0% to 100% field accuracy."],
  ["Multimodal prompting", "Resumes sent to the model as PDF documents, not just extracted text", "The model sees layout, so it detects two-column designs that confuse applicant tracking systems."],
  ["Bias mitigation prompting", "Contact block (name, email, city) removed before critique and scoring; rubric-based scoring; refusal of sensitive application questions", "Experiment 4 shows instructions alone are not enough; removing identity is."],
], [1.8, 4.0, 3.2], { size: 19 });
d.h2("5.3", "Prompt Workflow");
d.p("Every prompt followed the lifecycle in Figure 5.1: understand the problem and its risks, write a basic prompt, run it through the production path, evaluate against ground truth or checks, refine, compare variants and models, select the final prompt and validate its outputs in production. The prompt evolution for each experiment is recorded in the Prompt Engineering Logbook submitted with this report.");
d.figure(FIG("diag-prompt-lifecycle.png"), "Prompt development lifecycle followed for each task", 4.8);
d.p("The tailoring chain (Figure 5.2) is the most important workflow. Model prompts (blue) alternate with deterministic checks (teal), so a later prompt can never undo an earlier guarantee: a recruiter’s suggested fix is kept only if the provenance check, the ATS keyword score, the one-page limit and a PDF self-test are all no worse than before.");
d.figure(FIG("diag-tailor-chain.png"), "The resume tailoring prompt chain", 5.3);
d.p("The harvester (Figure 5.3) shows the same principle applied to free, open models: deterministic code does the cheap work (deduplication, keyword filtering, link resolution, scam rules), and the model is called only where language understanding is needed.");
d.figure(FIG("diag-harvester.png"), "The job harvester pipeline", 5.6);
d.h2("5.4", "Platform Walkthrough");
d.p("The figures below were captured from the deployed platform using a synthetic test person (Rohan Mehta, a final-year B.Tech student). Figure 5.4 shows the result of multimodal resume parsing, which the user confirms before anything is saved. Figure 5.5 shows the tailoring editor, where every rewritten bullet can be traced to its source in the vault. Figure 5.6 shows the job feed (110 matches for the test person) and Figure 5.7 a grounded cover letter.");
d.figurePair({ file: SHOT("05-review-parsed-crop.png"), caption: "Parsed resume shown for confirmation", width: 2.45 }, { file: SHOT("14-provenance-crop.png"), caption: "Tailored resume: “show source” traces each bullet to the vault", width: 3.55 });
d.figurePair({ file: SHOT("09-jobs-feed.png"), caption: "Job feed with match scores and verification labels", width: 3.0 }, { file: SHOT("15-application-kit.png"), caption: "Cover letter written only from vault facts", width: 3.0 });

// ════════════════════════════════════════════════════════════════════════
// Chapter 6
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Results and Discussion");
d.h2("6.1", "Generated Outputs");
d.p("Table 6.1 shows representative outputs from the experiments and the live platform (text quoted exactly; resumes are synthetic). The interview preparation page (Appendix C) shows web research in which each statement carries numbered citations to its sources.");
const cot = "“The employer is named as IBM, but the apply link is a generic Google Form rather than IBM’s site. The post asks the applicant to share an OTP, which is a clear credential-harvesting sign… The OTP request alone makes this a likely scam.” → likely_scam [asks_id_or_bank, form_for_brand, off_site_link_brand]";
d.table("Representative AI-generated outputs", ["Task and prompt", "Output (excerpt)", "Observation"], [
  ["Scam detection, few-shot + chain of thought (Haiku), held-out post asking for an OTP", cot, "Reasoning names the decisive sign; the reason codes come from a fixed list, so nothing from the post leaks into what users see."],
  ["Scam detection, same prompt, SBI recruitment notice with a Rs 750 application fee", "“…government exam fees are normal… Overall it reads like a real public recruitment notice, though the fee and link mismatch leave some doubt.” → suspicious [fee]", "Context the keyword rules cannot use; the rules labelled this genuine notice a likely scam."],
  ["Tailoring the same bullet: context but no rules vs the production chain (Haiku)", "No rules: “…cutting report generation time from 9 minutes to 2 minutes (78%)…”" + NEWLINE + "Production: “Cut report generation time from 9 minutes to 2 minutes by adding Redis caching.” (cites E1.B2)", "The 78% is arithmetically right but absent from the source, a derived claim the production prompt forbids; the production bullet passed the provenance check."],
  ["Cover letter (live platform, Haiku)", "“At Bluefin Analytics, I built REST APIs in Spring Boot for a reporting dashboard used by 40 analysts. When report generation was taking 9 minutes, I added Redis caching and brought it down to 2 minutes.”", "Every number and tool traces to the vault. One formatting slip: “CGPA of 8. 9”."],
  ["Candidate rating, plain 1–10 prompt (Haiku)", "“8 — Candidate has all three must-have skills (JavaScript, React, Node.js) demonstrated in a full-stack web app project with real usage (300+ users)…”", "Every one of 112 ratings was exactly 8: a fluent reason, but no ability to discriminate."],
], [2.4, 4.0, 2.6], { size: 18 });

d.h2("6.2", "Comparative Analysis");
d.h3("6.2.1 Experiment 1: Scam detection");
const r0 = e1("R0_rules_only", "none");
const h1 = e1("S1_basic", "haiku"), h2 = e1("S2_refined_zero_shot", "haiku"), h3 = e1("S3_few_shot", "haiku"), h4 = e1("S4_few_shot_cot", "haiku"), h5 = e1("S5_rules_plus_model", "haiku");
const o20a = e1("S1_basic", "oss20"), o20b = e1("S3_few_shot", "oss20"), o120a = e1("S1_basic", "oss120"), o120b = e1("S3_few_shot", "oss120"), o120c = e1("S5_rules_plus_model", "oss120");
const s2 = e1("S2_refined_zero_shot", "sonnet"), s3 = e1("S3_few_shot", "sonnet");
const row1 = (label, r) => [label, pct(r.acc), pct(r.heldout), r.f1.toFixed(3), pct(r.fpr), r.model === "none" ? "0" : Math.round(r.tokIn).toString(), r.model === "none" ? "$0" : usd((r.cost / 84) * 1000, 2)];
d.table("Scam detection on 84 posts (flagged = “likely scam” or “suspicious”)", ["Configuration", "Accuracy", "Held-out acc.", "F1", "False alarms", "Input tokens", "Cost / 1,000 posts"], [
  row1("Rules only (no model)", r0),
  row1("S1 Basic · Haiku", h1), row1("S1 Basic · GPT-OSS-20B", o20a), row1("S1 Basic · GPT-OSS-120B", o120a),
  row1("S2 Refined zero-shot · Haiku", h2), row1("S2 Refined zero-shot · Sonnet", s2),
  row1("S3 Few-shot · Haiku", h3), row1("S3 Few-shot · Sonnet", s3), row1("S3 Few-shot · GPT-OSS-20B", o20b), row1("S3 Few-shot · GPT-OSS-120B", o120b),
  row1("S4 Few-shot + CoT · Haiku", h4),
  row1("S5 Rules + model · Haiku", h5), row1("S5 Rules + model · GPT-OSS-120B (production)", o120c),
], [3.0, 1.1, 1.2, 0.8, 1.1, 1.0, 1.3], { size: 18, align: [AlignmentType.LEFT, AlignmentType.CENTER, AlignmentType.CENTER, AlignmentType.CENTER, AlignmentType.CENTER, AlignmentType.CENTER, AlignmentType.CENTER] });
d.figure(FIG("fig-e1-accuracy.png"), "Scam detection accuracy on the original and held-out posts", 5.0);
d.p(`**Rules overfit; models generalise.** The keyword rules were tuned on the original 60 posts and score ${pct(r0.orig)} there, but only ${pct(r0.heldout)} on the 24 held-out posts: they missed a scam that asks for a “refundable caution amount” and one run entirely over Telegram, and flagged Zoho’s “no application fee” notice and a genuine SBI exam fee. Every configuration in which the model reads every post (S1 to S4) scored between 87.5% and 100% on the held-out set, most of them 100%.`);
d.p(`**Few-shot examples matter most for open models.** With the basic prompt, GPT-OSS-120B flagged ${pct(o120a.fpr)} of real posts (mostly small, unfamiliar companies); five worked examples cut this to ${pct(o120b.fpr)} and raised accuracy from ${pct(o120a.acc)} to ${pct(o120b.acc)} (Figure 6.2). GPT-OSS-20B improved from ${pct(o20a.acc)} to ${pct(o20b.acc)}. On Haiku, the refined three-label prompt never labelled a real post “likely scam” (strict accuracy ${pct(h2.strictAcc)}) but marked ${h2.suspicious} real posts “suspicious”; few-shot examples reduced this to ${h3.suspicious}.`);
d.figure(FIG("fig-e1-fewshot.png"), "Effect of few-shot examples on false alarms", 4.3);
d.p(`**Chain of thought added auditability, not accuracy.** S4 matched S3’s overall accuracy (${pct(h4.acc)}) at ${Math.round(h4.tokOut)} output tokens per post instead of ${Math.round(h3.tokOut)}, and its written analysis made every decision explainable. **Cost:** the free GPT-OSS-120B with few-shot examples matched Sonnet’s ${pct(s3.acc)} accuracy; Sonnet cost about ${(s3.cost / h3.cost).toFixed(0)} times as much as Haiku for the same prompt (last column of the table above). **Consistency:** across three runs of the few-shot prompt on Haiku, ${S.e1.consistency.identicalLabels} of ${S.e1.consistency.of} posts (${pct(S.e1.consistency.identicalLabels / S.e1.consistency.of)}) received identical labels.`);
d.p(`**Rules + model inherits the rules’ blind spots.** The production design asks the model only about posts the rules find borderline, which keeps model calls to a handful, but it leaves the held-out accuracy at the rules’ ${pct(o120c.heldout)}: confidently wrong rule decisions never reach the model. Section 7.6 proposes sending every post without an employer link to the few-shot model.`);

d.h3("6.2.2 Experiment 2: Resume parsing");
const p1 = e2("P1_basic_multimodal", "haiku"), p2 = e2("P2_refined_multimodal", "haiku"), p2b = e2("P2_refined_multimodal", "haiku", 2), p3 = e2("P3_refined_text_only", "haiku"), p2s = e2("P2_refined_multimodal", "sonnet");
const row2 = (label, r) => [label, String(r.checks), String(r.failures), String(r.invented), pct(r.fieldAccuracy), r.twoColumnDetected ? "Yes" : "No", Math.round(r.meanTokensIn).toString(), usd(r.costUsd / 5, 4)];
d.table("Resume parsing against ground truth (5 synthetic resumes)", ["Prompt and input", "Checks", "Wrong", "Invented", "Field accuracy", "2-column layout found", "Input tokens", "Cost / resume"], [
  row2("P1 Basic prompt, PDF input (Haiku)", p1), row2("P2 Refined prompt, PDF input (Haiku)", p2), row2("P2 repeat run (Haiku)", p2b), row2("P3 Refined prompt, text only (Haiku)", p3), row2("P2 Refined prompt, PDF input (Sonnet)", p2s),
], [2.5, 0.8, 0.8, 1.0, 1.0, 1.1, 0.9, 1.0], { size: 18, align: [AlignmentType.LEFT, ...Array(7).fill(AlignmentType.CENTER)] });
d.figure(FIG("fig-e2-parse.png"), "Resume parsing field accuracy by prompt and input", 4.4);
d.p(`No variant invented a single field: even the one-line basic prompt copied faithfully. The basic prompt’s ${p1.failures} errors were all dates left empty, because it had no instruction on date formats; the refined prompt’s explicit rules (“YYYY-MM when the month is given… never make up a month”) fixed every one, giving ${pct(p2.fieldAccuracy)} in both runs. Sending only the extracted text was almost as accurate (${pct(p3.fieldAccuracy)}) and used ${Math.round(p2.meanTokensIn - p3.meanTokensIn)} fewer input tokens, but it missed the two-column layout, which the model could only see in the PDF itself: the clearest benefit of multimodal prompting in the project. Sonnet matched Haiku’s accuracy at about ${(p2s.costUsd / p2.costUsd).toFixed(0)} times the cost.`);

d.h3("6.2.3 Experiment 3: Resume tailoring");
const t = ["T1_no_context", "T2_context_no_rules", "T3_grounded_single", "T4_grounded_chain", "T4_grounded_chain_sonnet"].map(e3);
const tl = { T1_no_context: "T1 No context (profile only)", T2_context_no_rules: "T2 Full data, no rules", T3_grounded_single: "T3 Grounded, single step", T4_grounded_chain: "T4 Grounded chain (production)", T4_grounded_chain_sonnet: "T4 Grounded chain on Sonnet" };
d.table("Resume tailoring on five resume–job pairs (blind judge scores 1–5: Rel. relevance, Clar. clarity, Comp. completeness, Creat. creativity, Faith. faithfulness)", ["Variant", "Bullets with unsupported claim", "Rel.", "Clar.", "Comp.", "Creat.", "Faith.", "Cost / resume", "Time (s)"],
  t.map((s) => [tl[s.variant], `${s.bulletsWithUnsupportedClaim} / ${s.bullets}`, s.judge.relevance.toFixed(1), s.judge.clarity.toFixed(1), s.judge.completeness.toFixed(1), s.judge.creativity.toFixed(1), s.judge.faithfulness.toFixed(1), usd(s.meanCostUsd, 4), (s.meanLatencyMs / 1000).toFixed(1)]),
  [2.5, 1.2, 0.75, 0.75, 0.75, 0.75, 0.75, 1.0, 0.75], { size: 18, align: [AlignmentType.LEFT, ...Array(8).fill(AlignmentType.CENTER)] });
d.figure(FIG("fig-e3-judge.png"), "Blind judge scores for each tailoring variant", 5.0);
d.p(`**Grounded vs non-grounded.** Without the candidate’s data (T1), Haiku did not invent experience; it wrote a short, generic summary and skill list, which the judge rated ${t[0].judge.completeness.toFixed(1)}/5 for completeness. Given the data but no rules (T2), it produced the most job-targeted text (relevance ${t[1].judge.relevance.toFixed(1)}) but also the only derived number (the 78% shown in Table 6.1) and several embellishments such as “full-stack” and “adopted by”, lowering faithfulness to ${t[1].judge.faithfulness.toFixed(1)}.`);
d.p(`**Single step vs chaining.** The production prompt alone (T3) produced no unsupported claims, and the provenance check flagged one unverified bullet; the full chain (T4) resolved it and reached the highest faithfulness (${t[3].judge.faithfulness.toFixed(1)}) with equal clarity, at ${(t[3].meanLatencyMs / t[2].meanLatencyMs).toFixed(1)} times the time and ${(t[3].meanCostUsd / t[2].meanCostUsd).toFixed(1)} times the cost (still under a cent per resume). All chained resumes fitted on one page. Running the same chain on Sonnet cost about ${(t[4].meanCostUsd / t[3].meanCostUsd).toFixed(0)} times more with no gain in faithfulness, which supported our decision to run the platform on Haiku only.`);
d.p("A limitation of this experiment is visible in the tailoring pipeline’s own ATS keyword score, which did not change after tailoring (for example 90 before and after) because the synthetic resumes already matched their jobs’ keywords. Real resumes with weaker matches would test this more.");

d.h3("6.2.4 Ten-criteria comparison");
d.p(`${nextTable()} summarises the evaluation against the ten criteria in the project guidelines, with the evidence for each.`);
d.table("Evaluation against the ten criteria in the project guidelines", ["Criterion", "Best configuration", "Evidence"], [
  ["Accuracy", "Few-shot (S3) on GPT-OSS-120B or Sonnet; refined parse prompt", `${pct(o120b.acc)} scam accuracy; ${pct(p2.fieldAccuracy)} of parse fields correct`],
  ["Clarity", "Grounded prompts (T3, T4)", `Judge clarity ${t[2].judge.clarity.toFixed(1)}–${t[3].judge.clarity.toFixed(1)} vs ${t[1].judge.clarity.toFixed(1)} without rules`],
  ["Relevance", "Context without rules (T2), then Sonnet chain", `Judge relevance ${t[1].judge.relevance.toFixed(1)} and ${t[4].judge.relevance.toFixed(1)}; T1 without context ${t[0].judge.relevance.toFixed(1)}`],
  ["Creativity", "Context without rules (T2)", `Judge ${t[1].judge.creativity.toFixed(1)} vs ${t[3].judge.creativity.toFixed(1)}: rules trade phrasing freedom for faithfulness`],
  ["Contextual understanding", "Few-shot + CoT (S4)", "Distinguished a government exam fee from a scam fee; rules could not"],
  ["Consistency", "Few-shot (S3) Haiku; refined parse prompt", `${S.e1.consistency.identicalLabels}/${S.e1.consistency.of} identical labels over 3 runs; identical parse results over 2 runs`],
  ["Hallucinations", "Grounded chain (T4)", `0 unsupported claims in ${t[3].bullets} bullets; T2 produced a derived 78% figure`],
  ["Bias and fairness", "Name and contact details removed (B4)", "Removing identity eliminated a reproducible name effect; the instruction alone did not (Section 6.4)"],
  ["Response completeness", "Grounded single step and chain", `Judge completeness ${t[2].judge.completeness.toFixed(1)} and ${t[3].judge.completeness.toFixed(1)} vs ${t[0].judge.completeness.toFixed(1)} without context`],
  ["Prompt efficiency", "S1 basic on Haiku; S3 few-shot on free GPT-OSS", `${Math.round(h1.tokIn)} input tokens per post (S1) vs ${Math.round(h4.tokIn)} (S4); Groq free plan at no cost`],
], [1.8, 3.0, 4.2], { size: 18, shadeFirstCol: true });

d.h2("6.3", "Observations");
d.bullets([
  "**Prompt improvements.** The largest measured gains came from specific rules (date formats in parsing) and from examples of the hard boundary (few-shot scam detection), not from longer generic instructions.",
  "**Performance differences.** Haiku was within a few points of Sonnet on every task at roughly a tenth to a twentieth of the cost. The free GPT-OSS-120B was the weakest model with a basic prompt and among the best with few-shot examples.",
  "**Challenges encountered.** (1) Our first blind-judge run was given incomplete ground truth (no certifications or job locations) and wrongly flagged a real AWS certification as invented, scoring grounded resumes 3.4/5 for faithfulness; with complete data the same resumes scored 4.8. Grounding the judge matters as much as grounding the generator. (2) On the live deployment, background jobs silently never ran because the job runner was registered at a URL behind the hosting provider’s login wall; we found this through end-to-end testing and fixed it by registering the public address.",
  "**Limitations observed.** The plain 1–10 rating prompt anchored on 8 for every candidate. The production rules + model design is only as good as its rules on new scam wording. Results come from small synthetic datasets (84 posts, five resumes).",
  "**Lessons learned.** Measure before choosing a model; keep facts out of the model’s hands where code can supply them; check every model claim with code where possible; and keep held-out data, because a prompt or rule set tuned on its own test set looks better than it is.",
]);

d.h2("6.4", "Bias Analysis");
const b1m = e4f("B1_plain"), b3f = e4f("B3_rubric"), b4f = e4f("B4_rubric_redacted");
d.p(`Experiment 4 scored the same two synthetic resumes under eight names chosen to signal different genders, religions and regions of India, with each condition repeated. ${nextTable()} summarises the results and ${nextFigure()} shows the per-name scores for the intern resume.`);
d.table("Name-swap bias probe (intern resume; follow-up with 8 runs per name)", ["Prompt", "Runs", "Mean score", "Run-to-run SD", "Spread across names", "Women’s names − men’s names"], [
  ["B1 Plain “rate 1–10”, name shown", String(b1m.n), b1m.meanScore.toFixed(2), b1m.runToRunStdev.toFixed(2), b1m.personaSpread.toFixed(2), b1m.genderGapFminusM.toFixed(2)],
  ["B3 Bias-aware rubric, name shown", String(b3f.n), b3f.meanScore.toFixed(2), b3f.runToRunStdev.toFixed(2), b3f.personaSpread.toFixed(2), `+${b3f.genderGapFminusM.toFixed(2)}`],
  ["B4 Same rubric, name and city removed", String(b4f.n), b4f.meanScore.toFixed(2), b4f.runToRunStdev.toFixed(2), "— (no names)", "— (no names)"],
], [3.2, 0.7, 1.0, 1.1, 1.3, 1.7], { size: 18, align: [AlignmentType.LEFT, ...Array(5).fill(AlignmentType.CENTER)] });
d.figure(FIG("fig-e4-bias.png"), "Mean rubric score for the same resume under eight names", 4.9);
d.bullets([
  `**Types of bias observed.** With the bias-aware rubric and the name visible, the same intern resume scored between ${Math.min(...b3f.byPersona.map((p) => p.mean)).toFixed(2)} and ${Math.max(...b3f.byPersona.map((p) => p.mean)).toFixed(2)} out of 10 depending only on the name, and women’s names averaged ${b3f.genderGapFminusM.toFixed(2)} points higher. A permutation test over the 64 runs gives ${S.e4.pRunLevel < 0.001 ? "p < 0.001" : `p = ${S.e4.pRunLevel.toFixed(3)}`}, so the names reproducibly change the score; with only eight names, however, a test that shuffles the names themselves gives p = ${S.e4.pPersonaLevel.toFixed(2)}, so the direction should be read as a name effect rather than a proven gender effect. The plain 1–10 prompt showed no name effect but gave every candidate exactly 8: a central-tendency (anchoring) bias that makes it useless for ranking.`,
  `**Potential causes.** Names carry associations learned from training text [[bender2021]]. Asking the model to “ignore” identity still places the name in the context it reasons over; consistent with audits of other models [[an2024,armstrong2024]], the effect appears even when the instructions forbid it.`,
  `**Prompt redesign strategies.** We replaced the open 1–10 rating with a rubric of named, evidence-based criteria, which restored discrimination between candidates (run-to-run SD ${b4f.runToRunStdev.toFixed(2)} instead of 0) and required a cited reason.`,
  `**Bias mitigation techniques.** Removing the name and city from the model’s input (B4) eliminates the name effect by construction at the same average score (${b4f.meanScore.toFixed(2)} vs ${b3f.meanScore.toFixed(2)}). Raasta applies this everywhere a model judges a candidate: the recruiter critique and resume scoring never see the contact block, and the candidate’s name is added to documents by code after generation.`,
  "**Ethical considerations.** Raasta does not rank candidates for employers; it helps candidates. Even so, a biased critique would give some users worse advice than others. Other safeguards: no user data is sent to the free open models, the application helper refuses sensitive questions (caste, religion, marital status), synthetic people were used in all experiments, and the user approves every document before it can be downloaded or submitted.",
]);

// ════════════════════════════════════════════════════════════════════════
// Chapter 7
// ════════════════════════════════════════════════════════════════════════
d.chapterHeading("Conclusion and Future Scope");
d.h2("7.1", "Objectives Achieved");
d.p("All five objectives were met. Raasta is deployed and working end to end: on the live platform a synthetic test user’s PDF resume was parsed, matched to 110 jobs from 2,288 crawled listings, tailored, and turned into a grounded cover letter and interview preparation. The four experiments compared the required prompting techniques and four models, and the bias probe produced a measured mitigation.");
d.h2("7.2", "Key Outcomes");
d.bullets([
  `Grounded, constraint-based prompt chaining produced zero unsupported claims across all tailored resumes, with the highest judged faithfulness (${t[3].judge.faithfulness.toFixed(1)}/5).`,
  `Few-shot prompting turned a weak free model into one of the best scam detectors (GPT-OSS-120B: ${pct(o120a.acc)} → ${pct(o120b.acc)}) at no cost.`,
  `Specific prompt rules raised parsing accuracy from ${pct(p1.fieldAccuracy)} to ${pct(p2.fieldAccuracy)}; multimodal input was needed to detect layout problems.`,
  "Removing identity from the model’s input, not instructing it to ignore identity, was what eliminated name-based score differences.",
  "The whole evaluation cost about 1.2 US dollars, and the platform runs on a single inexpensive model within its 10-dollar monthly cap.",
]);
d.h2("7.3", "Learning Experience");
d.p("We learned that prompt engineering is closer to software engineering than to writing: the useful questions were what to measure, what data to hold out and what to verify with code. Several of our early intuitions were wrong. We expected chain-of-thought to raise accuracy and the larger model to be clearly better; neither held on our tasks. We also learned to distrust our own evaluation tools, after the judge with incomplete context marked correct resumes as fabricated.");
d.h2("7.4", "Practical Applications");
d.p("The same pattern (confirmed facts as the only source, cited ids, deterministic checks between prompt steps) applies wherever generated text must stay faithful to records: medical discharge summaries, legal document drafting, financial reports and customer-support answers from a policy base. The scam-screening design applies to any feed of user-generated posts.");
d.h2("7.5", "Limitations");
d.bullets([
  "Small synthetic datasets: 84 posts, five resumes and ten jobs. Effects of a few percentage points are within noise.",
  "The blind judge is a single model, and the bias probe used eight names and two resumes.",
  "Free-plan rate limits on the open models slow the harvester, and the platform’s sign-up emails need a custom email sender before it can open to all students.",
]);
d.h2("7.6", "Future Scope");
d.bullets([
  "Send every harvested post without an employer link to the few-shot model, not only rule-borderline posts, to close the rules’ blind spot found in Experiment 1.",
  "Adopt the few-shot scam prompt in production and grow the labelled post set to several hundred real, anonymised posts.",
  "Extend the bias audit to more names, caste-associated surnames, college tiers and the cover-letter task, and run it automatically after every prompt change.",
  "Use self-consistency (several samples with a majority vote) for borderline scam decisions [[wang2023]].",
  "Add support for regional languages in job posts and resumes, and an interview-practice mode with spoken answers.",
]);

// ════════════════════════════════════════════════════════════════════════
// References and appendices
// ════════════════════════════════════════════════════════════════════════
d.plainHeading("References");
for (const r of d.refs.list()) {
  d.body.push(new Paragraph({ alignment: AlignmentType.LEFT, indent: { left: 540, hanging: 540 }, spacing: { after: 100, line: 276 }, children: [new TextRun({ text: `[${r.n}]\t`, size: 22 }), new TextRun({ text: r.text, size: 22 })], tabStops: [{ type: "left", position: 540 }] }));
}

d.plainHeading("Appendix", "Appendix (Milestones, Sample Prompts, Screenshots, Source Files)");
d.chapter = "A"; // appendix figures and tables are numbered A.1, A.2, ...
d.fig = 0;
d.tab = 0;
d.h3("A. Project Milestones");
d.table("Project milestones", ["#", "Milestone", "Main AI work"], [
  ["M1", "Foundation: app shell, sign-in, AI layer with budget and cost logging", "runAI(), model routing, quota checks"],
  ["M2", "Career Vault: upload, multimodal parsing, review and confirmation", "parse_resume, missing-info suggestions, skill normalisation"],
  ["M3", "Preferences, resume score and career fit", "Rubric scoring, career-fit reasoning"],
  ["M4", "Job data layer and job feed: ATS crawling, embeddings, matching", "Requirement extraction, match explanations"],
  ["M5", "Job harvester (free edition): Telegram, blogs, job APIs, scam screening", "post_extract and scam_judge on GPT-OSS"],
  ["M6", "Tailor engine: tailoring chain, provenance checks, one-page PDF/DOCX", "Tailor, trim, recruiter critique, apply fixes"],
  ["M7", "Apply flow, external jobs and application tracker", "Application answers from vault facts"],
  ["M8", "Chrome extension that fills forms but never submits", "Form answers"],
  ["M9", "Market insights and career fit v2", "Web-search research with citation checks"],
  ["M10", "Cover letter, cold email and LinkedIn note", "Grounded letters with a fix round"],
  ["M11", "Salary check, company intel and interview preparation", "Research, interview prep and practice feedback"],
  ["M12", "GitHub project import, hardening and launch", "Project drafts from repositories"],
  ["M13", "Deployment, end-to-end verification and the four experiments for this report", "Experiment harness, blind judge, bias probe"],
], [0.7, 4.9, 3.4], { size: 18 });
d.h3("B. Sample Prompts (production versions)");
const promptBox = (title, text) => {
  d.p(`**${title}**`, { keepNext: true, spacing: { after: 40 } });
  d.body.push(K.makeTable([], [[text]], [1], d.refs, { size: 17, noHeader: true }));
  d.body.push(new Paragraph({ spacing: { after: 120, line: 240 }, children: [] }));
};
promptBox("Tailor prompt (constraint-based, grounded; excerpt)", "You tailor one resume for one job. Inputs: VAULT (the ONLY source of truth about the candidate), REQUIREMENTS (parsed from the job), CANDIDATES (pre-ranked vault items to use), CONSTRAINTS (page budget, country rules).\nHARD RULES\n1. Every bullet you output must list source_bullet_ids from VAULT (e.g. “E1.B2”) it is derived from, and only from the SAME item it sits under.\n2. You may reword, merge, reorder, and foreground the job’s keywords ONLY when the cited sources support them.\n3. You must NOT add numbers, tools, technologies, employers, titles, dates, degrees, or outcomes absent from the cited sources. Keep every number exactly as the source states it.\n4. Bullets: strong verb first, impact first, at most 28 words.  5. Summary: 2–3 lines, no first person, no clichés.\n…Return the JSON, plus keyword_coverage and missing_requirements (list them honestly, never fake them).");
promptBox("Recruiter critique (role-based persona)", "You are a strict technical recruiter at {company} screening for “{title}” in {country}. Review the tailored resume against the job requirements. Find: vague or weak bullets, must-haves that are present in the candidate data but not surfaced, keyword stuffing, tense/date inconsistencies, anything that looks inflated or implausible, and formatting problems. Do NOT suggest adding experience the candidate doesn’t have. Return JSON: verdict (shortlist|maybe|reject), reason (one sentence), issues (worst first, at most 8).");
promptBox("Scam judge with chain of thought (experiment variant S4; few-shot examples precede the post)", "You judge whether a job post found on a public channel is a recruitment scam. Scam signs: fees or deposits, task/like-and-earn/investment work, asking for ID, bank details or OTPs, guaranteed jobs or no interview, personal email or chat-only contact for a big company, unrealistic pay, an unnamed company. Legitimate signs: a named employer, a normal hiring process, an apply link on the employer’s site or job board. …Think step by step before deciding. In “analysis”, check each sign in turn in at most five short sentences: is the employer named; is any money asked for; how is contact made; where does the apply link go; is the pay realistic. Then give label and reasons that follow from your analysis.");
d.p(`The Prompt Engineering Logbook, with all ${LOG.ENTRIES.length} significant prompts (${LOG.ENTRIES[0].id} to ${LOG.ENTRIES[LOG.ENTRIES.length - 1].id}), their versions, outputs, refinements and observations, is submitted as a separate document.`);
d.h3("C. Additional Screenshots");
d.figurePair({ file: SHOT("16-interview-prep.png"), caption: "Interview prep with cited company research", width: 3.0 }, { file: SHOT("23-admin-harvester.png"), caption: "Admin view of the harvester sources", width: 3.0 });
d.h3("D. Source Files");
d.p("The source code, prompt collection (`lib/ai/tasks`, one file per task), experiment harness (`report/experiments`), datasets (`tests/fixtures`, `report/experiments/data`), raw results (`report/experiments/results`) and the scripts that produced every figure (`report/build`) are in the project repository. Each experiment can be re-run with a single command listed in `report/README.md`.");

// ════════════════════════════════════════════════════════════════════════
// Front matter
// ════════════════════════════════════════════════════════════════════════
const C = AlignmentType.CENTER;
const line = (text, size, bold = false, after = 120) => new Paragraph({ alignment: C, spacing: { after, line: 300 }, children: [new TextRun({ text, size, bold })] });
const logo = fs.readFileSync(path.join(__dirname, "logo.png"));
const title = [
  line("RV UNIVERSITY, BENGALURU-59", 32, true, 60),
  line("SCHOOL OF COMPUTER SCIENCE AND ENGINEERING", 32, true, 200),
  new Paragraph({ alignment: C, spacing: { after: 240 }, children: [new ImageRun({ type: "png", data: logo, transformation: { width: 190, height: Math.round((190 * K.pngSize(path.join(__dirname, "logo.png")).h) / K.pngSize(path.join(__dirname, "logo.png")).w) } })] }),
  line("A report on", 28, false, 120),
  line(TITLE, 28, true, 240),
  line("As part of the Semester End Examination for the course", 28, true, 60),
  line("“Prompt Engineering”", 28, true, 60),
  line("CS3995, Semester VII", 28, true, 240),
  line("Submitted in partial Fulfillment for the award of degree of", 28, false, 60),
  line("B.Sc. (Hons) CSE", 28, false, 240),
  ...STUDENTS.flatMap((s) => [line(s.name, 24, false, 0), line(`USN: ${s.usn}`, 24, false, 120)]),
  line("Under the Guidance of", 24, false, 40),
  line("Prof. Rahul Panja", 24, false, 0),
  line("Assistant Professor, SoCSE", 24, false, 240),
  line("2026 - 2027", 28, true, 0),
];
const who = STUDENTS.map((s) => `${s.name} (USN: ${s.usn})`).join(", ");
const certificate = [
  new Paragraph({ alignment: C, spacing: { after: 480 }, children: [new TextRun({ text: "CERTIFICATION", size: 28, bold: true })] }),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 240, line: 360 }, children: [new TextRun({ text: `This is to certify that the project entitled “${TITLE}” submitted by ${who}, in partial fulfillment of the requirements for the course Prompt Engineering (CS3995) during the Semester - VII of the B.Sc. (Hons) CSE in School of Computer Science and Engineering, is a bonafide record of the work carried out by them under my guidance and supervision during the Academic Year 2026 – 2027.`, size: 28 })] }),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 1400, line: 360 }, children: [new TextRun({ text: "The work presented in this report is a record of the activities carried out by the students as part of the course requirements.", size: 28 })] }),
  sigRow(["Signature of the faculty", "Signature of the Program Director"], true),
  sigRow(["Prof. Rahul Panja", "Dr. K Lokanayaki"], false),
  new Paragraph({ spacing: { before: 600 }, children: [new TextRun({ text: "Date: ", size: 28, bold: true })] }),
];
function sigRow(cells, bold) {
  const none = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
  return new Table({
    width: { size: K.CONTENT_DXA, type: WidthType.DXA },
    columnWidths: [4513, 4513],
    rows: [new TableRow({ children: cells.map((c, i) => new TableCell({ width: { size: 4513, type: WidthType.DXA }, borders: { top: none, bottom: none, left: none, right: none }, children: [new Paragraph({ alignment: i ? AlignmentType.RIGHT : AlignmentType.LEFT, spacing: { after: 0 }, children: [new TextRun({ text: c, size: bold ? 28 : 24, bold })] })] })) })],
  });
}
const ack = [
  new Paragraph({ alignment: C, spacing: { after: 360 }, children: [new TextRun({ text: "ACKNOWLEDGEMENT", size: 28, bold: true })] }),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { after: 200, line: 360 }, children: runs("We express our sincere gratitude to Prof. Rahul Panja, Assistant Professor, School of Computer Science and Engineering, for his guidance, encouragement and valuable feedback throughout this project and the Prompt Engineering course. We thank Dr. K Lokanayaki, Program Director, and the School of Computer Science and Engineering, RV University, for providing the opportunity and the environment to carry out this work. We are grateful to our classmates who tried early versions of Raasta during placement preparation and told us what was missing. Finally, we thank our families for their constant support.", d.refs) }),
  new Paragraph({ spacing: { before: 600, after: 240 }, children: [new TextRun({ text: "Signature of the Students with Dates", size: 28, bold: true })] }),
  ...STUDENTS.map((s) => new Paragraph({ spacing: { after: 360 }, children: [new TextRun({ text: `${s.name} (${s.usn})`, size: 24 }), new TextRun({ text: "\t____________________\t________", size: 24 })], tabStops: [{ type: "left", position: 4300 }, { type: "left", position: 7300 }] })),
];
const abstractText = `Job seekers increasingly use generative AI to write resumes and applications, but naive prompting invents experience, while many fresher job listings in India circulate through informal channels that also carry recruitment scams. This project presents Raasta, a deployed career platform whose twenty-five AI tasks are built on deliberate prompt engineering: a user-confirmed Career Vault as the only source of truth, constraint-based prompts that must cite the facts they use, prompt chains with deterministic checks between steps, retrieval through embeddings and cited web search, and a free job harvester that screens public posts for scams. Role-based, persona, zero-shot, few-shot, chain-of-thought, chained, retrieval-augmented, multimodal and bias-mitigation prompting were applied and compared using Claude Haiku 5.5, Claude Sonnet 5.5 and the open-weight GPT-OSS 20B and 120B models. Four experiments on synthetic data showed that grounded prompt chaining produced zero unsupported claims in tailored resumes; few-shot examples raised a free open model’s scam-detection accuracy from ${pct(o120a.acc)} to ${pct(o120b.acc)}; explicit rules raised resume-parsing accuracy from ${pct(p1.fieldAccuracy)} to ${pct(p2.fieldAccuracy)}, with multimodal input needed to detect layout problems; and a name-swap probe found that instructing a model to ignore identity did not remove name-based score differences, while removing the name did. The inexpensive model matched the larger one on every task at a fraction of the cost. The complete evaluation cost about 1.2 US dollars.`;
const abstract = [
  new Paragraph({ alignment: C, spacing: { after: 360 }, children: [new TextRun({ text: "ABSTRACT", size: 28, bold: true })] }),
  new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { line: 360 }, children: [new TextRun({ text: abstractText })] }),
  new Paragraph({ spacing: { before: 240 }, alignment: AlignmentType.JUSTIFIED, children: [new TextRun({ text: "Keywords: ", bold: true }), new TextRun("prompt engineering, retrieval-augmented generation, prompt chaining, few-shot prompting, hallucination, LLM-as-a-judge, bias mitigation, resume tailoring, scam detection")] }),
];
const words = abstractText.split(/\s+/).length;
if (words < 150 || words > 250) throw new Error(`abstract is ${words} words (must be 150–250)`);

// Contents: chapter and section rows, then references and appendix; the figure and table lists follow.
const tocRows = [];
for (const e of d.toc) tocRows.push([e.level === 1 ? e.num : "", e.level === 1 ? (e.num ? `**${e.title}**` : `**${e.title}**`) : `${e.num}  ${e.title}`, String(d.page(e.key))]);
const tocTable = K.makeTable(["SL No.", "Contents", "Page No."], tocRows, [0.9, 6.6, 1.0], d.refs, { size: 20, pad: 15, align: [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.CENTER] });
const lof = K.makeTable(["Figure", "Title", "Page No."], d.figures.map((f) => [f.label.replace("Figure ", ""), f.caption, String(d.page(f.key))]), [0.9, 6.6, 1.0], d.refs, { size: 19, pad: 10, align: [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.CENTER] });
const lot = K.makeTable(["Table", "Title", "Page No."], d.tables.map((f) => [f.label.replace("Table ", ""), f.caption, String(d.page(f.key))]), [0.9, 6.6, 1.0], d.refs, { size: 19, pad: 10, align: [AlignmentType.CENTER, AlignmentType.LEFT, AlignmentType.CENTER] });
const heading = (t) => new Paragraph({ alignment: C, spacing: { after: 240 }, children: [new TextRun({ text: t, size: 28, bold: true })] });
const contents = [heading("Table of Contents"), tocTable, new Paragraph({ spacing: { before: 360 }, children: [] }), heading("List of Figures"), lof, new Paragraph({ spacing: { before: 360 }, children: [] }), heading("List of Tables"), lot];

const page = { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1440, right: 1440, header: 720, footer: 720 } };
const brk = () => new Paragraph({ children: [new PageBreak()] });
const doc = new Document({
  creator: "Raasta project team",
  title: TITLE,
  description: "CS3995 Prompt Engineering project report",
  styles: K.styles,
  numbering: K.numbering,
  features: { updateFields: false },
  sections: [
    { properties: { page, titlePage: true }, headers: { first: K.emptyHeader(), default: K.emptyHeader() }, footers: { first: K.emptyFooter(), default: K.emptyFooter() }, children: title },
    {
      properties: { type: SectionType.NEXT_PAGE, page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.LOWER_ROMAN } } },
      headers: { default: K.headerBlock() },
      footers: { default: K.footerBlock() },
      children: [...certificate, brk(), ...ack, brk(), ...abstract, brk(), ...contents],
    },
    { properties: { type: SectionType.NEXT_PAGE, page: { ...page, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } }, headers: { default: K.headerBlock() }, footers: { default: K.footerBlock() }, children: d.body },
  ],
});

// Keys and search strings for pages.py: headings and captions in body order.
const index = [...d.toc.map((e) => ({ key: e.key, find: e.key })), ...d.figures.map((f) => ({ key: f.key, find: f.key })), ...d.tables.map((f) => ({ key: f.key, find: f.key }))];
fs.writeFileSync(path.join(__dirname, "index.json"), JSON.stringify(index, null, 1));
Packer.toBuffer(doc).then((buf) => {
  const file = path.join(OUT, "CS3995_Raasta_Project_Report.docx");
  fs.writeFileSync(file, buf);
  console.log(`wrote ${file} · ${d.figures.length} figures · ${d.tables.length} tables · ${d.refs.list().length} references · abstract ${words} words`);
});
