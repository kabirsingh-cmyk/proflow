import Link from "next/link";
import { CustomerForm } from "@/components/customers/CustomerForm";

export default function NewCustomerPage() {
  return (
    <div className="profile-page settings-page is-ready">
      <section className="hero-band">
        <div>
          <p className="section-kicker">
            <Link href="/customers" className="text-link">
              Customers
            </Link>
          </p>
          <h1 className="page-title">New customer</h1>
          <p className="page-lede">
            Capture a lead or active contact. Optionally add their first property
            and a note in one pass.
          </p>
        </div>
      </section>
      <CustomerForm mode="create" />
    </div>
  );
}
