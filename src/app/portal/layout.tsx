import { Suspense } from "react";
import { PortalShell } from "@/components/portal/PortalShell";
import { ScreenDataGate } from "@/components/workspace/ScreenDataGate";

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="portal-shell" />}>
      <PortalShell>
        <ScreenDataGate>{children}</ScreenDataGate>
      </PortalShell>
    </Suspense>
  );
}
