import { FileText } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Resumes" };

export default function Page() {
  return <ComingSoon title="Resumes" icon={<FileText />} line="Your tailored resumes will live here, each one linked to the job it was made for." />;
}
