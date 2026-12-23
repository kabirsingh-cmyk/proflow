import { Suspense } from "react";
import { ContactFormPage } from "@/components/requests/ContactFormPage";

type Props = {
  params: Promise<{ slug: string }>;
};

async function PublicContactFormInner({ params }: Props) {
  const { slug } = await params;
  return <ContactFormPage slug={slug} />;
}

export default function PublicContactFormRoute({ params }: Props) {
  return (
    <Suspense fallback={<main className="contact-form-page">Loading…</main>}>
      <PublicContactFormInner params={params} />
    </Suspense>
  );
}
