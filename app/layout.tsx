import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Figtree, Fraunces } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/app/theme-provider";
import "./globals.css";

const figtree = Figtree({ subsets: ["latin"], variable: "--font-figtree", display: "swap" });
const fraunces = Fraunces({ subsets: ["latin"], variable: "--font-fraunces", weight: ["400", "500"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Raasta", template: "%s · Raasta" },
  description: "Find jobs that fit you, and apply with a resume that's honest.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${figtree.variable} ${fraunces.variable}`} suppressHydrationWarning>
      <body>
        <ThemeProvider>
          {children}
          <Toaster position="bottom-right" toastOptions={{ className: "!bg-card !text-foreground !border-border !shadow-pop" }} />
        </ThemeProvider>
      </body>
    </html>
  );
}
