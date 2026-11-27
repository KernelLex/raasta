import type { ReactNode } from "react";
import { EmptyState } from "./empty-state";
import { PageHeader } from "./page-header";

/** Calm placeholder for sections later phases build. */
export function ComingSoon({ title, line, icon }: { title: string; line: string; icon: ReactNode }) {
  return (
    <>
      <PageHeader title={title} />
      <EmptyState icon={icon} title={line} />
    </>
  );
}
