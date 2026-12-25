import {
  customerFromRows,
  customerToRow,
  requestToRow,
  settingsFromJson,
  siteFromRow,
  siteToRow,
} from "@/lib/workspace/mappers";
import { updateCustomerStaff, updateSiteStaff } from "@/lib/workspace/staff-rows";
import {
  planContactFormSubmit,
  type ContactFormInput,
} from "@/lib/request-intake";
import type { Customer, Site } from "@/lib/customers";
import type { SupabaseClient } from "@supabase/supabase-js";

type OrgHit = {
  id: string;
  name: string;
  settings: ReturnType<typeof settingsFromJson>;
};

export {
  CONTACT_FORM_SLUG_TAKEN,
  contactFormSlugSaveError,
} from "@/lib/contact-form-slug";

const CONTACT_FORM_FIELD_LIMITS = {
  name: 200,
  company: 200,
  email: 200,
  phone: 40,
  address: 500,
  title: 200,
  availability: 200,
  details: 5000,
} as const;

function oversizedFieldError(
  field: keyof typeof CONTACT_FORM_FIELD_LIMITS,
  value: string,
): string | null {
  if (value.length > CONTACT_FORM_FIELD_LIMITS[field]) {
    return `${field} is too long.`;
  }
  return null;
}

export async function contactFormSlugTaken(
  sb: SupabaseClient,
  slug: string,
  exceptOrgId: string,
): Promise<boolean> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return false;
  const { data, error } = await sb.from("organizations").select("id,settings");
  if (error || !data) return false;
  return data.some((row) => {
    if (String(row.id) === exceptOrgId) return false;
    const settings = settingsFromJson(row.settings);
    return (
      settings.contactFormEnabled &&
      settings.contactFormSlug.trim().toLowerCase() === clean
    );
  });
}

export async function findContactFormOrg(
  sb: SupabaseClient,
  slug: string,
): Promise<OrgHit | null> {
  const clean = slug.trim().toLowerCase();
  if (!clean) return null;
  const { data, error } = await sb.from("organizations").select("id,name,settings");
  if (error || !data) return null;
  const matches = data.filter((row) => {
    const settings = settingsFromJson(row.settings);
    return (
      settings.contactFormEnabled &&
      settings.contactFormSlug.trim().toLowerCase() === clean
    );
  });
  if (matches.length !== 1) return null;
  const row = matches[0];
  return {
    id: String(row.id),
    name: String(row.name ?? "Jobsflow"),
    settings: settingsFromJson(row.settings),
  };
}

export async function loadOrgCustomers(
  sb: SupabaseClient,
  orgId: string,
): Promise<Customer[]> {
  const [customersRes, sitesRes] = await Promise.all([
    sb.from("customers").select("*").eq("organization_id", orgId),
    sb.from("sites").select("*").eq("organization_id", orgId),
  ]);
  if (customersRes.error) throw customersRes.error;
  if (sitesRes.error) throw sitesRes.error;
  const sitesByCustomer = new Map<string, Site[]>();
  for (const row of sitesRes.data ?? []) {
    const site = siteFromRow(row as Record<string, unknown>);
    const customerId = String((row as { customer_id: string }).customer_id);
    const list = sitesByCustomer.get(customerId) ?? [];
    list.push(site);
    sitesByCustomer.set(customerId, list);
  }
  return (customersRes.data ?? []).map((row) =>
    customerFromRows(
      row as Record<string, unknown>,
      sitesByCustomer.get(String((row as { id: string }).id)) ?? [],
      [],
    ),
  );
}

export function parseContactFormBody(body: unknown): ContactFormInput | { error: string } {
  if (!body || typeof body !== "object") return { error: "Enter your request." };
  const raw = body as Record<string, unknown>;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  const phone = typeof raw.phone === "string" ? raw.phone.trim() : "";
  const email = typeof raw.email === "string" ? raw.email.trim() : "";
  const details = typeof raw.details === "string" ? raw.details.trim() : "";
  if (!name) return { error: "Enter your name." };
  if (!phone && !email) return { error: "Enter a phone number or email." };
  if (!details) return { error: "Tell us what you need." };
  const company = typeof raw.company === "string" ? raw.company.trim() : "";
  const address = typeof raw.address === "string" ? raw.address.trim() : "";
  const title =
    typeof raw.title === "string" ? raw.title.trim() : details.slice(0, 80);
  const availability =
    typeof raw.availability === "string" ? raw.availability.trim() : "Any time";
  const lengthError =
    oversizedFieldError("name", name) ||
    oversizedFieldError("company", company) ||
    oversizedFieldError("email", email) ||
    oversizedFieldError("phone", phone) ||
    oversizedFieldError("address", address) ||
    oversizedFieldError("title", title) ||
    oversizedFieldError("availability", availability) ||
    oversizedFieldError("details", details);
  if (lengthError) return { error: lengthError };
  return {
    name,
    company,
    phone,
    email,
    address,
    title,
    details,
    availability,
  };
}

/** Create or match the customer and store the request. Does not create an assessment. */
export async function submitContactFormRequest(
  sb: SupabaseClient,
  org: OrgHit,
  input: ContactFormInput,
): Promise<{ requestId: string; customerId: string }> {
  const customers = await loadOrgCustomers(sb, org.id);
  const plan = planContactFormSubmit(customers, input);
  if (plan.createdCustomer) {
    const { error: customerError } = await sb
      .from("customers")
      .upsert(customerToRow(plan.customer, org.id), { onConflict: "id" });
    if (customerError) throw customerError;
    await updateCustomerStaff(sb, plan.customer, org.id);
    if (plan.customer.sites.length) {
      const { error: siteError } = await sb.from("sites").upsert(
        plan.customer.sites.map((site, index) =>
          siteToRow(site, plan.customer.id, org.id, index),
        ),
        { onConflict: "id" },
      );
      if (siteError) throw siteError;
      await updateSiteStaff(sb, plan.customer.sites, org.id);
    }
  } else if (plan.createdSite) {
    const site = plan.customer.sites.find((item) => item.id === plan.request.siteId);
    if (site) {
      const { error: siteError } = await sb
        .from("sites")
        .insert(siteToRow(site, plan.customer.id, org.id, plan.customer.sites.length - 1));
      if (siteError) throw siteError;
      await updateSiteStaff(sb, [site], org.id);
    }
  }
  const { error: requestError } = await sb
    .from("requests")
    .insert(requestToRow(plan.request, org.id));
  if (requestError) throw requestError;

  const { error: leadError } = await sb.rpc("increment_contact_form_leads", {
    p_org: org.id,
  });
  if (leadError) throw leadError;

  return { requestId: plan.request.id, customerId: plan.customer.id };
}
