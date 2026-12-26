/** Compact Muse-toned glyphs for the left nav rail (no icon package). */

type Props = {
  name: string;
  className?: string;
};

export function NavGlyph({ name, className = "nav-glyph" }: Props) {
  const common = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.75,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true as const,
  };

  switch (name) {
    case "home":
      return (
        <svg {...common}>
          <path d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1v-9.5Z" />
        </svg>
      );
    case "schedule":
      return (
        <svg {...common}>
          <rect x="3.5" y="5" width="17" height="15" rx="2" />
          <path d="M8 3.5v3M16 3.5v3M3.5 9.5h17" />
        </svg>
      );
    case "dispatch":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="2.25" />
          <path d="M6.2 6.2a8.2 8.2 0 0 1 11.6 0M8.5 8.5a5 5 0 0 1 7 0M4 4a11 11 0 0 1 16 0" />
        </svg>
      );
    case "jobs":
      return (
        <svg {...common}>
          <rect x="3.5" y="7.5" width="17" height="12" rx="2" />
          <path d="M9 7.5V6a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1.5M3.5 12h17" />
        </svg>
      );
    case "sales":
      return (
        <svg {...common}>
          <path d="M4 18V9.5M10 18V6M16 18v-5.5M20 18H3" />
        </svg>
      );
    case "assessments":
      return (
        <svg {...common}>
          <path d="M8 4.5h8a2 2 0 0 1 2 2v13l-3-1.5-3 1.5-3-1.5-3 1.5v-13a2 2 0 0 1 2-2Z" />
          <path d="M9 10h6M9 13.5h4" />
        </svg>
      );
    case "quotes":
      return (
        <svg {...common}>
          <path d="M7 3.5h7.5L19 8v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z" />
          <path d="M14.5 3.5V8H19M9 12h6M9 15.5h4" />
        </svg>
      );
    case "invoices":
      return (
        <svg {...common}>
          <path d="M6.5 3.5h11v17l-2.2-1.4-2.3 1.4-2.3-1.4-2.2 1.4-2 1.4V3.5Z" />
          <path d="M9 9h6M9 12.5h6M9 16h3.5" />
        </svg>
      );
    case "inventory":
      return (
        <svg {...common}>
          <path d="M4 8.5 12 4l8 4.5v7L12 20l-8-4.5v-7Z" />
          <path d="M12 12v8M4 8.5l8 3.5 8-3.5" />
        </svg>
      );
    case "expenses":
      return (
        <svg {...common}>
          <rect x="4" y="5.5" width="16" height="13" rx="2" />
          <path d="M4 10h16M8 14.5h3" />
        </svg>
      );
    case "parts":
      return (
        <svg {...common}>
          <path d="M14.5 4.5 19 9l-3.2 3.2a4.6 4.6 0 0 1-6.5 6.5L5.5 15l4.5-4.5" />
          <path d="M11 8.5 15.5 13" />
        </svg>
      );
    case "checklists":
      return (
        <svg {...common}>
          <path d="M9.5 7.5 11 9l3.5-3.5M9.5 14.5 11 16l3.5-3.5" />
          <path d="M5 4.5h14v15H5z" />
        </svg>
      );
    case "priceBook":
      return (
        <svg {...common}>
          <path d="M5 4.5h11.5a2 2 0 0 1 2 2V19H7a2 2 0 0 0-2 2V4.5Z" />
          <path d="M5 19a2 2 0 0 1 2-2h11.5" />
        </svg>
      );
    case "timesheets":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M12 8v4.5l3 2" />
        </svg>
      );
    case "activity":
      return (
        <svg {...common}>
          <path d="M3.5 12h4l2.5-6 3.5 12 2.5-6h4.5" />
        </svg>
      );
    case "insights":
      return (
        <svg {...common}>
          <path d="M4 18V9.5M9.5 18V6M15 18v-4.5M20.5 18V8" />
        </svg>
      );
    case "customers":
      return (
        <svg {...common}>
          <circle cx="9" cy="8.5" r="2.5" />
          <path d="M3.5 18.5c.4-3 2.6-4.5 5.5-4.5s5.1 1.5 5.5 4.5" />
          <circle cx="16.5" cy="9" r="2" />
          <path d="M14.2 14.2c1.6-.7 3.4-.5 4.8.7" />
        </svg>
      );
    case "team":
      return (
        <svg {...common}>
          <circle cx="8.5" cy="8" r="2.4" />
          <circle cx="15.5" cy="8" r="2.4" />
          <path d="M3.5 18c.5-2.8 2.4-4.2 5-4.2s4.5 1.4 5 4.2M13 13.8c1.1-.5 2.4-.6 3.7.1 1.4.8 2.2 2.2 2.5 4.1" />
        </svg>
      );
    case "portal":
      return (
        <svg {...common}>
          <path d="M5 4.5h9.5v15H5z" />
          <path d="M14.5 8.5H19v11H14.5M11 12.5h.01" />
        </svg>
      );
    case "help":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <path d="M9.8 9.4a2.4 2.4 0 1 1 3.4 2.2c-.7.4-1.2.9-1.2 1.9M12 16.8h.01" />
        </svg>
      );
    case "settings":
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
          <path d="M12 3.5v2.2M12 18.3v2.2M4.8 7.2l1.9 1.1M17.3 15.7l1.9 1.1M4.8 16.8l1.9-1.1M17.3 8.3l1.9-1.1" />
        </svg>
      );
    case "profile":
      return (
        <svg {...common}>
          <circle cx="12" cy="9" r="3" />
          <path d="M5.5 18.5c1-3.2 3.2-4.8 6.5-4.8s5.5 1.6 6.5 4.8" />
        </svg>
      );
    case "logout":
      return (
        <svg {...common}>
          <path d="M10 5.5H6.5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2H10M14 8.5 17.5 12 14 15.5M17.5 12H9" />
        </svg>
      );
    case "pin":
      return (
        <svg {...common}>
          <path d="M9.5 3.5h5l1 5.5 2.5 2.5v1.5H6v-1.5L8.5 9l1-5.5Z" />
          <path d="M12 12.5V20" />
        </svg>
      );
    case "unpin":
      return (
        <svg {...common}>
          <path d="M9.5 3.5h5l1 5.5 2.5 2.5v1.5H6v-1.5L8.5 9l1-5.5Z" />
          <path d="M12 12.5V20M4.5 4.5l15 15" />
        </svg>
      );
    case "chevron":
      return (
        <svg {...common}>
          <path d="M9 7.5 13.5 12 9 16.5" />
        </svg>
      );
    case "search":
      return (
        <svg {...common}>
          <circle cx="11" cy="11" r="6.25" />
          <path d="m16 16 4 4" />
        </svg>
      );
    case "more":
      return (
        <svg {...common}>
          <circle cx="6" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="12" cy="12" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="18" cy="12" r="1.35" fill="currentColor" stroke="none" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="3" />
        </svg>
      );
  }
}

