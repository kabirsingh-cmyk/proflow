import { Suspense } from "react";
import { GodDenied } from "@/components/god/GodDenied";
import { GodShell } from "@/components/god/GodShell";
import {
  godActiveSupport,
  requirePlatformOperator,
} from "@/lib/god/admin";

export default async function GodLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const gate = await requirePlatformOperator();
  if (!gate.ok) {
    return <GodDenied reason={gate.reason} />;
  }

  const support = await godActiveSupport();

  return (
    <Suspense fallback={<div className="god-shell" />}>
      <GodShell email={gate.email} support={support}>
        {children}
      </GodShell>
    </Suspense>
  );
}
