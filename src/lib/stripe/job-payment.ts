/** Direct-charge Checkout metadata for a job or invoice payment. */

export type JobPaymentMetadata = {
  type: "job_payment";
  invoice_id: string;
  workspace_id: string;
  jobsflow_customer_id?: string;
};

export function jobPaymentMetadata(input: {
  workspaceId: string;
  invoiceId: string;
  customerId?: string | null;
}): JobPaymentMetadata {
  const metadata: JobPaymentMetadata = {
    type: "job_payment",
    invoice_id: input.invoiceId,
    workspace_id: input.workspaceId,
  };
  const customerId = input.customerId?.trim();
  if (customerId) metadata.jobsflow_customer_id = customerId;
  return metadata;
}

/** Read invoice payment ids. Accepts the current keys and the previous jobsflow_* keys. */
export function jobPaymentIds(metadata: {
  type?: string | null;
  invoice_id?: string | null;
  workspace_id?: string | null;
  jobsflow_org_id?: string | null;
  jobsflow_invoice_id?: string | null;
} | null | undefined): { workspaceId: string; invoiceId: string } | null {
  if (!metadata) return null;
  if (metadata.type === "subscription") return null;
  if (metadata.type && metadata.type !== "job_payment") return null;

  const workspaceId =
    metadata.workspace_id?.trim() || metadata.jobsflow_org_id?.trim() || "";
  const invoiceId =
    metadata.invoice_id?.trim() || metadata.jobsflow_invoice_id?.trim() || "";
  if (!workspaceId || !invoiceId) return null;
  return { workspaceId, invoiceId };
}
