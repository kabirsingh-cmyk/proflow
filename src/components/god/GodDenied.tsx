import Link from "next/link";

export function GodDenied({
  reason,
}: {
  reason: "unconfigured" | "unauthenticated" | "forbidden";
}) {
  const title =
    reason === "unauthenticated"
      ? "Sign in required"
      : reason === "unconfigured"
        ? "Supabase not configured"
        : "Operator access denied";

  const body =
    reason === "unauthenticated"
      ? "Sign in with an allowlisted platform operator account to open God admin."
      : reason === "unconfigured"
        ? "God admin needs NEXT_PUBLIC_SUPABASE_URL and the anon key."
        : "This console is fail-closed. Org owners are not platform operators by default. Add your email to PLATFORM_ADMIN_EMAILS and/or platform_admin_email_allowlist.";

  return (
    <div className="god-denied">
      <div className="god-atmosphere" aria-hidden />
      <section className="god-denied-panel">
        <p className="god-kicker">God admin</p>
        <h1>{title}</h1>
        <p>{body}</p>
        <div className="god-denied-actions">
          {reason === "unauthenticated" ? (
            <Link href="/login?next=/god" className="btn btn-primary">
              Sign in
            </Link>
          ) : (
            <Link href="/" className="btn btn-primary">
              Back to shop
            </Link>
          )}
        </div>
      </section>
    </div>
  );
}