export function glyphForNavItem(item: {
  kind: string;
  href?: string;
  id?: string;
  label: string;
}): string {
  if (item.kind === "action" && item.id === "dispatch") return "dispatch";
  const href = item.href ?? "";
  if (href === "/") return "home";
  if (href.startsWith("/schedule")) return "schedule";
  if (href.startsWith("/jobs?view=list") || href === "/jobs?view=list") return "jobs";
  if (href.startsWith("/jobs")) return "schedule";
  if (href.startsWith("/requests")) return "assessments";
  if (href.startsWith("/payments")) return "invoices";
  if (href.startsWith("/sales")) return "quotes";
  if (href.startsWith("/assessments")) return "assessments";
  if (href.startsWith("/quotes")) return "quotes";
  if (href.startsWith("/invoices")) return "invoices";
  if (href.startsWith("/inventory")) return "inventory";
  if (href.startsWith("/expenses")) return "timesheets";
  if (href === "/time" || href.startsWith("/time/")) return "timesheets";
  if (href.startsWith("/parts-requests")) return "parts";
  if (href.startsWith("/checklists")) return "checklists";
  if (href.startsWith("/price-book")) return "priceBook";
  if (href.startsWith("/timesheets")) return "timesheets";
  if (href.startsWith("/activity")) return "activity";
  if (href.startsWith("/insights")) return "insights";
  if (href.startsWith("/customers")) return "customers";
  if (href.startsWith("/team")) return "team";
  if (href.startsWith("/support/portal") || href.startsWith("/portal"))
    return "portal";
  if (href.startsWith("/help")) return "help";
  if (href.startsWith("/profile")) return "profile";
  return "home";
}
