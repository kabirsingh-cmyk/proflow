"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import {
  getAssessmentsSnapshot,
  getServerAssessmentsSnapshot,
  subscribeAssessments,
} from "@/lib/assessments";
import {
  canActOnRequest,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  scheduleRequestAssessment,
  subscribeRequests,
} from "@/lib/requests";
import { todayIsoDate } from "@/lib/schedule";
import {
  getTeamSnapshot,
  getServerTeamSnapshot,
  subscribeTeam,
} from "@/lib/team";

export function ScheduleRequestAssessmentPage({ requestId }: { requestId: string }) {
  const router = useRouter();
  const requestsState = useSyncExternalStore(
    subscribeRequests,
    getRequestsSnapshot,
    getServerRequestsSnapshot,
  );
  const assessmentsState = useSyncExternalStore(
    subscribeAssessments,
    getAssessmentsSnapshot,
    getServerAssessmentsSnapshot,
  );
  const team = useSyncExternalStore(subscribeTeam, getTeamSnapshot, getServerTeamSnapshot);
  const request = requestsState.requests.find((item) => item.id === requestId);
  const assessment = request?.assessmentId
    ? assessmentsState.assessments.find((item) => item.id === request.assessmentId)
    : undefined;
  const today = todayIsoDate();
  const [instructions, setInstructions] = useState(assessment?.notes ?? "");
  const [date, setDate] = useState(assessment?.visitDate || today);
  const [startTime, setStartTime] = useState(assessment?.visitStartTime || "09:00");
  const [duration, setDuration] = useState(assessment?.visitDurationMinutes || 90);
  const [later, setLater] = useState(Boolean(assessment && !assessment.visitDate));
  const [crewId, setCrewId] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!request || !canActOnRequest(request)) {
    return (
      <div className="profile-page settings-page">
        <p>
          This request cannot be scheduled. <Link href="/requests">Back to requests</Link>
        </p>
      </div>
    );
  }

  function save() {
    if (!request) return;
    if (!later && (!date || !startTime)) {
      setError("Set a date and start time, or schedule later.");
      return;
    }
    scheduleRequestAssessment({
      request,
      instructions,
      date,
      startTime,
      durationMinutes: duration,
      crewId: crewId || null,
      later,
    });
    router.push(`/requests/${request.id}`);
  }

  return (
    <div className="profile-page settings-page">
      <p>
        <Link href={`/requests/${request.id}`} className="text-link">
          {request.title}
        </Link>
      </p>
      <section className="hero-band">
        <div>
          <h1 className="page-title">Schedule assessment</h1>
          <p className="page-summary">
            Blocks time on the calendar to visit the property before quoting.
          </p>
        </div>
      </section>
      <section className="panel request-form">
        <label className="field">
          <span className="field-label">Instructions</span>
          <textarea
            className="field-control"
            value={instructions}
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Start date</span>
          <input
            className="field-control"
            type="date"
            value={date}
            disabled={later}
            onChange={(event) => setDate(event.target.value)}
          />
        </label>
        <label className="request-check">
          <input
            type="checkbox"
            checked={later}
            onChange={(event) => setLater(event.target.checked)}
          />
          Schedule later
        </label>
        <label className="field">
          <span className="field-label">Start time</span>
          <input
            className="field-control"
            type="time"
            value={startTime}
            disabled={later}
            onChange={(event) => setStartTime(event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Duration (minutes)</span>
          <input
            className="field-control"
            type="number"
            min={15}
            value={duration}
            disabled={later}
            onChange={(event) => setDuration(Number(event.target.value) || 90)}
          />
        </label>
        <label className="field">
          <span className="field-label">Crew</span>
          <select
            className="field-control"
            value={crewId}
            onChange={(event) => setCrewId(event.target.value)}
          >
            <option value="">Unassigned</option>
            {team.crews.map((crew) => (
              <option key={crew.id} value={crew.id}>
                {crew.name}
              </option>
            ))}
          </select>
        </label>
        {error ? <p className="form-error">{error}</p> : null}
        <div className="form-actions">
          <button type="button" className="btn btn-primary" onClick={save}>
            Save request
          </button>
          <Link href={`/requests/${request.id}`} className="btn btn-ghost">
            Cancel
          </Link>
        </div>
      </section>
    </div>
  );
}
