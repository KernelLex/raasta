/**
 * 8-slide product presentation of Raasta for the CS3995 jury (pptxgenjs).
 * A simple description of what the platform offers, in the app's own look: warm paper background, ink text,
 * forest-green accent, hairline-bordered square cards, thin line icons (lib/ui/tokens.css). Each content slide
 * names the prompt engineering behind the feature in one quiet line. No screenshots.
 *   NODE_PATH=<folder with pptxgenjs, react-icons, sharp> PPTX_SKILL_DIR=<pptx skill folder> node report/build/deck.js
 */
const path = require("path");
const pptxgen = require("pptxgenjs");
const React = require("react");
const ReactDOMServer = require("react-dom/server");
const sharp = require("sharp");
const Lu = require("react-icons/lu");

const { applyTheme } = require(path.join(process.env.PPTX_SKILL_DIR, "scripts/apply_theme.js"));
const OUT = path.resolve(__dirname, "../output/CS3995_Raasta_Presentation.pptx");

// App tokens (lib/ui/tokens.css). Fraunces/Figtree become Cambria/Calibri, which ship with PowerPoint.
const T = {
  paper: "FAF7F2", card: "FFFDF9", muted: "F3EEE6", border: "E7E0D5", ink: "2B2622", inkMuted: "6E655C", primary: "4A6B52",
  night: "1C1917", nightCard: "24201D", nightBorder: "38312C", nightInk: "EDE7DF", nightMuted: "A89F94", nightPrimary: "8FB596", ochre: "8A5F0E",
};
const THEME = {
  name: "Raasta",
  headFontFace: "Cambria",
  bodyFontFace: "Calibri",
  colors: {
    dk1: T.ink, lt1: T.paper, dk2: T.night, lt2: T.muted,
    accent1: T.primary, accent2: T.ochre, accent3: T.nightPrimary, accent4: "B04A2F", accent5: T.inkMuted, accent6: T.border,
    hlink: T.primary, folHlink: T.nightPrimary,
  },
};

const pickIcon = (...names) => {
  const n = names.find((x) => Lu[x]);
  if (!n) throw new Error(`no icon among ${names.join(", ")}`);
  return Lu[n];
};
async function icon(names, color) {
  const svg = ReactDOMServer.renderToStaticMarkup(React.createElement(pickIcon(...names), { size: 256, color: `#${color}`, strokeWidth: 1.5 }));
  const buf = await sharp(Buffer.from(svg)).resize(256, 256).png().toBuffer();
  return `image/png;base64,${buf.toString("base64")}`;
}

