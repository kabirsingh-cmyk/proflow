import type { Metadata } from "next";
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_ENTITY,
  LegalPage,
} from "@/components/legal/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy · Jobsflow" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        Jobsflow is field service management software for service businesses,
        operated by {LEGAL_ENTITY} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). This
        policy explains what we collect, how we use it, and the choices you
        have.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account data:</strong> name, email, company, role, and login
          details for people on your team.
        </li>
        <li>
          <strong>Business data you enter:</strong> customers, sites, jobs,
          schedules, quotes, invoices, expenses, inventory, timesheets, notes,
          and files.
        </li>
        <li>
          <strong>Connected-app data:</strong> data from services you choose to
          connect, such as QuickBooks Online (see below).
        </li>
        <li>
          <strong>Technical data:</strong> logs, device and browser
          information, and usage events we need to run and secure the service.
        </li>
      </ul>

      <h2>QuickBooks Online</h2>
      <p>
        If an owner, admin, or office user connects QuickBooks Online, we use
        Intuit&rsquo;s OAuth to access that company with the{" "}
        <code>com.intuit.quickbooks.accounting</code> scope. Jobsflow imports
        records such as customers and items from QuickBooks, and writes
        customers, invoices, payments, and bills from Jobsflow into
        QuickBooks so your books match your field operations.
      </p>
      <ul>
        <li>
          A user must confirm before Jobsflow writes anything to QuickBooks.
          This includes actions suggested by Jobsflow&rsquo;s AI agents.
        </li>
        <li>
          Payments recorded in QuickBooks reflect money your business has
          collected. Jobsflow does not read your bank or payroll data.
        </li>
        <li>
          Access and refresh tokens are encrypted and stored for your
          organization only. Other organizations cannot see or use them.
        </li>
        <li>
          Disconnecting in Jobsflow deletes the stored tokens and revokes
          access with Intuit. You can also disconnect from inside QuickBooks.
        </li>
        <li>
          Records synced from QuickBooks stay in your workspace until you
          delete them or close your account. Records written to QuickBooks
          stay in QuickBooks.
        </li>
      </ul>

      <h2>How we use data</h2>
      <ul>
        <li>To provide, maintain, and support Jobsflow for your business.</li>
        <li>To secure accounts, prevent abuse, and fix problems.</li>
        <li>To send service messages, such as account and billing notices.</li>
      </ul>
      <p>
        We do not sell personal information, and we do not use your business
        or QuickBooks data for advertising.
      </p>

      <h2>Text messages (SMS)</h2>
      <p>
        If you opt in to texts from Jobsflow, we collect your mobile number
        and your consent record, and use them only to send the messages you
        agreed to, such as job, schedule, and appointment updates. You can
        reply STOP to opt out at any time.
      </p>
      <p>
        <strong>
          We do not sell or share your SMS opt-in data or personal information
          with third parties for marketing purposes.
        </strong>
      </p>

      <h2>Sharing</h2>
      <p>
        We share data only with service providers that help us run Jobsflow
        (for example, hosting, database, maps, and email providers), under
        obligations to protect it; when you direct us to, such as connecting
        an app; or when required by law.
      </p>

      <h2>Storage and security</h2>
      <p>
        Data is hosted in the United States. We use encryption in transit,
        encrypted storage for connection tokens, and access controls that
        limit each organization to its own data.
      </p>

      <h2>Retention and deletion</h2>
      <p>
        We keep data while your account is active. You can ask us to export
        or delete your organization&rsquo;s data, and we will delete it unless
        we must keep it by law.
      </p>

      <h2>Your choices</h2>
      <p>
        You can access, correct, or delete information in the app, disconnect
        connected apps at any time, and contact us with privacy requests.
      </p>

      <h2>Changes</h2>
      <p>
        We will post changes here and update the effective date. Material
        changes will be communicated in the app or by email.
      </p>

      <h2>Contact</h2>
      <p>
        Questions or requests:{" "}
        <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
      </p>
    </LegalPage>
  );
}
