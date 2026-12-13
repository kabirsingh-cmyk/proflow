import type { Metadata } from "next";
import Link from "next/link";
import {
  LEGAL_CONTACT_EMAIL,
  LEGAL_ENTITY,
  LegalPage,
} from "@/components/legal/LegalPage";

export const metadata: Metadata = {
  title: "Terms of Service (End-User License Agreement) · Jobsflow",
};

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service (End-User License Agreement)">
      <p>
        These terms govern your use of Jobsflow, operated by {LEGAL_ENTITY}{" "}
        (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By creating an account or using
        Jobsflow, you agree to them on behalf of yourself and the business you
        represent.
      </p>

      <h2>License</h2>
      <p>
        We grant you a limited, non-exclusive, non-transferable, revocable
        license to use Jobsflow for your internal business operations during
        your subscription. You may not resell, reverse engineer, or use the
        service to build a competing product.
      </p>

      <h2>Accounts</h2>
      <p>
        You are responsible for your team&rsquo;s accounts, roles, and
        activity, and for keeping login details secure. Tell us promptly about
        any unauthorized use.
      </p>

      <h2>Your data</h2>
      <p>
        You own the data you put into Jobsflow. You give us permission to
        host, process, and display it only as needed to provide the service.
        Our handling of personal information is described in the{" "}
        <Link href="/legal/privacy">Privacy Policy</Link>.
      </p>

      <h2>Connected apps (including QuickBooks Online)</h2>
      <p>
        When you connect a third-party service, you authorize us to access it
        as described when you connect. Your use of that service is also
        governed by its own terms, such as Intuit&rsquo;s terms for
        QuickBooks. You can disconnect at any time. We are not responsible for
        third-party services or for the accuracy of data they provide.
      </p>

      <h2>Payment services</h2>
      <p>
        Jobsflow does not itself process card or bank payments. Where
        payments are processed through QuickBooks Payments, the payment
        service is provided by Intuit Payments Inc., not by {LEGAL_ENTITY},
        and is subject to Intuit&rsquo;s own terms and agreements. Where
        payments are processed through another provider you connect, that
        provider&rsquo;s terms apply.
      </p>

      <h2>SMS Terms</h2>
      <p>
        Jobsflow, operated by {LEGAL_ENTITY}, sends text messages to service
        business users and their customers who opt in. Messages cover account
        notices, job and schedule updates, appointment confirmations and
        reminders, technician arrival times, quotes, and invoices.
      </p>
      <ul>
        <li>Message frequency varies based on your account and job activity.</li>
        <li>Message and data rates may apply.</li>
        <li>
          Reply <strong>STOP</strong> to opt out at any time. Reply{" "}
          <strong>HELP</strong> for help, or email{" "}
          <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>.
        </li>
        <li>Consent to receive texts is not a condition of any purchase.</li>
        <li>Carriers are not liable for delayed or undelivered messages.</li>
      </ul>
      <p>
        See our <Link href="/legal/privacy">Privacy Policy</Link> for how we
        handle your phone number and SMS data.
      </p>

      <h2>Acceptable use</h2>
      <p>
        Do not use Jobsflow to break the law, infringe others&rsquo; rights,
        send spam, upload malicious code, or interfere with the service or
        other customers.
      </p>

      <h2>Fees</h2>
      <p>
        Paid plans are billed as shown at signup or in your account. Fees are
        non-refundable except where required by law.
      </p>

      <h2>Termination</h2>
      <p>
        You may stop using Jobsflow at any time. We may suspend or end access
        for breach of these terms. After termination you can request an
        export of your data for a reasonable period.
      </p>

      <h2>Disclaimers and liability</h2>
      <p>
        Jobsflow is provided &ldquo;as is&rdquo; without warranties of any
        kind, to the extent permitted by law. Jobsflow is not accounting, tax,
        or legal advice. To the extent permitted by law, our total liability
        for any claim is limited to the fees you paid us in the 12 months
        before the claim, and we are not liable for indirect or consequential
        damages.
      </p>

      <h2>Changes</h2>
      <p>
        We may update these terms. We will post changes here and update the
        effective date; continued use means you accept them.
      </p>

      <h2>Contact</h2>
      <p>
        <a href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>
      </p>
    </LegalPage>
  );
}
