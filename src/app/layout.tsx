import type { Metadata } from "next";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import { Suspense } from "react";
import { AppShell } from "@/components/AppShell";
import { VisitOfflineRegister } from "@/components/schedule/VisitOfflineRegister";
import { WorkspaceProvider } from "@/components/workspace/WorkspaceProvider";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const bricolage = Bricolage_Grotesque({
  variable: "--font-bricolage",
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
      className={`${inter.variable} ${bricolage.variable} h-full antialiased`}
    >
      <body className="min-h-full">
        <Suspense fallback={<div className="app-shell min-h-full" />}>
          <VisitOfflineRegister />
          <WorkspaceProvider>
            <AppShell>{children}</AppShell>
          </WorkspaceProvider>
        </Suspense>
      </body>
    </html>
  );
}
