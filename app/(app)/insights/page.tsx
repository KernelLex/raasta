import { Lightbulb } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Insights" };

export default function Page() {
  return <ComingSoon title="Insights" icon={<Lightbulb />} line="Once we know your goals, you'll see which skills are in demand and what to learn next." />;
}