async function main() {
  const pres = new pptxgen();
  pres.layout = "LAYOUT_16x9"; // 10 × 5.625 in
  pres.theme = { headFontFace: THEME.headFontFace, bodyFontFace: THEME.bodyFontFace };
  pres.title = "Raasta: your AI career assistant";
  pres.author = "K N Thushaar Rangan, Amogh P A, Amogh P";

  // ── Layouts ────────────────────────────────────────────────────────────
  pres.defineSlideMaster({
    title: "NIGHT",
    background: { color: T.night },
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.8, y: 1.45, w: 5.6, h: 1.0, fontSize: 54, color: T.nightInk, align: "left", valign: "bottom", margin: 0 }, text: "" } },
      { placeholder: { options: { name: "body", type: "body", x: 0.8, y: 2.6, w: 5.6, h: 0.6, fontSize: 18, color: T.nightMuted, align: "left", valign: "top", margin: 0 }, text: "" } },
    ],
  });
  pres.defineSlideMaster({
    title: "PAPER",
    background: { color: T.paper },
    margin: [0.5, 0.6, 0.5, 0.6],
    objects: [
      { placeholder: { options: { name: "title", type: "title", x: 0.6, y: 0.42, w: 8.8, h: 0.62, fontSize: 32, color: T.ink, align: "left", valign: "bottom", margin: 0 }, text: "" } },
      { placeholder: { options: { name: "body", type: "body", x: 0.6, y: 1.08, w: 8.8, h: 0.4, fontSize: 15, color: T.inkMuted, align: "left", valign: "top", margin: 0 }, text: "" } },
    ],
    slideNumber: { x: 9.0, y: 5.2, w: 0.4, h: 0.22, fontSize: 10, color: T.inkMuted, align: "right" },
  });

  const G = T.primary;
  const I = {
    route: await icon(["LuRoute", "LuMap"], T.nightPrimary),
    upload: await icon(["LuUpload"], G), search: await icon(["LuSearch"], G), wand: await icon(["LuWandSparkles", "LuWand2", "LuSparkles"], G),
    send: await icon(["LuSend"], G), chat: await icon(["LuMessagesSquare", "LuMessageSquare"], G), board: await icon(["LuSquareKanban", "LuKanbanSquare", "LuClipboardList"], G),
    vault: await icon(["LuArchive"], G), read: await icon(["LuScanText", "LuFileSearch"], G), gauge: await icon(["LuGauge"], G), git: await icon(["LuGithub", "LuGitBranch"], G),
    target: await icon(["LuTarget"], G), globe: await icon(["LuGlobe"], G), shield: await icon(["LuShieldCheck"], G),
    pen: await icon(["LuPenLine", "LuPencil"], G), list: await icon(["LuListChecks"], G), mail: await icon(["LuMail"], G),
    puzzle: await icon(["LuPuzzle"], G), cap: await icon(["LuGraduationCap"], G), file: await icon(["LuFileCheck", "LuFileCheck2", "LuFileText"], G),
    check: await icon(["LuBadgeCheck", "LuCircleCheck"], G), pages: await icon(["LuFileDown", "LuDownload"], G), userCheck: await icon(["LuUserCheck"], G),
    nCheck: await icon(["LuBadgeCheck", "LuCircleCheck"], T.nightPrimary), nScale: await icon(["LuScale"], T.nightPrimary), nShield: await icon(["LuShieldCheck"], T.nightPrimary),
  };

  const text = (s, t, o) => s.addText(t, { margin: 0, isTextBox: true, color: T.ink, valign: "top", fontSize: 14, ...o });
  const card = (s, x, y, w, h, name) => s.addShape(pres.shapes.RECTANGLE, { x, y, w, h, fill: { color: T.card }, line: { color: T.border, width: 0.75 }, objectName: name });
  const hairline = (s, x, y, w, name) => s.addShape(pres.shapes.LINE, { x, y, w, h: 0, line: { color: T.border, width: 0.75 }, objectName: name });
  const img = (s, data, x, y, d, name) => s.addImage({ data, x, y, w: d, h: d, objectName: name });
  // One quiet line naming the prompt engineering behind the slide's feature.
  const promptLine = (s, items) =>
    s.addText([
      { text: "PROMPT ENGINEERING", options: { bold: true, color: T.primary, fontSize: 10, charSpacing: 1.5 } },
      { text: `      ${items.join("   ·   ")}`, options: { color: T.inkMuted, fontSize: 12 } },
    ], { x: 0.6, y: 4.88, w: 8.8, h: 0.3, valign: "middle", margin: 0, isTextBox: true, objectName: "Prompt engineering line" });

  // ── 1. Title ───────────────────────────────────────────────────────────
  pres.addSection({ title: "Introduction" });
  let s = pres.addSlide({ masterName: "NIGHT", sectionTitle: "Introduction" });
  s.addText("Raasta", { placeholder: "title" });
  s.addText("Your AI career assistant, from resume to interview", { placeholder: "body" });
  s.addText([
    { text: "K N Thushaar Rangan  ·  Amogh P A  ·  Amogh P", options: { breakLine: true, color: T.nightInk } },
    { text: "Guide: Prof. Rahul Panja  ·  CS3995 Prompt Engineering  ·  RV University", options: { color: T.nightMuted } },
  ], { x: 0.8, y: 4.3, w: 7.5, h: 0.6, fontSize: 13, margin: 0, isTextBox: true, objectName: "Team and course" });
  img(s, I.route, 7.35, 1.55, 1.5, "Path icon");
  s.addText("“Raasta” means path", { x: 6.85, y: 3.2, w: 2.5, h: 0.3, fontSize: 13, italic: true, color: T.nightMuted, align: "center", margin: 0, isTextBox: true, objectName: "Name meaning" });
  s.addNotes("Raasta means 'path'. It is a web platform that helps students and freshers through the whole job search: it reads your resume, finds jobs that fit you, writes a tailored resume and cover letter for each one, prepares you for the interview, and keeps track of your applications.");

  // ── 2. What Raasta does ────────────────────────────────────────────────
  pres.addSection({ title: "The platform" });
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("What Raasta does for you", { placeholder: "title" });
  s.addText("The whole job search in one place, built for students and freshers in India.", { placeholder: "body" });
  const journey = [
    { icon: I.upload, head: "Upload", body: "Your resume, once" },
    { icon: I.search, head: "Find jobs", body: "Matched to your skills" },
    { icon: I.wand, head: "Tailor", body: "A resume for each job" },
    { icon: I.send, head: "Apply", body: "Letter and answers ready" },
    { icon: I.chat, head: "Prepare", body: "For the interview" },
    { icon: I.board, head: "Track", body: "Every application" },
  ];
  card(s, 0.6, 1.8, 8.8, 2.55, "Journey card");
  journey.forEach((j, i) => {
    const x = 0.6 + i * (8.8 / 6);
    const w = 8.8 / 6;
    if (i) s.addShape(pres.shapes.LINE, { x, y: 2.1, w: 0, h: 1.95, line: { color: T.border, width: 0.75 }, objectName: `Journey divider ${i}` });
    text(s, String(i + 1).padStart(2, "0"), { x: x + 0.25, y: 2.08, w: 0.6, h: 0.3, fontSize: 11, color: T.inkMuted, objectName: `Journey ${i + 1} number` });
    img(s, j.icon, x + 0.25, 2.5, 0.45, `Journey ${i + 1} icon`);
    text(s, j.head, { x: x + 0.25, y: 3.15, w: w - 0.4, h: 0.35, fontSize: 16, bold: true, objectName: `Journey ${i + 1} heading` });
    text(s, j.body, { x: x + 0.25, y: 3.5, w: w - 0.4, h: 0.6, fontSize: 13, color: T.inkMuted, objectName: `Journey ${i + 1} text` });
  });
  promptLine(s, ["25 AI tasks", "One prompt and output format each", "Every answer checked"]);
  s.addNotes("Here is the whole journey in six steps. You upload your resume once. Raasta finds jobs that match your skills. For any job, it tailors your resume in one click. It gets your application ready. It prepares you for the interview. And it tracks every application. Behind this are 25 AI tasks, each with its own engineered prompt, a fixed output format, and checks on every answer.");

  // ── 3. Career Vault ────────────────────────────────────────────────────
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("Your career, in one place", { placeholder: "title" });
  s.addText("The Career Vault holds your real experience. Everything Raasta writes comes only from here.", { placeholder: "body" });
  const rows3 = [
    { icon: I.read, head: "Reads your resume", body: "Upload a PDF or Word file. AI fills in your vault, and you check every detail before it is saved." },
    { icon: I.gauge, head: "Resume score", body: "A score out of 100, with simple fixes like adding numbers to your achievements." },
    { icon: I.git, head: "Import from GitHub", body: "Turn your GitHub repositories into resume-ready project entries." },
  ];
  rows3.forEach((r, i) => {
    const x = 0.6 + i * 3.0;
    card(s, x, 1.8, 2.8, 2.55, `Vault card ${i + 1}`);
    img(s, r.icon, x + 0.3, 2.1, 0.45, `Vault ${i + 1} icon`);
    text(s, r.head, { x: x + 0.3, y: 2.75, w: 2.25, h: 0.35, fontSize: 16, bold: true, objectName: `Vault ${i + 1} heading` });
    text(s, r.body, { x: x + 0.3, y: 3.12, w: 2.25, h: 1.15, fontSize: 13, color: T.inkMuted, objectName: `Vault ${i + 1} text` });
  });
  promptLine(s, ["Multimodal: reads the PDF itself", "Strict JSON output", "“Copy exactly, never guess” rules"]);
  s.addNotes("It starts with your Career Vault: your education, experience, projects and skills. Upload a PDF or Word resume; the AI reads it and you check everything before it is saved. You get a resume score with simple fixes, and you can import projects from GitHub. The prompt engineering: the AI reads the PDF itself so it can see the layout, which is multimodal prompting; its answer must follow a strict JSON format; and the prompt's rules say to copy facts exactly and never guess.");

  // ── 4. Jobs ────────────────────────────────────────────────────────────
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("Jobs that fit you", { placeholder: "title" });
  s.addText("New jobs every day, from the places freshers actually look.", { placeholder: "body" });
  [
    { icon: I.target, head: "Matched to you", body: "Each job gets a match score from your skills, the role you want and where you want to work." },
    { icon: I.globe, head: "From everywhere", body: "Company job boards, Telegram job channels, job blogs and remote job sites." },
    { icon: I.shield, head: "Safe to apply", body: "Jobs on the company’s own site are marked verified. Likely scams are flagged, with the reason." },
  ].forEach((c, i) => {
    const x = 0.6 + i * 3.0;
    card(s, x, 1.8, 2.8, 2.55, `Jobs card ${i + 1}`);
    img(s, c.icon, x + 0.3, 2.1, 0.45, `Jobs ${i + 1} icon`);
    text(s, c.head, { x: x + 0.3, y: 2.75, w: 2.25, h: 0.35, fontSize: 16, bold: true, objectName: `Jobs ${i + 1} heading` });
    text(s, c.body, { x: x + 0.3, y: 3.12, w: 2.25, h: 1.15, fontSize: 13, color: T.inkMuted, objectName: `Jobs ${i + 1} text` });
  });
  promptLine(s, ["Matching by meaning (embeddings)", "Few-shot scam detection", "Free open models"]);
  s.addNotes("Next, jobs. Every job gets a match score based on your skills, the role you want and your cities. Raasta collects jobs from company job boards and from Telegram channels and job blogs. Jobs on the company's own site are marked verified, and likely scams are flagged with the reason. The prompt engineering: matching uses embeddings, which compare meaning rather than keywords, and the scam check is a few-shot prompt: five worked examples cut false alarms from 31% to 7% on a free open model.");

  // ── 5. Tailored resume ─────────────────────────────────────────────────
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("A tailored resume in one click", { placeholder: "title" });
  s.addText("Rewritten for each job in under a minute, using only what is in your vault.", { placeholder: "body" });
  // Left: the flow, as three stacked rows joined by thin lines.
  card(s, 0.6, 1.8, 3.4, 2.55, "Flow card");
  [
    { icon: I.vault, label: "Your vault" },
    { icon: I.search, label: "The job’s requirements" },
    { icon: I.file, label: "Your tailored resume" },
  ].forEach((f, i) => {
    const y = 2.05 + i * 0.75;
    img(s, f.icon, 0.9, y, 0.42, `Flow ${i + 1} icon`);
    text(s, f.label, { x: 1.5, y: y + 0.06, w: 2.3, h: 0.32, fontSize: 15, bold: i === 2, color: i === 2 ? T.primary : T.ink, objectName: `Flow ${i + 1} label` });
    if (i < 2) s.addShape(pres.shapes.LINE, { x: 1.11, y: y + 0.48, w: 0, h: 0.22, line: { color: T.border, width: 1 }, objectName: `Flow ${i + 1} connector` });
  });
  // Right: what you get, as rows divided by hairlines.
  [
    { icon: I.check, head: "Only your real experience", body: "Every point shows where it came from. Nothing is invented." },
    { icon: I.userCheck, head: "Reviewed like a recruiter", body: "Weak points are fixed before you see it." },
    { icon: I.pages, head: "One page, ready to send", body: "ATS-friendly PDF and Word, in the template you choose." },
  ].forEach((r, i) => {
    const y = 1.85 + i * 0.85;
    if (i) hairline(s, 4.3, y - 0.08, 5.1, `Tailor divider ${i}`);
    img(s, r.icon, 4.3, y + 0.05, 0.38, `Tailor ${i + 1} icon`);
    text(s, r.head, { x: 4.9, y, w: 4.5, h: 0.32, fontSize: 16, bold: true, objectName: `Tailor ${i + 1} heading` });
    text(s, r.body, { x: 4.9, y: y + 0.32, w: 4.5, h: 0.4, fontSize: 13, color: T.inkMuted, objectName: `Tailor ${i + 1} text` });
  });
  promptLine(s, ["Grounded in your vault (RAG)", "Every point cites its source", "Recruiter-persona prompt chain"]);
  s.addNotes("For any job, one click gives you a tailored resume. Raasta takes your vault and the job's requirements and rewrites your points to fit, in under a minute. It only uses your real experience, and every point shows its source. It is reviewed like a recruiter would, and you download a one-page PDF or Word file. The prompt engineering: the prompt is grounded in your vault, which is retrieval-augmented generation; it has strict rules and must cite the source of every point; and it runs as a chain of prompts: tailor, check, critique as a strict recruiter persona, then fix. In our tests this produced zero made-up claims.");

  // ── 6. Apply ───────────────────────────────────────────────────────────
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("Everything you need to apply", { placeholder: "title" });
  s.addText("One application kit per job. You always submit the form yourself.", { placeholder: "body" });
  [
    { icon: I.pen, head: "Cover letter", body: "Written from your experience, in a warm, formal or direct tone." },
    { icon: I.list, head: "Application answers", body: "Ready answers to common questions, like “Why this company?”" },
    { icon: I.mail, head: "Recruiter messages", body: "A short cold email and a LinkedIn note for the hiring team." },
    { icon: I.puzzle, head: "Chrome extension", body: "Fills Greenhouse, Lever and Ashby forms for you. You click Submit." },
  ].forEach((c, i) => {
    const x = 0.6 + (i % 2) * 4.5;
    const y = 1.8 + Math.floor(i / 2) * 1.32;
    card(s, x, y, 4.3, 1.18, `Apply card ${i + 1}`);
    img(s, c.icon, x + 0.3, y + 0.33, 0.45, `Apply ${i + 1} icon`);
    text(s, c.head, { x: x + 1.0, y: y + 0.2, w: 3.1, h: 0.33, fontSize: 16, bold: true, objectName: `Apply ${i + 1} heading` });
    text(s, c.body, { x: x + 1.0, y: y + 0.54, w: 3.1, h: 0.55, fontSize: 13, color: T.inkMuted, objectName: `Apply ${i + 1} text` });
  });
  promptLine(s, ["Persona and tone prompting", "Facts only from your vault", "Refuses sensitive questions"]);
  s.addNotes("When you are ready to apply, Raasta puts everything in one application kit: a cover letter in the tone you choose, ready answers to common application questions, and a short cold email and LinkedIn note for the recruiter. The Chrome extension fills Greenhouse, Lever and Ashby forms, but you always click Submit. The prompt engineering: tone is set with persona prompting, every fact must come from your vault, and questions about caste, religion or similar are refused and left to you.");

  // ── 7. Prepare and track ───────────────────────────────────────────────
  s = pres.addSlide({ masterName: "PAPER", sectionTitle: "The platform" });
  s.addText("Prepare and stay on track", { placeholder: "title" });
  s.addText("Raasta keeps helping after you apply.", { placeholder: "body" });
  [
    { icon: I.chat, head: "Interview prep", points: ["Research on the company", "Likely interview questions", "Feedback on your answers"] },
    { icon: I.cap, head: "Insights", points: ["Skills employers ask for", "A free learning plan", "What the role really pays"] },
    { icon: I.board, head: "Application tracker", points: ["One board, Saved to Offer", "Keeps the resume you sent", "Follow-up reminders"] },
  ].forEach((c, i) => {
    const x = 0.6 + i * 3.0;
    card(s, x, 1.8, 2.8, 2.55, `Track card ${i + 1}`);
    img(s, c.icon, x + 0.3, 2.1, 0.45, `Track ${i + 1} icon`);
    text(s, c.head, { x: x + 0.3, y: 2.75, w: 2.25, h: 0.35, fontSize: 16, bold: true, objectName: `Track ${i + 1} heading` });
    s.addText(c.points.map((p, k) => ({ text: p, options: { bullet: { indent: 12 }, breakLine: k < c.points.length - 1 } })), { x: x + 0.3, y: 3.15, w: 2.3, h: 1.1, fontSize: 13, color: T.inkMuted, valign: "top", margin: 0, paraSpaceAfter: 3, isTextBox: true, objectName: `Track ${i + 1} points` });
  });
  promptLine(s, ["Web search with cited sources", "Role-based interview coach", "Fixed-rubric feedback"]);
  s.addNotes("Raasta keeps helping after you apply. Interview prep researches the company from public sources, lists likely questions for the role, and gives feedback on your practice answers. Insights show which skills employers ask for, a free learning plan, and what the role really pays. The tracker keeps every application on one board, linked to the exact resume you sent. The prompt engineering: research uses web search and every point must link to a real source, and practice feedback comes from a role-based interview-coach prompt that scores answers on a fixed rubric.");

  // ── 8. Why Raasta ──────────────────────────────────────────────────────
  pres.addSection({ title: "Conclusion" });
  s = pres.addSlide({ masterName: "NIGHT", sectionTitle: "Conclusion" });
  s.addText("Why Raasta", { placeholder: "title" });
  s.addText("Thank you", { placeholder: "body" });
  [
    { icon: I.nCheck, head: "Honest", body: "Never invents experience", how: "Grounded prompts, checked by code" },
    { icon: I.nScale, head: "Fair", body: "Judges your skills, not your name", how: "Your name is hidden from the AI" },
    { icon: I.nShield, head: "Safe", body: "Flags scams; you always submit", how: "Few-shot scam detection" },
  ].forEach((p, i) => {
    const y = 1.0 + i * 1.05;
    if (i) s.addShape(pres.shapes.LINE, { x: 6.4, y: y - 0.15, w: 3.1, h: 0, line: { color: T.nightBorder, width: 0.75 }, objectName: `Why divider ${i}` });
    img(s, p.icon, 6.4, y + 0.04, 0.42, `Why ${i + 1} icon`);
    text(s, p.head, { x: 7.0, y, w: 2.6, h: 0.3, fontSize: 17, bold: true, color: T.nightInk, objectName: `Why ${i + 1} heading` });
    text(s, p.body, { x: 7.0, y: y + 0.32, w: 2.6, h: 0.28, fontSize: 13, color: T.nightMuted, objectName: `Why ${i + 1} text` });
    text(s, p.how, { x: 7.0, y: y + 0.6, w: 2.6, h: 0.26, fontSize: 11, color: T.nightPrimary, objectName: `Why ${i + 1} technique` });
  });
  s.addText("raasta-silk.vercel.app", { x: 0.8, y: 4.35, w: 5.0, h: 0.35, fontSize: 16, color: T.nightPrimary, margin: 0, isTextBox: true, hyperlink: { url: "https://raasta-silk.vercel.app" }, objectName: "Live link" });
  s.addNotes("To sum up, three things make Raasta different. It is honest: it never invents experience, because every prompt is grounded in your vault and code checks every claim. It is fair: when the AI judges your resume, your name is hidden, which our tests showed is what actually removes name bias. And it is safe: a few-shot prompt flags likely scams, and you always submit applications yourself. Raasta is live at raasta-silk.vercel.app. Thank you.");

  await pres.writeFile({ fileName: OUT });
  await applyTheme(OUT, THEME);
  console.log(`wrote ${OUT}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
