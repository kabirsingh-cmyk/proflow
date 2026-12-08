import type { Metadata } from "next";
import { Bricolage_Grotesque, Outfit } from "next/font/google";
import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";
import "./globals.css";

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
  subsets: ["latin"],
  display: "swap",
});

const outfit = Outfit({
  variable: "--font-outfit",
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Jobsflow",
  description:
    "Jobsflow field service management — profile, customers, team, schedule, assessments, and invoices for 5–30 tech service businesses.",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${bricolage.variable} ${outfit.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <Suspense fallback={<div className="app-shell min-h-full" />}>
          <WorkspaceProvider>
            <AppShell>{children}</AppShell>
          </WorkspaceProvider>
        </Suspense>
      </body>
    </html>
  );
}
