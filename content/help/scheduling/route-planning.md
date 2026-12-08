# Planning routes

> The tools Jobsflow gives you for getting your crews around the day efficiently

## Overview

Route planning keeps driving time and fuel down by putting your stops in a sensible order and spreading the work fairly across your crews. Jobsflow gives you four tools for it — three you drive yourself and one that runs quietly in the background. Every one of them shows you what it would do **before** anything changes.

## The tools

### Reorder stops — you pick the order

Drag a crew's stops into any order you like, from the calendar's **Day** view. Drive times and the day's totals settle as soon as you let go of a card, and the Save button names what you're about to do.

![The Reorder stops panel opened from the Day view](https://mintcdn.com/lawnstarter/dTvcUJ5m83QzbFzR/images/proflow/reorder-route/02-reorder-modal-open.png?fit=max&auto=format&n=dTvcUJ5m83QzbFzR&q=85&s=332f1cae1a50db0fd2edef95c1ab43a8)

Best when you know the neighbourhood better than the map, or you want to start with a particular customer. See [Reordering stops](/help/routes/reordering-routes).

### Optimize route — Jobsflow picks the order

Let Jobsflow work out the shortest order for **one** crew's day. You get a full preview: what it saves, which stops move, and what time the day would finish.

![A proposed route that saves 34 minutes](https://mintcdn.com/lawnstarter/OUMhLIcs46C29dAP/images/proflow/optimize-preview/02-improved-430.png?fit=max&auto=format&n=OUMhLIcs46C29dAP&q=85&s=cc11c508e332e8394dc1bbcec97ea02c)

**Apply optimized route** writes it, **Keep current route** leaves it alone, and you can undo the change until the crew starts working. See [Route optimization](/help/routes/optimizing-routes).

### Rebalance this day — move work between crews

When one crew is buried and another is light, reordering won't help. **Rebalance this day** looks at every crew at once and proposes moving jobs between them, with a per-crew before-and-after and a map of the result.

![The rebalance proposal](https://mintcdn.com/lawnstarter/dTvcUJ5m83QzbFzR/images/proflow/rebalance-day/01-three-jobs-move-430.png?fit=max&auto=format&n=dTvcUJ5m83QzbFzR&q=85&s=6a731738f1fa9c956cdfb333c064d852)

Multi-crew teams only. See [Rebalancing the day](/help/routes/rebalancing-the-day).

### Assign & optimize routes — staff the day and route it in one pass

When a day has jobs with nobody driving to them, Jobsflow can hand them all to the best crews and route them together.

![The Assign & optimize preview](https://mintcdn.com/lawnstarter/FtSdoDFqxjwHekg0/images/proflow/jobs-that-need-a-crew/05-preview-improved-430.png?fit=max&auto=format&n=FtSdoDFqxjwHekg0&q=85&s=2845762ad328b524ee3633e03722ff54)

See [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew#assign-and-optimize-in-one-pass).

### Background optimization — Jobsflow reorders as work changes

Switch **Optimize my routes automatically** on in [Settings → Scheduling](/help/getting-started/settings#optimize-my-routes-automatically) and Jobsflow reorders days in the background as jobs are added or updated. It isn't silent: the next time you open a day it reordered, a message tells you what it did — *"Jobsflow reordered this day — 22 min saved."* — with **Undo** beside it.

## Where the planning starts

You don't have to go looking for any of this. Each morning **Home** puts jobs with no crew and any day that runs past its end time in front of you, and the **Day view** of the schedule shows what optimizing each crew's route would save — each row a tap away from the screen that fixes it. See [Plan your day](/help/scheduling/plan-your-day).

![A saving row on the Day view](https://mintcdn.com/lawnstarter/MMRzBeb9XiDjZUUz/images/proflow/day-view-saving-rows/02-the-saving-figure-430.png?fit=max&auto=format&n=MMRzBeb9XiDjZUUz&q=85&s=c58b3d5612626f3c810da22c0348888a)

## What planning never moves

* A [**pinned**](/help/routes/pinning-visit-times) visit keeps its time. Nothing Jobsflow does — optimizing, rebalancing, assigning or the background pass — moves one.
* A stop a crew is **already working** stays exactly where it is.
* Nothing is proposed **before the crew's start time**, and on a day already underway, never before now.
* Other days are never touched. A recurring job's later visits keep the crew and times they have.

## Requirements

To plan a route for a crew you need:

* A **starting address** on the crew — it's where the drive is measured from. A crew without one can't be routed at all; its card carries an amber warning and Home lists a starting-point setup under [Make it yours](/help/getting-started/homebase#where-your-routes-start). See [Start and end locations](/help/getting-started/adding-crews#start-and-end-locations).
* Property addresses Jobsflow can find on the map.
* At least two stops for that crew on the date.

An **ending address** is optional — leave it blank and the day finishes at the last job.

> [!NOTE]
>
> Setting each crew's **End time** is what lets Jobsflow warn you that a day won't fit. Without one it plans the route happily but never tells you the day runs long. See [Working hours](/help/getting-started/adding-crews#working-hours).

## Drive times you can trust

Every drive time Jobsflow plans with already includes your **drive time buffer**, so the numbers on screen are the numbers it schedules with — nothing is padded twice. Set it in [Settings → Scheduling](/help/getting-started/settings#drive-time-buffer).

![Padded drive times on the reorder panel](https://mintcdn.com/lawnstarter/TFnYsHcbIgB1RFI1/images/proflow/drive-time-buffer/01-padded-badges.png?fit=max&auto=format&n=TFnYsHcbIgB1RFI1&q=85&s=c9e8940b1d919cff1869f8fafc494f3c)

## Which one to use

| You want to… | Use |
| - | - |
| Hand-pick the exact order | [Reorder stops](/help/routes/reordering-routes) |
| Shorten one crew's drive | [Optimize route](/help/routes/optimizing-routes) |
| Even out an overloaded crew | [Rebalance this day](/help/routes/rebalancing-the-day) |
| Get unassigned jobs covered | [Assign & optimize routes](/help/scheduling/jobs-without-assigned-crew#assign-and-optimize-in-one-pass) |
| Stop thinking about it | [Automatic optimization](/help/getting-started/settings#optimize-my-routes-automatically) |
| Keep one visit at a fixed time | [Pin the visit](/help/routes/pinning-visit-times) |

## Next steps

* [Set up your crews](/help/getting-started/adding-crews) with start locations, working hours and an end time
* [Plan your day](/help/scheduling/plan-your-day) — what Home and the Day view tell you each morning
* [Daily crew schedules](/help/routes/daily-crew-schedules) — track the day once it starts
