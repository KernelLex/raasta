import { Archive } from "lucide-react";
import type { Metadata } from "next";
import { ComingSoon } from "@/components/app/coming-soon";

export const metadata: Metadata = { title: "Career Vault" };

export default function Page() {
  return <ComingSoon title="Career Vault" icon={<Archive />} line="Upload your old resume and we'll turn it into your Career Vault." />;
}
