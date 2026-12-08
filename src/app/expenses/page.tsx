import { Suspense } from "react";
import { ExpensesPage } from "@/components/expenses/ExpensesPage";

export default function ExpensesRoute() {
  return (
    <Suspense fallback={<div className="profile-page settings-page" />}>
      <ExpensesPage />
    </Suspense>
  );
}
