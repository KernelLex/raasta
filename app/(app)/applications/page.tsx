import { Columns3 } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Applications" };

export default function Page() {
  return <ComingSoon title="Applications" icon={<Columns3 />} line="Nothing tracked yet. Apply to a job and it lands here." />;
}
