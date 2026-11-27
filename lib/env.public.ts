import { z } from "zod";

// NEXT_PUBLIC_* must be read with literal `process.env.X` so Next can inline them into the browser bundle.
const publicEnvSchema = z.object({
  appName: z.string().min(1),
  supabaseUrl: z.url(),
  supabasePublishableKey: z.string().min(1),
  googleSignIn: z.boolean(),
});

export const publicEnv = publicEnvSchema.parse({
  appName: process.env.NEXT_PUBLIC_APP_NAME || "Raasta",
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabasePublishableKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  googleSignIn: process.env.NEXT_PUBLIC_GOOGLE_SIGNIN === "true",
});
