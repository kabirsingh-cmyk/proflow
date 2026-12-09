import { Suspense } from "react";
import { OnboardingWizard } from "@/components/onboarding/OnboardingWizard";

export default function OnboardingPage() {
  return (
    <Suspense fallback={<div className="auth-shell" />}>
      <OnboardingWizard />
    </Suspense>
  );
}
