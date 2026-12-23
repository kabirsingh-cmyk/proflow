import {
  displayName,
  statusOf,
  type Customer,
} from "./customers";
import type { Assessment } from "./assessments";

export type IncomingRequest = {
  id: string;
  customerId: string;
  assessmentId: string | null;
  name: string;
  summary: string;
  arrivedAt: string;
  lead: boolean;
};

function contactNote(customer: Customer) {
  return customer.notes.find((note) =>
    /contact form/i.test(note.body),
  );
}

/** Contact-form requests: a lead, or a customer whose note came from the form. */
export function listIncomingRequests(
  customers: Customer[],
  assessments: Assessment[],
): IncomingRequest[] {
  const rows: IncomingRequest[] = [];
  for (const customer of customers) {
    if (customer.archived) continue;
    const note = contactNote(customer);
    const lead = statusOf(customer) === "lead";
    if (!note && !lead) continue;
    const assessment =
      assessments
        .filter((item) => item.customerId === customer.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0] ?? null;
    if (!note && !assessment) continue;
    rows.push({
      id: assessment?.id ?? customer.id,
      customerId: customer.id,
      assessmentId: assessment?.id ?? null,
      name: displayName(customer),
      summary:
        note?.body ||
        assessment?.notes ||
        "Contact form request",
      arrivedAt: note?.createdAt || assessment?.createdAt || customer.createdAt,
      lead,
    });
  }
  return rows.sort((a, b) => b.arrivedAt.localeCompare(a.arrivedAt));
}
