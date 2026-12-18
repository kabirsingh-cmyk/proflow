/** Live invoice already tied to this job. Void invoices do not count. */
export function liveInvoiceForJob<
  T extends { id: string; jobId: string | null; status: string },
>(
  invoices: T[],
  job: { id: string; invoiceId: string | null },
): T | null {
  if (job.invoiceId) {
    const linked = invoices.find((item) => item.id === job.invoiceId);
    if (linked && linked.status !== "void") return linked;
  }
  return (
    invoices.find((item) => item.jobId === job.id && item.status !== "void") ??
    null
  );
}
