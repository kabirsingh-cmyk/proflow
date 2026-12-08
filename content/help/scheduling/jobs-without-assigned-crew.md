# Jobs that need a crew

> Find scheduled jobs with no crew picked yet, and hand them out one at a time or all at once

## What this is

Scheduled appointments can sometimes land on your calendar without a crew picked — for example when you reschedule a visit without choosing one, or when an older appointment didn't get assigned for some reason. Jobsflow flags these so they don't sit on the schedule unassigned.

> [!NOTE]
>
> On single-crew teams, brand-new appointments are auto-assigned to your only crew, so this card is usually empty. It appears when an appointment has slipped through without a crew — most commonly on multi-crew teams.

## Finding jobs that need a crew

When jobs on the day you're planning have no crew, a **Jobs with no crew** row appears in the **Action needed** section on Home, with **Assign a crew** underneath and a count of the jobs waiting. See [Plan your day](/help/scheduling/plan-your-day).

![Dashboard action card showing jobs with no crew](https://mintcdn.com/lawnstarter/h4XStQaK_iE1KhlP/images/proflow/unassigned-crew-jobs/01-dashboard-action-card.png?fit=max&auto=format&n=h4XStQaK_iE1KhlP&q=85&s=693a366ac700845dd36119658d2ff5d7)

Tap it to open the list.

The same list is reachable from the **Day** view: when a day has jobs with nobody driving to them, a **Needs you** card sits above the stops — *"2 jobs on this day need a crew"*, with the customers named. Tapping it opens the list for that day, under a **Schedule /** trail, and the back arrow brings you straight back to the day and the crew filter you left — not to Home.

![Jobs that need a crew opened from the day view](https://mintcdn.com/lawnstarter/hkCQvgEzFreTX8kg/images/proflow/unassigned-crew-jobs/06-from-the-day-view-430.png?fit=max&auto=format&n=hkCQvgEzFreTX8kg&q=85&s=fd2cb6e6cdf8b18fc7341c8d7d9a0082)

![Back on the day view afterwards](https://mintcdn.com/lawnstarter/hkCQvgEzFreTX8kg/images/proflow/unassigned-crew-jobs/07-back-on-the-day-view-430.png?fit=max&auto=format&n=hkCQvgEzFreTX8kg&q=85&s=13a6a986de452be4cd1b36a578c42c17)

## The list page

The page comes in two shapes depending on how you got there.

**Scoped to one day** — opened from Home or from the Day view, it lists exactly that day's jobs with no crew. The count is the heading — *"3 jobs need a crew"* — with the date underneath.

![Jobs that need a crew for one day](https://mintcdn.com/lawnstarter/XMZlwCul8SVVJFo3/images/proflow/jobs-that-need-a-crew/01-three-jobs-430.png?fit=max&auto=format&n=XMZlwCul8SVVJFo3&q=85&s=b523d411bc2e60b65258e765c3752b81)

**The fourteen-day list** — opened without a date, it's headed **Jobs without assigned crew** (*"These scheduled jobs aren't assigned to a crew yet"*) and shows scheduled appointments that don't have a crew yet, sorted oldest-first so the most urgent items appear at the top.

![The fourteen-day list of jobs without a crew](https://mintcdn.com/lawnstarter/hkCQvgEzFreTX8kg/images/proflow/unassigned-crew-jobs/02-unassigned-crew-jobs-list.png?fit=max&auto=format&n=hkCQvgEzFreTX8kg&q=85&s=d51e8503ef98829d412bd370486c696f)

Each card shows the customer name, scheduled status, property address, service name, date and time, and an amber **Not assigned to a crew yet** badge. A job that came from a connected marketplace also carries its **marketplace brand mark** next to the status badge, the same as on the calendar and your daily route — marketplace jobs are yours to staff, so they need a crew just like your own work. See [Marketplace jobs](/help/marketplace/marketplace-jobs).

> [!NOTE]
>
> The list focuses on the **next 14 days**. Because recurring services [pre-schedule their whole chain of future visits](/help/scheduling/future-visits), this keeps the list to jobs that need a crew soon rather than flooding it with months of far-future visits. Each service shows only its earliest unassigned visit in the window, so you assign a crew once and move on.

![The list scoped to the next 14 days](https://mintcdn.com/lawnstarter/hkCQvgEzFreTX8kg/images/proflow/unassigned-crew-jobs/05-14-day-window.png?fit=max&auto=format&n=hkCQvgEzFreTX8kg&q=85&s=f06108108808a1e97fe515e31da8d20f)

A recurring service with several unassigned visits appears as a single row — its soonest visit — rather than one row per visit:

![A recurring service showing as one row in the list](https://mintcdn.com/lawnstarter/Y-ciGQFuTL7VWjub/images/proflow/crew-assign-cascade/01-dedup-list-shows-one-row.png?fit=max&auto=format&n=Y-ciGQFuTL7VWjub&q=85&s=150b47b7fc8671a6c25c965def562b2e)

### Searching

Use the search bar at the top to filter by service name, customer name, or address.

### Load more

If you have many unassigned jobs, the list loads 20 at a time. Scroll to the bottom and the next batch loads automatically.

## Assigning a crew from the list

Tap any job card to open the **Assign a crew** sheet right there — no need to navigate to the appointment detail page first.

![The Assign a crew sheet opened from the list](https://mintcdn.com/lawnstarter/XMZlwCul8SVVJFo3/images/proflow/jobs-that-need-a-crew/02-assign-sheet-430.png?fit=max&auto=format&n=XMZlwCul8SVVJFo3&q=85&s=e843175bca3c4edfd1cbf3363baaac78)

The sheet holds one row per crew, and **tapping a row assigns the job** — there's no separate Save step.

**1. Decide how far the assignment reaches**

**Assign to all future service appointments** sits at the top of the sheet. Jobsflow sets it for you based on the job:

* The visit has **no crew yet** — it's on, so the whole recurring chain gets the crew at once.
* The visit **already has a crew** and you're moving it — it's off, and a line explains: *"Moving this visit does not change the crew on its later visits."*

Flip it either way before you tap a crew.

**2. Read the crew rows**

Each row shows the crew's colour dot, its name, and a line describing that crew's day **with this visit added** — for example *"6 jobs · finishes 4:40 PM"*, or *"9 jobs · finishes 5:20 PM — 20 min over working hours"* when it would push the crew past its end time.

![Crew rows with their load lines](https://mintcdn.com/lawnstarter/MKuPAVjdfMPzUTGe/images/proflow/assign-crew/load-lines-moved.png?fit=max&auto=format&n=MKuPAVjdfMPzUTGe&q=85&s=c955d1aed31590c5c12a602a5f1c4b68)

Each row also shows what this visit would add to that crew's driving — *+10m drive time* — and a **Recommended** badge lands on the crew with the smallest number. It's a suggestion you're free to ignore. See [The Recommended crew, and what each crew costs you in driving](/help/scheduling/creating-appointments#the-recommended-crew-and-what-each-crew-costs-you-in-driving).

![The Recommended badge and each crew's drive time](https://mintcdn.com/lawnstarter/MKuPAVjdfMPzUTGe/images/proflow/assign-crew/drive-time-impact-per-crew.png?fit=max&auto=format&n=MKuPAVjdfMPzUTGe&q=85&s=380dd73d5ae35c08045a4a1e575f8acc)

The drive figures take a second or two to work out, and a spinner sits where the service name goes until they land. You don't have to wait — tapping a crew works the whole time.

**3. Tap the crew**

The job is assigned, a **Crew assigned.** confirmation appears, the sheet closes, and the appointment drops off the list.

With **Assign to all future service appointments** left on, the whole recurring service clears at once — the row is gone straight away rather than reappearing with the next visit in the chain:

![The recurring service gone from the list after assigning](https://mintcdn.com/lawnstarter/BDGeRGmQdib_m7pQ/images/proflow/crew-assign-cascade/03-row-cleared-after-cascade.png?fit=max&auto=format&n=BDGeRGmQdib_m7pQ&q=85&s=9db6d7c01636cbfe42ba3db84c7d2632)

Assign one and the list restates itself — *"2 jobs need a crew"* — so you can see what's left.

![The list after assigning one job](https://mintcdn.com/lawnstarter/XMZlwCul8SVVJFo3/images/proflow/jobs-that-need-a-crew/03-two-jobs-430.png?fit=max&auto=format&n=XMZlwCul8SVVJFo3&q=85&s=8679e712070b4a7ed38ba97af058be00)

Once every job has a crew, the list shows an empty state (*"No jobs are missing a crew. You're all set!"*) and the Home row disappears.

![List after assigning a crew to the last unassigned job](https://mintcdn.com/lawnstarter/GRZMcRWaqTOSZH_E/images/proflow/unassigned-crew-jobs/04-list-after-assign.png?fit=max&auto=format&n=GRZMcRWaqTOSZH_E&q=85&s=cb0f6453de537fa2e4c2134aaa3bcd15)

## Assign and optimize in one pass

When the list is scoped to a day, a button sits beneath it: **Assign & optimize routes**.

> Automatically assigns unassigned jobs to the best crew to minimize drive time. Preview changes before saving.
>
> Applies to today's schedule only. Future jobs remain unchanged.

![The Assign & optimize routes button](https://mintcdn.com/lawnstarter/XMZlwCul8SVVJFo3/images/proflow/jobs-that-need-a-crew/04-button-hovered-430.png?fit=max&auto=format&n=XMZlwCul8SVVJFo3&q=85&s=98f621609c99521c15635339b6ef1125)

Tapping it opens a preview headed **Assign & optimize routes**. The heading is the count of jobs that would get a crew — *"2 jobs get a crew"* — and underneath, what it does to the fleet's driving, honestly: *"Adds 10 min of driving. New schedule: 8:00 AM – 4:40 PM."* Picking up extra stops usually costs a little driving; the point is that they get covered at the lowest cost available.

![The Assign & optimize preview](https://mintcdn.com/lawnstarter/OUMhLIcs46C29dAP/images/proflow/jobs-that-need-a-crew/05-preview-improved-430.png?fit=max&auto=format&n=OUMhLIcs46C29dAP&q=85&s=8cb3f1ea01cecac72bdca6bea52a7f5e)

Each job that would get a crew shows the handover on its row — *"● Unassigned → ● Sam"*. Jobs that already have a crew keep it and keep their times.

If taking the extra work would push a crew past its **End time**, the preview says so before you commit — *"New route runs 40 min past 5:00 PM."*

![A crew whose new route would run past its end time](https://mintcdn.com/lawnstarter/OUMhLIcs46C29dAP/images/proflow/optimization-preview/14-assign-new-route-runs-past-end-time-430.png?fit=max&auto=format&n=OUMhLIcs46C29dAP&q=85&s=b3ffc7c7ad2e6e782e795f46c43ea8f5)

If one of your crews has no start address, Jobsflow can't route it, so no job is given to that crew. The preview names it in a yellow notice — *"Jo has no start address"* — with an **Open Crews** link to fix it. The other crews still get their jobs.

![Assign & optimize naming a crew with no start address](https://mintcdn.com/lawnstarter/XMZlwCul8SVVJFo3/images/proflow/optimization-preview/12-assign-crew-left-out-430.png?fit=max&auto=format&n=XMZlwCul8SVVJFo3&q=85&s=4c9b045917dbb7e329b1c55b30fab91e)

* **Assign 2 jobs** writes the change. The confirmation counts what got covered — *"2 jobs assigned. Undo before you start your first stop."*
* **Not now** closes the preview and writes nothing.

![After assigning and optimizing](https://mintcdn.com/lawnstarter/8hJ-ITYs_-C1aOrL/images/proflow/jobs-that-need-a-crew/06-applied-430.png?fit=max&auto=format&n=8hJ-ITYs_-C1aOrL&q=85&s=ef4c5a99cde796ba9d946f8a09ca668f)

> [!WARNING]
>
> If a stop on the day is **already done**, the preview warns you before you commit: **A stop on this day is already done — This can't be undone.** You can still assign; there's just no going back, so the confirmation reads *"2 jobs assigned."* with no **Undo**.

### When there's nothing to assign

The preview says which case you're in rather than showing a blank screen:

| What the screen says | What it means |
| - | - |
| **Every job on this day already has a crew — nothing to assign.** | Somebody staffed the last of them while you were looking. **Close** leaves the day alone. |
| **Your crews' booked stops are too tight to add the unassigned jobs without moving them.** | Your crews' existing stops are booked too closely together to fit the extra work between them. Nothing is written — assign them by hand, or move a booked stop first. |
| **Couldn't work out a better order right now.** *Your day is unchanged.* | The routing service couldn't answer — usually an address it can't place on the map. **Try again** re-asks. |

> [!NOTE]
>
> The button only appears when the list is scoped to a day, your team has more than one crew, there's something to assign, and your role can plan routes. It never touches other days — a recurring job's later visits keep the crew they have.

## Other places to assign a crew

The same **Assign a crew** sheet is reachable from a few other places when you'd rather work appointment-by-appointment:

* **The visit page** — the crew row on the visit's header card opens the sheet, and **⋯ More → Move to another crew** does the same thing. See [Assign or change the crew](/help/scheduling/creating-appointments#assign-or-change-the-crew).
* **The day list** — a stop card with no crew carries an amber line you can tap to assign one without leaving the day.
* **Overdue jobs list** — when your team has more than one crew, overdue cards show the crew row so you can spot unassigned visits at a glance. See [Overdue jobs](/help/scheduling/overdue-jobs).
* **Reschedule modal** — pick or change the crew while you reschedule. See [Rescheduling appointments](/help/scheduling/rescheduling-jobs).
* **Job creation wizard** — pick a crew when scheduling the first appointment. See [Creating jobs](/help/getting-started/creating-jobs).
* **Assessment creation** — pick a crew when scheduling the on-site visit. See [Creating quotes and assessments](/help/customers/creating-quotes).

## Next steps

* [Plan your day](/help/scheduling/plan-your-day) — where Home surfaces this and the rest of the morning's work
* [Adding your crews](/help/getting-started/adding-crews) — Set up multiple crews so appointments can be routed to the right one
* [Overdue jobs](/help/scheduling/overdue-jobs) — Resolve appointments that slipped past their scheduled date
* [Home](/help/getting-started/homebase) — Your daily command center for field work
