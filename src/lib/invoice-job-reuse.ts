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
