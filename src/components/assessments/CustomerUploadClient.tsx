"use client";

import Link from "next/link";
import { useMemo, useSyncExternalStore } from "react";
import { useParams, useSearchParams } from "next/navigation";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  subscribeCustomers,
} from "@/lib/customers";

/** Local stub of the customer-facing upload page behind the photo link. */
export function CustomerUploadClient() {
  const params = useParams<{ id: string }>();
  const searchParams = useSearchParams();
  const token = searchParams.get("t");
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const customersState = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );

  const assessment = useMemo(
    () => assessmentsState.assessments.find((item) => item.id === params.id),
    [assessmentsState.assessments, params.id],
  );

  const customer = useMemo(
    () =>
      assessment
        ? customersState.customers.find((c) => c.id === assessment.customerId)
        : undefined,
    [assessment, customersState.customers],
  );

  const valid =
    assessment &&
    token &&
    assessment.photoLinkToken === token &&
    assessment.status === "waiting_on_customer";

  return (
    <div className="customer-upload-page">
      <div className="customer-upload-card">
        <p className="section-kicker">Jobsflow</p>
        {!valid ? (
          <>
            <h1>Link unavailable</h1>
            <p>
              This photo link is invalid or the assessment is no longer waiting
              on photos.
            </p>
            <Link href="/assessments" className="btn btn-ghost">
              Workspace
            </Link>
          </>
        ) : (
          <>
            <h1>Photos for your visit</h1>
            <p className="upload-for">
              {customer ? displayName(customer) : "Your contractor"} asked:
            </p>
            <p className="upload-question">{assessment.photoQuestion}</p>
            <div className="upload-stub">Drop photos (stub)</div>
            <label className="field">
              <span className="field-label">Notes</span>
              <textarea
                className="field-control field-textarea"
                rows={3}
                placeholder="Optional details"
                defaultValue=""
              />
            </label>
            <button type="button" className="btn btn-primary" disabled>
              Submit (local stub)
            </button>
          </>
        )}
      </div>
    </div>
  );
}
