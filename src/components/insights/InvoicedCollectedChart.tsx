import type { MonthMoney } from "@/lib/dashboard-today";
import { formatMoney } from "@/lib/invoices";

/** Top of the scale: the next round number, so the middle gridline is round too. */
function niceMax(cents: number): number {
  const dollars = Math.max(cents / 100, 1);
  const power = 10 ** Math.floor(Math.log10(dollars));
  const step = [1, 2, 4, 5, 10].find((size) => size * power >= dollars) ?? 10;
  return step * power * 100;
}

function shortMoney(cents: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(cents / 100);
}

function monthName(month: string, style: "short" | "long"): string {
  return new Intl.DateTimeFormat("en-US", {
    month: style,
    ...(style === "long" ? { year: "numeric" as const } : {}),
    timeZone: "UTC",
  }).format(new Date(`${month}-01T00:00:00Z`));
}

export function InvoicedCollectedChart({ months }: { months: MonthMoney[] }) {
  const invoiced = months.reduce((sum, row) => sum + row.invoicedCents, 0);
  const collected = months.reduce((sum, row) => sum + row.collectedCents, 0);
  const max = niceMax(
    Math.max(...months.flatMap((row) => [row.invoicedCents, row.collectedCents])),
  );
  const height = (cents: number) => `${(Math.max(0, cents) / max) * 100}%`;

  return (
    <section className="money-chart" aria-labelledby="money-chart-title">
      <div className="money-chart-head">
        <h2 id="money-chart-title" className="dash-heading">
          Invoiced and collected by month
        </h2>
        <ul className="money-chart-legend">
          <li className="is-invoiced">Invoiced</li>
          <li className="is-collected">Collected</li>
        </ul>
      </div>
      <p className="dash-row-detail">
        Last {months.length} full months, tax included. {formatMoney(invoiced)}{" "}
        invoiced, {formatMoney(collected)} collected.
      </p>
      {invoiced === 0 && collected === 0 ? (
        <p className="dash-empty">Nothing invoiced or collected in these months.</p>
      ) : (
        <>
          <div className="money-chart-plot" aria-hidden="true">
            {[max, max / 2, 0].map((value) => (
              <div
                key={value}
                className="money-chart-grid"
                style={{ bottom: height(value) }}
              >
                <span>{shortMoney(value)}</span>
              </div>
            ))}
            <div className="money-chart-months">
              {months.map((row) => (
                <div key={row.month} className="money-chart-month">
                  <span
                    className="money-chart-bar is-invoiced"
                    style={{ height: height(row.invoicedCents) }}
                  />
                  <span
                    className="money-chart-bar is-collected"
                    style={{ height: height(row.collectedCents) }}
                  />
                  <span className="money-chart-label">
                    {monthName(row.month, "short")}
                  </span>
                  <span className="money-chart-tip">
                    <strong>{monthName(row.month, "long")}</strong>
                    <span>{formatMoney(row.invoicedCents)} invoiced</span>
                    <span>{formatMoney(row.collectedCents)} collected</span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <details className="money-chart-table">
            <summary>Show as a table</summary>
            <table className="ledger-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th className="num">Invoiced</th>
                  <th className="num">Collected</th>
                </tr>
              </thead>
              <tbody>
                {months.map((row) => (
                  <tr key={row.month}>
                    <td>{monthName(row.month, "long")}</td>
                    <td className="num">{formatMoney(row.invoicedCents)}</td>
                    <td className="num">{formatMoney(row.collectedCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </section>
  );
}
