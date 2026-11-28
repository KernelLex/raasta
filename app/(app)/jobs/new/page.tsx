import type { Metadata } from "next";
import { PageHeader } from "@/components/app/page-header";
import { AddJobForm } from "@/components/jobs/add-job-form";
import { requireUser } from "@/lib/auth/roles";

export const metadata: Metadata = { title: "Add a job" };

export default async function AddJobPage() {
  await requireUser();
  return (
    <div className="mx-auto max-w-[680px]">
      <PageHeader title="Add a job" description="Found a job somewhere else? Add it here to tailor your resume for it. Only you can see jobs you add." />
      <AddJobForm />
    </div>
  );
}
