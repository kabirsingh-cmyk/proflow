import Link from "next/link";
import type { ReactNode } from "react";

/** Operator of Jobsflow, shown on the legal pages. */
export const LEGAL_ENTITY = "Blue Collar Labs AI";
/** TODO(Kabir): set before merging — public contact for privacy/data requests. */
export const LEGAL_CONTACT_EMAIL = "TODO@example.com";
export const LEGAL_EFFECTIVE_DATE = "December 10, 2026";

export function LegalPage({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="legal-page">
      <header className="legal-page__header">
        <Link href="/" className="legal-page__brand">
          ◆ Jobsflow
        </Link>
        <nav className="legal-page__nav">
          <Link href="/legal/terms">Terms</Link>
          <Link href="/legal/privacy">Privacy</Link>
        </nav>
      </header>
      <article className="legal-page__body">
        <h1>{title}</h1>
        <p className="legal-page__meta">
          Effective {LEGAL_EFFECTIVE_DATE} · Operated by {LEGAL_ENTITY}
        </p>
        {children}
      </article>
    </main>
  );
}
