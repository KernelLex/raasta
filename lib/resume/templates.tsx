import { Document, Font, Link, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { formatPartialDate } from "@/lib/vault/draft";
import { SECTION_HEADINGS, type ResumeDoc, type Section, type TemplateName } from "./schema";

/**
 * ATS-safe templates (BUILD.md §10.2): one column, standard headings, no tables/images/icons for content,
 * contact details in the body, standard embedded fonts, real selectable text. (§3A styling doesn't apply here.)
 */
// Never hyphenate: a split URL or skill ("li-nkedin.com", "Kuber-netes") breaks ATS parsing.
Font.registerHyphenationCallback((word) => [word]);

type Theme = { font: string; bold: string; size: number; nameSize: number; margin: number; gap: number; headingCase: "upper" | "title"; rule: boolean };
export const THEMES: Record<TemplateName, Theme> = {
  classic: { font: "Times-Roman", bold: "Times-Bold", size: 10.5, nameSize: 18, margin: 40, gap: 9, headingCase: "upper", rule: true },
  modern: { font: "Helvetica", bold: "Helvetica-Bold", size: 9.8, nameSize: 20, margin: 42, gap: 10, headingCase: "title", rule: false },
  compact: { font: "Helvetica", bold: "Helvetica-Bold", size: 9, nameSize: 15, margin: 30, gap: 6, headingCase: "upper", rule: true },
};

// Standard PDF fonts only cover Latin text (WinAnsi). Map the few common extras; drop the rest.
const WIN_ANSI_EXTRA = new Set("€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ");
export function pdfSafe(s: string): string {
  return s
    .replace(/₹\s?/g, "INR ")
    .replace(/→/g, "->")
    .replace(/[ ]/g, " ")
    .split("")
    .filter((c) => c.charCodeAt(0) <= 255 || WIN_ANSI_EXTRA.has(c))
    .join("");
}

const dates = (start?: string, end?: string) => {
  const s = start ? formatPartialDate(start) : "";
  const e = end === "Present" ? "Present" : end ? formatPartialDate(end) : "";
  return s && e ? `${s} – ${e}` : s || e;
};

export function ResumePdf({ doc, template }: { doc: ResumeDoc; template: TemplateName }) {
  const t = THEMES[template];
  const st = StyleSheet.create({
    page: { padding: t.margin, fontFamily: t.font, fontSize: t.size, lineHeight: 1.3, color: "#111111" },
    name: { fontFamily: t.bold, fontSize: t.nameSize, lineHeight: 1.2, marginBottom: 3 },
    headline: { fontSize: t.size + 0.5, lineHeight: 1.3, color: "#333333", marginBottom: 2 },
    link: { color: "#111111", textDecoration: "none" },
    contact: { fontSize: t.size - 0.5, color: "#333333" },
    heading: { fontFamily: t.bold, fontSize: t.size + 1, marginTop: t.gap, marginBottom: 3, paddingBottom: t.rule ? 1.5 : 0, borderBottomWidth: t.rule ? 0.6 : 0, borderBottomColor: "#444444" },
    row: { flexDirection: "row", justifyContent: "space-between" },
    itemTitle: { fontFamily: t.bold },
    meta: { color: "#333333" },
    bullet: { flexDirection: "row", marginTop: 1.2 },
    dot: { width: 9 },
    bulletText: { flex: 1 },
    item: { marginTop: t.gap / 2.2 },
  });
  const heading = (s: Section) => <Text style={st.heading}>{t.headingCase === "upper" ? SECTION_HEADINGS[s].toUpperCase() : SECTION_HEADINGS[s]}</Text>;
  const bullets = (items: { id: string; text: string }[]) =>
    items.map((b) => (
      <View key={b.id} style={st.bullet} wrap={false}>
        <Text style={st.dot}>•</Text>
        <Text style={st.bulletText}>{pdfSafe(b.text)}</Text>
      </View>
    ));

  const contact = [doc.basics.email, doc.basics.phone, doc.basics.location].filter(Boolean).map((x) => pdfSafe(x!));

  const sections: Record<Section, () => React.ReactNode> = {
    summary: () => (doc.summary ? <View key="summary">{heading("summary")}<Text>{pdfSafe(doc.summary)}</Text></View> : null),
    skills: () =>
      doc.skills.length ? (
        <View key="skills">
          {heading("skills")}
          {doc.skills.map((g) => (
            <Text key={g.group}>
              <Text style={st.itemTitle}>{pdfSafe(g.group)}: </Text>
              {pdfSafe(g.items.join(", "))}
            </Text>
          ))}
        </View>
      ) : null,
    experience: () =>
      doc.experience.length ? (
        <View key="experience">
          {heading("experience")}
          {doc.experience.map((e) => (
            <View key={e.id} style={st.item}>
              <View style={st.row}>
                <Text style={st.itemTitle}>{pdfSafe(`${e.title}, ${e.company}`)}</Text>
                <Text style={st.meta}>{dates(e.start, e.end)}</Text>
              </View>
              {e.location ? <Text style={st.meta}>{pdfSafe(e.location)}</Text> : null}
              {bullets(e.bullets)}
            </View>
          ))}
        </View>
      ) : null,
    projects: () =>
      doc.projects.length ? (
        <View key="projects">
          {heading("projects")}
          {doc.projects.map((p) => (
            <View key={p.id} style={st.item}>
              <View style={st.row}>
                <Text style={st.itemTitle}>{pdfSafe(p.name)}</Text>
                {p.link ? <Text style={st.meta}>{pdfSafe(p.link.replace(/^https?:\/\//, ""))}</Text> : null}
              </View>
              {p.tech.length ? <Text style={st.meta}>{pdfSafe(p.tech.join(", "))}</Text> : null}
              {bullets(p.bullets)}
            </View>
          ))}
        </View>
      ) : null,
    education: () =>
      doc.education.length ? (
        <View key="education">
          {heading("education")}
          {doc.education.map((e, i) => (
            <View key={i} style={st.item}>
              <View style={st.row}>
                <Text style={st.itemTitle}>{pdfSafe(e.institution)}</Text>
                <Text style={st.meta}>{dates(e.start, e.end)}</Text>
              </View>
              <Text>{pdfSafe([[e.degree, e.field].filter(Boolean).join(", "), e.grade].filter(Boolean).join(" · "))}</Text>
            </View>
          ))}
        </View>
      ) : null,
    certifications: () =>
      doc.certifications.length ? (
        <View key="certifications">
          {heading("certifications")}
          {bullets(doc.certifications.map((c, i) => ({ id: `c${i}`, text: [c.name, c.issuer, c.date ? formatPartialDate(c.date) : ""].filter(Boolean).join(", ") })))}
        </View>
      ) : null,
    achievements: () =>
      doc.achievements.length ? (
        <View key="achievements">
          {heading("achievements")}
          {bullets(doc.achievements.map((a, i) => ({ id: `a${i}`, text: a.text })))}
        </View>
      ) : null,
  };

  return (
    <Document title={pdfSafe(`${doc.basics.name} - Resume`)} author={pdfSafe(doc.basics.name)} creator="Raasta" producer="Raasta">
      <Page size="A4" style={st.page}>
        {/* Contact block in the body, not a PDF header/footer (§10.2). */}
        <Text style={st.name}>{pdfSafe(doc.basics.name)}</Text>
        {doc.basics.headline ? <Text style={st.headline}>{pdfSafe(doc.basics.headline)}</Text> : null}
        <Text style={st.contact}>
          {contact.join("  |  ")}
          {doc.basics.links.map((l) => (
            <Text key={l.url}>
              {"  |  "}
              <Link style={st.link} src={l.url.startsWith("http") ? l.url : `https://${l.url}`}>{pdfSafe(l.url.replace(/^https?:\/\/(www\.)?/, ""))}</Link>
            </Text>
          ))}
        </Text>
        {doc.section_order.map((s) => sections[s]())}
      </Page>
    </Document>
  );
}
