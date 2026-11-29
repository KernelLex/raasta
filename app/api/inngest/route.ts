import { serve } from "inngest/next";
import { inngest } from "@/inngest/client";
import { functions } from "@/inngest/functions";

// Each Inngest step is one request to this route. 300 s is the Vercel Hobby maximum (D-023); Cloudflare ignores it.
export const maxDuration = 300;

export const { GET, POST, PUT } = serve({ client: inngest, functions });
