/** 10 synthetic job postings (as extracted requirements) for the Phase 4 eval: 2 per fixture person. */
export type JdFixture = {
  resume: "fresher" | "intern" | "midlevel" | "twocolumn" | "docx";
  title: string;
  company: string;
  req: { must_have_skills: string[]; nice_to_have_skills: string[]; years_min: number | null; years_max: number | null; responsibilities: string[]; keywords: string[] };
};

export const JDS: JdFixture[] = [
  { resume: "fresher", title: "Software Engineer Intern", company: "Synthetic Labs", req: { must_have_skills: ["JavaScript", "React", "Node.js"], nice_to_have_skills: ["MongoDB", "Git"], years_min: 0, years_max: 1, responsibilities: ["Build web features end to end", "Write clean, tested code"], keywords: ["web app", "full stack", "React", "Node.js"] } },
  { resume: "fresher", title: "Python Developer (Fresher)", company: "Synthetic Data Co", req: { must_have_skills: ["Python", "SQL"], nice_to_have_skills: ["Flask", "Git", "Data Structures"], years_min: 0, years_max: 1, responsibilities: ["Build backend services in Python", "Work with relational databases"], keywords: ["Python", "Flask", "algorithms"] } },
  { resume: "intern", title: "Backend Developer (Java)", company: "Synthetic Fintech", req: { must_have_skills: ["Java", "Spring Boot", "PostgreSQL"], nice_to_have_skills: ["Redis", "Docker", "REST APIs"], years_min: 0, years_max: 2, responsibilities: ["Design REST APIs", "Improve performance with caching"], keywords: ["APIs", "caching", "Spring Boot", "performance"] } },
  { resume: "intern", title: "Android Developer", company: "Synthetic Mobile", req: { must_have_skills: ["Kotlin", "Android"], nice_to_have_skills: ["Firebase", "Java"], years_min: 0, years_max: 2, responsibilities: ["Build Android apps in Kotlin", "Integrate Firebase"], keywords: ["Android", "Kotlin", "offline"] } },
  { resume: "midlevel", title: "Senior Backend Engineer (Go)", company: "Synthetic Payments", req: { must_have_skills: ["Go", "Kubernetes", "PostgreSQL"], nice_to_have_skills: ["Apache Kafka", "AWS", "Terraform"], years_min: 4, years_max: 8, responsibilities: ["Own payment services in Go", "Lead and mentor engineers"], keywords: ["payments", "reliability", "mentoring", "Go"] } },
  { resume: "midlevel", title: "Platform Engineer", company: "Synthetic Cloud", req: { must_have_skills: ["Kubernetes", "AWS", "Docker"], nice_to_have_skills: ["Terraform", "Go"], years_min: 3, years_max: null, responsibilities: ["Run services on Kubernetes", "Reduce infrastructure cost"], keywords: ["platform", "cost", "migration", "Kubernetes"] } },
  { resume: "twocolumn", title: "Frontend Developer (React)", company: "Synthetic Studio", req: { must_have_skills: ["React", "JavaScript", "CSS"], nice_to_have_skills: ["Tailwind CSS", "TypeScript", "Figma"], years_min: 1, years_max: 3, responsibilities: ["Turn designs into React components", "Maintain a design system"], keywords: ["design system", "components", "React"] } },
  { resume: "twocolumn", title: "UI Engineer", company: "Synthetic Agency", req: { must_have_skills: ["HTML", "CSS", "JavaScript"], nice_to_have_skills: ["Figma", "React"], years_min: 1, years_max: 4, responsibilities: ["Build responsive client websites"], keywords: ["client websites", "responsive", "UI"] } },
  { resume: "docx", title: "Data Analyst", company: "Synthetic Retail", req: { must_have_skills: ["SQL", "Python", "Power BI"], nice_to_have_skills: ["Excel", "Pandas", "Statistics"], years_min: 0, years_max: 2, responsibilities: ["Build dashboards for store managers", "Clean and merge sales data"], keywords: ["dashboards", "sales data", "Power BI"] } },
  { resume: "docx", title: "Business Intelligence Analyst", company: "Synthetic Consumer", req: { must_have_skills: ["Power BI", "SQL"], nice_to_have_skills: ["Excel", "Tableau"], years_min: 1, years_max: 3, responsibilities: ["Own weekly reporting", "Work with business teams"], keywords: ["reporting", "BI", "dashboards"] } },
];
