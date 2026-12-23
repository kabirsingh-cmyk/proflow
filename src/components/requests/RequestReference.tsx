"use client";

import { useSyncExternalStore } from "react";
import {
  displayName,
  getCustomersSnapshot,
  getServerCustomersSnapshot,
  siteAddress,
  subscribeCustomers,
} from "@/lib/customers";
import {
  getRequest,
  getRequestsSnapshot,
  getServerRequestsSnapshot,
  subscribeRequests,
} from "@/lib/requests";

export function RequestReference({ requestId }: { requestId: string }) {
  useSyncExternalStore(subscribeRequests, getRequestsSnapshot, getServerRequestsSnapshot);
  const customers = useSyncExternalStore(
    subscribeCustomers,
    getCustomersSnapshot,
    getServerCustomersSnapshot,
  );
  const request = getRequest(requestId);
  if (!request) return null;
  const customer = customers.customers.find((item) => item.id === request.customerId);
  const site = customer?.sites.find((item) => item.id === request.siteId);
  return (
    <aside className="request-reference">
      <h2>Request</h2>
      <p className="body-copy">
        Details and availability copy into private notes. They do not copy into line items or anything the customer sees.
      </p>
      <p>
        <strong>{request.title}</strong>
      </p>
      {customer ? <p>{displayName(customer)}</p> : null}
      {site ? <p className="body-copy">{siteAddress(site)}</p> : null}
      {request.details ? <p>{request.details}</p> : null}
      <p className="body-copy">Availability: {request.availability}</p>
    </aside>
  );
}
