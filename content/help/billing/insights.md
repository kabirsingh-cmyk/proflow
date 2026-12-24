# Insights

> How the shop is doing this week or month — completions, invoiced, AR, and what needs a look

## Overview

**Insights** is the owner / office pulse for Jobsflow. It sits on **Dashboard**, below today's pulse, for office roles. The old Insights address opens Dashboard. It answers: how is the shop doing, and what needs attention?

Numbers come from jobs, invoices, and timesheets already in Jobsflow — not a bank feed or live payroll export.

## Pick a period

Use **This week** or **This month** at the top. Each figure compares with the same days of the week or month before, so a Wednesday compares Monday to Wednesday with Monday to Wednesday. The week follows the same pay-week boundaries as the pay period on **Time & expenses**.

**Overview** is the shop pulse. **Job margins** is its own tab, with the same job cost numbers that used to live on Timesheets. The old `/timesheets?tab=jobs` address opens `/?tab=margins` and scrolls to Job margins. Switching between Overview and Job margins keeps Dashboard on screen.

## What you see

* **Jobs completed** — visits marked done in the period, with a daily sparkline
* **Invoiced** — invoices issued in the period, before tax. Drafts don't count until you send them
* **Outstanding AR** — open unpaid invoices right now (not period-scoped)
* **Board mix** — done / live / scheduled visits dated in the period, plus unassigned callouts
* **Attention** — AR aging buckets and overdue/open invoices; jobs to watch (unassigned, live, high priority)
* **Breakdowns** — crew hours, top customers invoiced, completed by service
* **Margin & utilization** — blended job margin from costing, and crew hours vs a 40h/week capacity convention. Open the **Job margins** tab for each job’s billable, labor, parts, receipts, and margin

## Drill into the lists

Tap a metric, board row, aging bucket, or attention line to open the **Jobs** list or **Invoices** with the filters already applied. Those lists show a **From Dashboard** banner so you can clear the filters and return to Dashboard.

| From Insights | Lands on |
| - | - |
| Jobs completed | Jobs · done · period dates |
| Invoiced | Invoices · unpaid and paid · issued in period |
| Outstanding AR / Unpaid | Invoices · unpaid |
| Board Done / Live / Scheduled | Jobs · matching status · period dates |
| Unassigned | Jobs · unassigned · period dates |
| Crew / service rows | Jobs with period (and crew when available) |
| Top customers | Invoices for that customer |

## When a period looks quiet

If completions and invoiced are both zero, Insights still shows the board and open AR so you can act. Empty attention lists mean the board looks covered and AR is clear for now — use **Open jobs** or **Unpaid list** when you want the full index.

## Who can open it

Insights is gated to office+ roles (`nav.insights`). Field techs see Dashboard without this section, and Jobsflow does not load the full Insights rows for them.

## Related

* [Money overview](/help/billing/money-overview) — day-to-day AR and payments
* [Managing invoices](/help/billing/invoices) — find and edit invoices
* [Business reports](/help/billing/business-reports) — older ProBase-style period report copy; Insights is the Jobsflow shop pulse
* [Getting around Jobsflow](/help/getting-started/navigation) — Insights sits on Dashboard
