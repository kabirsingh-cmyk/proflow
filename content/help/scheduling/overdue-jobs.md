# Overdue jobs

> Identify and resolve jobs that are past their scheduled date

## What are overdue jobs?

An overdue job is a visit that's still sitting there **scheduled** after its day is over — never completed, cancelled or rescheduled. This can happen when a crew couldn't make it, a customer cancelled last-minute, or an appointment was created but never resolved.

Jobsflow flags these automatically so nothing slips through the cracks.

> [!NOTE]
>
> A visit turns overdue at **9:00 PM on its own date** by default, in your business's timezone. Before that it reads **Today** however late the hour — an evening job isn't a problem until the evening is over. You can change the time — anywhere from noon to **Midnight** (the end of the visit's day) — under **Mark visits Overdue at** in [Scheduling settings](/help/getting-started/settings#mark-visits-overdue-at). The same rule is used everywhere: the badge on a card, the pill on the visit page, and the count on Home all flip at the same moment, so a visit is never overdue in one view and fine in another.

### When a visit turns overdue

Here's the same visit, booked for today, at noon and again at 9:30 PM with the default 9:00 PM setting. At noon the pill reads **Today**; after 9:00 PM it reads **Overdue**, and Home counts it under **Overdue Jobs** at the same moment.

![A visit booked for today reads Today at noon](https://mintcdn.com/lawnstarter/mDki0a3CVesCs36a/images/proflow/visit-page/overdue-rule/01-booked-today-at-noon.png?fit=max&auto=format&n=mDki0a3CVesCs36a&q=85&s=bc6cc098b73dd90206445c88aee1ce0e)

![The same visit reads Overdue at 9:30 PM](https://mintcdn.com/lawnstarter/mDki0a3CVesCs36a/images/proflow/visit-page/overdue-rule/02-booked-today-at-nine-thirty-pm.png?fit=max&auto=format&n=mDki0a3CVesCs36a&q=85&s=cc03785d47450afc671d508497c9c084)

![Home counts it under Overdue Jobs at 9:30 PM](https://mintcdn.com/lawnstarter/kggmVgj69XxQmnz6/images/proflow/visit-page/overdue-rule/03-dashboard-overdue-card-at-nine-thirty-pm.png?fit=max&auto=format&n=kggmVgj69XxQmnz6&q=85&s=d74ed41c64388324ce3f8b339fbd3425)

If your business is set to **Midnight**, a visit booked for today still reads **Today** at 11:30 PM. It only turns overdue once its day is over.

![With Midnight set, today's visit still reads Today at 11:30 PM](https://mintcdn.com/lawnstarter/mDki0a3CVesCs36a/images/proflow/visit-page/overdue-rule/04-midnight-team-booked-today-at-eleven-thirty-pm.png?fit=max&auto=format&n=mDki0a3CVesCs36a&q=85&s=aa72ba72f5471486fbf6829933202f91)

![Yesterday's unfinished visit reads Overdue just after midnight](https://mintcdn.com/lawnstarter/mDki0a3CVesCs36a/images/proflow/visit-page/overdue-rule/05-midnight-team-booked-yesterday-at-half-past-midnight.png?fit=max&auto=format&n=mDki0a3CVesCs36a&q=85&s=de4f6c7160ed3b15c1beaaf87be8eb85)

## Finding overdue jobs

When you have overdue appointments, an **Overdue Jobs** action item appears in the **Action needed** section on Home. The count shows exactly how many appointments need attention.

![Dashboard action card showing overdue jobs count](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/01-dashboard-action-card.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=d72759cbb9c76932f58ab22b49e2f89b)

Tap **Overdue Jobs** to open the full list.

## The Overdue Jobs list

The Overdue Jobs page shows all past-due appointments sorted oldest-first, so the most urgent items appear at the top.

![Overdue jobs list](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/02-overdue-jobs-list.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=712f8d5af1b497d1c8a7a12d71371e22)

Each card shows:

* Service name
* Customer name
* Property address
* Original scheduled date
* Assigned crew (when your team has more than one crew) — color-coded with a truck icon, or an amber "Not assigned to a crew yet" warning if no crew has been picked
* A **marketplace brand mark** next to the status badge if the job came from a connected marketplace — the same small logo you see on the calendar and your daily route. See [Marketplace jobs](/help/marketplace/marketplace-jobs)

![Overdue card showing the crew row for multi-crew teams](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/03-crew-row-multi-crew.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=77fe8a72a67ece48ea12f80ee8afd225)

> [!NOTE]
>
> The crew row only appears on overdue cards when your team has more than one crew. If you run a single crew, the assignment is implicit and the row is hidden to reduce clutter.

> [!NOTE]
>
> **Marketplace visits that were already dealt with don't show up here.** A visit that the marketplace completed, cancelled, or moved to another day is finished as far as this list is concerned, so it never sits in Overdue Jobs waiting on you — even though its original date has passed. See [After a visit is rescheduled in the marketplace app](/help/marketplace/marketplace-jobs#after-a-visit-is-rescheduled-in-the-marketplace-app).

### Searching

Use the search bar at the top to filter by service name, customer name, or address.

### Load more

If you have many overdue jobs, the list loads 20 at a time. Scroll to the bottom and the next batch loads automatically.

## Resolving an overdue job

Tap any card to open [the visit page](/help/routes/visit-page).

![The visit page opened from the overdue list](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/03-appointment-detail.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=8b8f54c654db29d1584b7aba12ae9c42)

From there you can:

* **Assign a crew** — tap the crew row on the header card to pick a crew for an unassigned visit, or swap to a different one. (The row only appears when your business has more than one crew.) See [Assign or change the crew](/help/scheduling/creating-appointments#assign-or-change-the-crew).
* **Complete the visit** — if the work was actually done, work it as normal. See [Completing a visit](/help/routes/completing-jobs).
* **Reschedule** — put it on a new date. See [Rescheduling appointments](/help/scheduling/rescheduling-jobs).
* **Cancel this visit** — call it off if the work won't happen.

### Cancelling an overdue visit

**1. Open the visit**

Tap the job from the overdue list to open its visit page.

![Overdue list before cancelling a visit](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/04-overdue-list-before-cancel.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=80c12d872800cb93bf675445ac58c90a)

**2. Tap ⋯ More → Cancel this visit**

The **⋯ More** sheet holds **Cancel this visit**, with a line underneath naming this visit's date and the next visit's date.

![The More sheet on an overdue visit](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/08-visit-more-sheet.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=2e8d0beffc98de101a09e7615399c0fc)

**3. Confirm**

A sheet slides up headed **Cancel this visit?**. If the visit has charges or notes of its own and another visit is scheduled, it asks whether to move them forward first.

![The Cancel this visit sheet](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/09-cancel-visit-form.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=9d703764fc7422a3033d4de43abc7ec5)

**4. Done**

The visit is marked **Cancelled** and drops off the overdue list.

![The cancelled visit](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/10-cancelled-visit.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=04fa9f85698bc1bdd25649721914f5ba)

> [!NOTE]
>
> Cancelling this way only ends **this one visit** — the rest of the job's schedule stands. To end the whole job, use **Cancel job** at the bottom of the same sheet. See [Cancelling a visit](/help/routes/cancelling-visits).

After you resolve a job the list updates itself. Once every overdue job is dealt with, the list shows an empty state and the **Overdue Jobs** action item disappears from Home.

![Empty overdue list after resolving all items](https://mintcdn.com/lawnstarter/kZUrzLuIlwcxrsq9/images/proflow/overdue-jobs/11-overdue-list-empty-after-cancel.png?fit=max&auto=format&n=kZUrzLuIlwcxrsq9&q=85&s=208c7135ab4a9b6c88aa26b0bcb31492)

![Home with no overdue jobs](https://mintcdn.com/lawnstarter/spPCdKXsRPGSY43b/images/proflow/overdue-jobs/08-no-overdue-jobs.png?fit=max&auto=format&n=spPCdKXsRPGSY43b&q=85&s=f85816c02e06e0a6f8c0027b40e3a89e)

## Tips for staying on top of overdue jobs

* **Check Home daily** — The Action needed section is the fastest way to spot overdue jobs before they pile up
* **Reschedule promptly** — Rescheduling keeps the job active and ensures customers get the service they've signed up for
* **Cancel when appropriate** — If a customer cancelled verbally, record the cancellation in Jobsflow to keep your schedule accurate
* **Use the search** — If you have a long list, search by customer name to quickly find a specific job

## Next steps

* [Rescheduling jobs](/help/scheduling/rescheduling-jobs) — How to reschedule an appointment to a new date
* [Completing jobs](/help/routes/completing-jobs) — Mark appointments as done to clear them from the list
* [Home](/help/getting-started/homebase) — Your daily command center for field work
