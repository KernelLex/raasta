import { Briefcase } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Jobs" };

export default function Page() {
  return <ComingSoon title="Jobs" icon={<Briefcase />} line="We're gathering jobs for you. New ones show up here all day." />;
}
