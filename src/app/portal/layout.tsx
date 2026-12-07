import { Suspense } from "react";
import { PortalShell } from "@/components/portal/PortalShell";

export default function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense fallback={<div className="portal-shell" />}>
      <PortalShell>{children}</PortalShell>
    </Suspense>
  );
}
