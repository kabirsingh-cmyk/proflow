import { notFound } from "next/navigation";
import { FlowLab } from "@/app/flow-lab/FlowLab";
import { flowLabEnabled, requireFlowSession } from "@/lib/flow/session";

export default async function FlowLabPage() {
  if (!flowLabEnabled()) notFound();
  const session = await requireFlowSession();
  if (!session.ok) {
    if (session.status === 404) notFound();
    return (
      <main style={{ padding: 24, maxWidth: 720 }}>
        <h1>Flow lab</h1>
        <p>{session.error}</p>
      </main>
    );
  }
  return <FlowLab orgName={session.orgName} />;
}
