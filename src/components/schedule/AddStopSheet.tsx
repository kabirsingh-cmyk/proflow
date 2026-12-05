"use client";

import { useState } from "react";
import { AddressAutocomplete } from "@/components/places/AddressAutocomplete";
import type { ResolvedAddress } from "@/lib/google/places";
import { createNonServiceStop } from "@/lib/schedule";

type Props = {
  date: string;
  crewId: string | null;
  onClose: () => void;
};

export function AddStopSheet({ date, crewId, onClose }: Props) {
  const [title, setTitle] = useState("Lunch Break");
  const [address, setAddress] = useState("");
  const [lat, setLat] = useState<number | null>(null);
  const [lng, setLng] = useState<number | null>(null);
  const [duration, setDuration] = useState(30);
  const [startTime, setStartTime] = useState("12:00");
  const [error, setError] = useState<string | null>(null);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (!title.trim()) {
      setError("Name this stop.");
      return;
    }
    createNonServiceStop({
      title,
      address,
      durationMinutes: duration,
      date,
      startTime,
      crewId,
      lat,
      lng,
    });
    onClose();
  }

  return (
    <div className="modal-backdrop" role="presentation" onClick={onClose}>
      <div
        className="modal-sheet"
        role="dialog"
        aria-labelledby="add-stop-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="modal-head">
          <div>
            <p className="section-kicker">Route</p>
            <h2 id="add-stop-title" className="panel-title">
              Add stop
            </h2>
            <p className="field-hint">
              Add a non-service stop to the route (lunch, dump, yard).
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-tiny" onClick={onClose}>
            Close
          </button>
        </header>

        <form className="modal-form" onSubmit={save}>
          <label className="field">
            <span className="field-label">Name</span>
            <input
              className="field-control"
              value={title}
              placeholder="e.g. Lunch Break"
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <AddressAutocomplete
            label="Address"
            value={address}
            placeholder="Optional — search or type"
            onChange={(next) => {
              setAddress(next);
              setLat(null);
              setLng(null);
            }}
            onResolved={(place: ResolvedAddress) => {
              setAddress(place.formattedAddress || place.line1);
              setLat(place.lat);
              setLng(place.lng);
            }}
          />
          <div className="form-grid-2">
            <label className="field">
              <span className="field-label">Start time</span>
              <input
                type="time"
                className="field-control"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Duration (minutes)</span>
              <input
                type="number"
                min={5}
                className="field-control"
                value={duration}
                onChange={(event) => setDuration(Number(event.target.value) || 30)}
              />
            </label>
          </div>
          {error ? <p className="form-error">{error}</p> : null}
          <div className="panel-actions form-actions">
            <button type="submit" className="btn btn-primary">
              Save
            </button>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
