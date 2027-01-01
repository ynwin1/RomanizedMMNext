import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/app/globals.css";

export const metadata: Metadata = { title: "Artist information | RomanizedMM",
  robots: { index: false, follow: false }, referrer: "no-referrer" };

export default function IntakeLayout({ children }: { children: ReactNode }) {
  // Dedicated root: no ads, analytics, Clerk widgets or third-party scripts.
  return <html lang="en"><body className="min-h-screen bg-zinc-50 text-zinc-950"><main>{children}</main></body></html>;
}
