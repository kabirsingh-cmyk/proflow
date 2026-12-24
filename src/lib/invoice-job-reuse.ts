/**
 * A job has one live invoice. Parts used after it was sent go on a separate
 * invoice with no job link; its id names the job so the parts count as billed.
 */
export function partsInvoiceIdPrefix(jobId: string): string {
  return `inv-parts-${jobId}-`;
}

/** Live invoice already tied to this job. Void invoices do not count.
 * Change-order invoices (changeOrderId set) are separate and are not the job invoice. */
export function liveInvoiceForJob<
  T extends {
    id: string;
    jobId: string | null;
    status: string;
    changeOrderId?: string | null;
    isRetentionRelease?: boolean;
  },
>(
  invoices: T[],
  job: { id: string; invoiceId: string | null },
): T | null {
  if (job.invoiceId) {
    const linked = invoices.find((item) => item.id === job.invoiceId);
    if (linked && linked.status !== "void" && !linked.changeOrderId && !linked.isRetentionRelease) {
      return linked;
    }
  }
  return (
    invoices.find(
      (item) =>
        item.jobId === job.id &&
        item.status !== "void" &&
        !item.changeOrderId &&
        !item.isRetentionRelease,
    ) ?? null
  );
}
