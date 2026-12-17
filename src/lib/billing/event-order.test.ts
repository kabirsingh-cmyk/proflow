import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  billingEventIsStale,
  canceledBlocksBillingUpdate,
  decideBillingEvent,
} from "./event-order.ts";

describe("billing event order", () => {
  it("ignores an event older than the stored last_event_at", () => {
    assert.equal(
      billingEventIsStale(
        "2026-12-17T21:00:00.000Z",
        Math.floor(Date.parse("2026-12-17T20:00:00.000Z") / 1000),
      ),
      true,
    );
    assert.equal(
      decideBillingEvent({
        lastEventAt: "2026-12-17T21:10:00.000Z",
        eventCreated: Math.floor(Date.parse("2026-12-17T21:00:00.000Z") / 1000),
        existingStatus: "canceled",
        existingSubscriptionId: "sub_old",
        incomingSubscriptionId: "sub_old",
        incomingStatus: "active",
      }),
      "stale",
    );
  });

  it("does not let a deleted subscription come back from a later updated event", () => {
    assert.equal(
      canceledBlocksBillingUpdate({
        existingStatus: "canceled",
        existingSubscriptionId: "sub_old",
        incomingSubscriptionId: "sub_old",
        incomingStatus: "active",
      }),
      true,
    );
    assert.equal(
      decideBillingEvent({
        lastEventAt: "2026-12-17T21:00:00.000Z",
        eventCreated: Math.floor(Date.parse("2026-12-17T21:05:00.000Z") / 1000),
        existingStatus: "canceled",
        existingSubscriptionId: "sub_old",
        incomingSubscriptionId: "sub_old",
        incomingStatus: "active",
      }),
      "canceled",
    );
  });

  it("ignores a late invoice.paid after the subscription was canceled", () => {
    assert.equal(
      decideBillingEvent({
        lastEventAt: "2026-12-17T21:00:00.000Z",
        eventCreated: Math.floor(Date.parse("2026-12-17T21:06:00.000Z") / 1000),
        existingStatus: "canceled",
        existingSubscriptionId: "sub_old",
        incomingSubscriptionId: "sub_old",
        incomingStatus: "active",
      }),
      "canceled",
    );
  });

  it("allows a new subscription id after cancel", () => {
    assert.equal(
      decideBillingEvent({
        existingStatus: "canceled",
        existingSubscriptionId: "sub_old",
        incomingSubscriptionId: "sub_new",
        incomingStatus: "trialing",
      }),
      "apply",
    );
  });
});
