# Plan your day

> How Home and the Day view tell you what to fix before your crews roll out

## What this is

Before your crews leave, Jobsflow points out what's worth a minute of your time: a job nobody's driving to, a day that runs past the crew's end time, and a route that could be shorter. Each one is a row you can tap to reach the screen that fixes it.

* On [Home](/help/getting-started/homebase#action-needed), the **Action needed** section shows **Jobs with no crew** and any crew whose day runs late.
* On the [Day view](/help/routes/daily-crew-schedules#needs-you) of the schedule, the **Needs you** card shows jobs with no crew and what optimizing each crew's route would save.

![A day that runs late in Action needed on Home](https://mintcdn.com/lawnstarter/bMCDvbC4mZCf-i8o/images/proflow/home-base/page-order-vanpool.png?fit=max&auto=format&n=bMCDvbC4mZCf-i8o&q=85&s=750445aafdbe4484cc20143159a2f4e2)

## Which day Home plans

Home plans **today** until 6:00 PM, then switches to **tomorrow**. The idea is simple: in the morning you're fixing the day you're about to drive, and by the evening you're setting up the next one. You never have to tell it which day you mean. The Day view always works on the day you're looking at.

## On Home

### Jobs with no crew

A count of the jobs on the planned day that nobody is assigned to, with **Assign a crew** underneath. Tap it to open [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew) scoped to that day, where you can hand them out one at a time or let Jobsflow assign and route them all at once.

This row only appears on teams with more than one crew — with a single crew, new work is assigned automatically.

### A day that runs late

*"Monday runs 47 min past 5:00 PM"* — the crew's planned work and driving add up to more than the hours you gave them, with **Adjust Monday's route** underneath. Tap it and Jobsflow opens the fix it thinks will help:

* **Reorder stops** — the work itself fits the crew's hours, so a better order could bring the day back inside them. Opens [Reorder stops](/help/routes/reordering-routes) for that crew.
* **Move work to another crew** — no reordering can make this day fit, so the work needs to go somewhere else. Opens that day on the Schedule; tap **⋯ More → Rebalance this day** to [move jobs between crews](/help/routes/rebalancing-the-day). This is only suggested on teams with more than one crew.

On a team with more than one crew, each row starts with the crew's name and carries its colour dot — *"Alex · Monday runs 47 min past 5:00 PM"*. One problem on two crews is two rows, so you always know who you're fixing. Every crew that runs late gets a row.

A crew with no **End time** saved is never warned — you haven't told Jobsflow when the day is supposed to finish, so it has nothing to measure against. See [Working hours](/help/getting-started/adding-crews#working-hours).

## On the Day view

### Save about 40 min of driving

Open a day on the schedule and, before the day's work starts, the **Needs you** card shows what reordering each crew's route would save — *"Save about 20 min of driving"*, with **Optimize the route** underneath. On a team with more than one crew, the line underneath names the crew. Tap the row and the [Optimize route](/help/routes/optimizing-routes) preview opens for that crew on that day.

![The saving row on the Day view](https://mintcdn.com/lawnstarter/bMCDvbC4mZCf-i8o/images/proflow/day-view-saving-rows/02-the-saving-figure-430.png?fit=max&auto=format&n=bMCDvbC4mZCf-i8o&q=85&s=9eb308b2881447c886e0ff3f986002a0)

Jobsflow doesn't calculate this in advance — it works it out when you open the day. While it's thinking, the row reads *"Working out what optimizing would save…"*.

![The saving row opening the Optimize route preview](https://mintcdn.com/lawnstarter/bMCDvbC4mZCf-i8o/images/proflow/day-view-saving-rows/03-saving-row-opens-the-optimize-preview-430.png?fit=max&auto=format&n=bMCDvbC4mZCf-i8o&q=85&s=76c7070793890410178576275826a053)

If Jobsflow can't work a figure out, the row reads *"Your routes haven't been optimized yet."* and still takes you to the preview. If the route is already the best order, there's nothing to save and no row at all.

A saving row only appears for a crew with at least two stops that day and a starting address saved, and only before work on the day has started.

> [!NOTE]
>
> Once you've applied an optimization — or told Jobsflow to **Keep current route** — that crew's day stops being offered again, until the stops on it change. A day you've already reviewed isn't nagged about.

> [!NOTE]
>
> Crew rows only appear to people whose role lets them plan routes, and only for the crews they're allowed to plan for. See [Roles and permissions](/help/team/roles-and-permissions).

## Next steps

* [Optimize a route](/help/routes/optimizing-routes) — review and apply a better stop order
* [Rebalance the day](/help/routes/rebalancing-the-day) — move work between crews
* [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew) — hand out unassigned work
* [Daily crew schedules](/help/routes/daily-crew-schedules) — the same warnings, on the day itself
