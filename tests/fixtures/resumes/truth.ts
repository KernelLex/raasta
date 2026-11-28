import type { VaultDraftInput } from "@/lib/vault/draft";

/**
 * Ground truth for the 5 Phase 1 fixtures (BUILD.md §17). SYNTHETIC PEOPLE ONLY.
 * scripts/make-fixtures.ts renders each file FROM this data, so the files and the answers can't drift.
 * expectedMissing = checkMissingInfo() codes on the true data, as "code@ref".
 */
export type Fixture = {
  name: string;
  file: string;
  kind: "pdf" | "docx";
  layout: "single" | "two-column";
  truth: VaultDraftInput;
  expectedMissing: string[];
};

export const FIXTURES: Fixture[] = [
  {
    name: "fresher",
    file: "fresher.pdf",
    kind: "pdf",
    layout: "single",
    truth: {
      basics: {
        full_name: "Ananya Iyer",
        email: "ananya.iyer.dev@example.com",
        phone: "+91 98765 43210",
        location: "Chennai, Tamil Nadu",
        links: [{ label: "GitHub", url: "github.com/ananya-iyer-dev" }],
      },
      projects: [
        {
          name: "Campus Lost & Found",
          tech: ["React", "Node.js", "MongoDB"],
          start: "2025-01",
          end: "2025-03",
          bullets: [
            { text: "Built a web app where students post and claim lost items, used by 300+ students in the first month." },
            { text: "Added image upload and email alerts with Node.js and MongoDB." },
          ],
        },
        {
          name: "Bus Route Planner",
          tech: ["Python", "Flask"],
          start: "2024",
          end: "2024",
          bullets: [{ text: "Designed a route planner for 12 college bus routes using Dijkstra's algorithm." }],
        },
      ],
      education: [
        {
          institution: "Sri Venkateswara College of Engineering",
          degree: "B.E.",
          field: "Computer Science and Engineering",
          start: "2022",
          end: "2026",
          grade: "CGPA 8.4/10",
        },
      ],
      achievements: [{ text: "Finalist, Smart India Hackathon 2024", date: "2024" }],
      skills: ["Java", "Python", "JavaScript", "React", "Node.js", "MongoDB", "SQL", "Git"].map((name) => ({ name })),
    },
    expectedMissing: ["project_few_bullets@projects[1]"],
  },
  {
    name: "intern",
    file: "intern.pdf",
    kind: "pdf",
    layout: "single",
    truth: {
      basics: {
        full_name: "Rohan Mehta",
        email: "rohan.mehta.work@example.com",
        location: "Pune, Maharashtra",
        links: [{ label: "LinkedIn", url: "linkedin.com/in/rohan-mehta-example" }],
      },
      experiences: [
        {
          company: "Bluefin Analytics",
          title: "Software Engineering Intern",
          location: "Pune",
          employment_type: "Internship",
          start: "2025-06",
          end: "2025-08",
          bullets: [
            { text: "Built REST APIs in Spring Boot for a reporting dashboard used by 40 analysts." },
            { text: "Cut report generation time from 9 minutes to 2 minutes by adding Redis caching." },
          ],
        },
      ],
      projects: [
        {
          name: "Expense Splitter",
          tech: ["Kotlin", "Firebase"],
          bullets: [
            { text: "Android app that splits shared expenses between friends and settles balances." },
            { text: "Stores groups and payments in Firebase with offline support." },
          ],
        },
      ],
      education: [
        { institution: "MIT World Peace University", degree: "B.Tech", field: "Information Technology", start: "2022", end: "2026", grade: "CGPA 8.9/10" },
      ],
      certifications: [{ name: "AWS Certified Cloud Practitioner", issuer: "Amazon Web Services", date: "2025-03" }],
      skills: ["Java", "Spring Boot", "Kotlin", "Firebase", "Redis", "PostgreSQL", "Docker"].map((name) => ({ name })),
    },
    expectedMissing: ["missing_phone@basics"],
  },
  {
    name: "midlevel",
    file: "midlevel.pdf",
    kind: "pdf",
    layout: "single",
    truth: {
      basics: {
        full_name: "Priya Nair",
        email: "priya.nair.eng@example.com",
        phone: "+91 99887 76655",
        location: "Bengaluru, Karnataka",
        headline: "Backend Engineer",
        summary: "Backend engineer with 5 years of experience building payment and logistics systems.",
        links: [
          { label: "GitHub", url: "github.com/priyanair-example" },
          { label: "LinkedIn", url: "linkedin.com/in/priya-nair-example" },
        ],
      },
      experiences: [
        {
          company: "Kestrel Payments",
          title: "Senior Software Engineer",
          location: "Bengaluru",
          start: "2023-04",
          is_current: true,
          bullets: [
            { text: "Led a team of 4 engineers to rebuild the refunds service in Go, cutting failed refunds by 35%." },
            { text: "Moved 12 services to Kubernetes on AWS, reducing hosting cost by 18%." },
            { text: "Mentored 3 new hires through their first quarter." },
          ],
        },
        {
          company: "Tealbox Logistics",
          title: "Software Engineer",
          location: "Chennai",
          start: "2020-07",
          end: "2023-03",
          bullets: [
            { text: "Built a shipment tracking API in Node.js handling 2 million requests a day." },
            { text: "Added PostgreSQL read replicas, bringing p95 latency down from 800 ms to 220 ms." },
          ],
        },
      ],
      education: [
        {
          institution: "National Institute of Technology Calicut",
          degree: "B.Tech",
          field: "Electronics and Communication Engineering",
          start: "2016",
          end: "2020",
        },
      ],
      certifications: [{ name: "Certified Kubernetes Administrator (CKA)", issuer: "The Linux Foundation", date: "2022-11" }],
      skills: ["Go", "Node.js", "TypeScript", "PostgreSQL", "Kubernetes", "AWS", "Docker", "Apache Kafka"].map((name) => ({ name })),
    },
    expectedMissing: [],
  },
  {
    name: "twocolumn",
    file: "twocolumn.pdf",
    kind: "pdf",
    layout: "two-column",
    truth: {
      basics: {
        full_name: "Arjun Rao",
        email: "arjun.rao.design@example.com",
        phone: "+91 90000 11122",
        location: "Hyderabad, Telangana",
        headline: "UI Developer",
      },
      experiences: [
        {
          company: "Pixelwise Studio",
          title: "UI Developer",
          location: "Hyderabad",
          start: "2023-08",
          is_current: true,
          bullets: [
            { text: "Turned Figma designs into React components for 6 client websites." },
            { text: "Set up a shared Tailwind CSS design system used across all client projects." },
          ],
        },
      ],
      projects: [{ name: "Portfolio Site", tech: ["Next.js"], bullets: [{ text: "Personal portfolio with three detailed case studies." }] }],
      education: [{ institution: "University of Hyderabad", degree: "B.Des", field: "Communication Design", start: "2019", end: "2023" }],
      skills: ["Figma", "HTML", "CSS", "JavaScript", "React", "Tailwind CSS"].map((name) => ({ name })),
    },
    expectedMissing: ["missing_profile_link@basics", "project_few_bullets@projects[0]"],
  },
  {
    name: "docx",
    file: "meera-joshi.docx",
    kind: "docx",
    layout: "single",
    truth: {
      basics: {
        full_name: "Meera Joshi",
        email: "meera.joshi.data@example.com",
        phone: "+91 91234 56789",
        location: "Ahmedabad, Gujarat",
        links: [{ label: "LinkedIn", url: "linkedin.com/in/meera-joshi-example" }],
      },
      experiences: [
        {
          company: "Northwind Retail",
          title: "Data Analyst Intern",
          location: "Ahmedabad",
          employment_type: "Internship",
          bullets: [
            { text: "Built weekly sales dashboards in Power BI for 5 store managers." },
            { text: "Cleaned and merged 3 years of sales data with Python and Pandas." },
          ],
        },
      ],
      education: [{ institution: "Gujarat University", degree: "B.Sc.", field: "Statistics", start: "2021", end: "2024", grade: "78%" }],
      skills: ["Python", "Pandas", "SQL", "Power BI", "Excel", "Statistics"].map((name) => ({ name })),
    },
    expectedMissing: ["role_missing_dates@experiences[0]"],
  },
];
