"use client";

import {
  siteAccessSummary,
  siteAddress,
  siteKindLabel,
  siteTitle,
  type Site,
} from "@/lib/customers";

type Props = {
  sites: Site[];
  selectedId: string | null;
  onSelect: (siteId: string) => void;
  emptyMessage?: string;
};

/** Dense multi-site picker for Visit / Schedule wizards. */
export function SitePickerList({
  sites,
  selectedId,
  onSelect,
  emptyMessage = "This customer has no sites yet.",
}: Props) {
  if (sites.length === 0) {
    return <p className="form-error">{emptyMessage}</p>;
  }

  return (
    <ul className="wizard-pick-list site-pick-list">
      {sites.map((site) => {
        const access = siteAccessSummary(site);
        return (
          <li key={site.id}>
            <button
              type="button"
              className={`wizard-pick site-pick${selectedId === site.id ? " is-selected" : ""}`}
              onClick={() => onSelect(site.id)}
            >
              <span className="site-pick-top">
                <strong>{siteTitle(site)}</strong>
                <span className="site-pick-badges">
                  {site.isPrimary ? (
                    <span className="badge">Primary</span>
                  ) : null}
                  {site.isBilling ? (
                    <span className="badge badge-billing">Billing</span>
                  ) : null}
                  <span className="badge badge-kind">
                    {siteKindLabel(site.kind)}
                  </span>
                </span>
              </span>
              <span>{siteAddress(site)}</span>
              {access ? (
                <span className="site-pick-access">{access}</span>
              ) : null}
            </button>
          </li>
        );
      })}
    </ul>
  );
}
