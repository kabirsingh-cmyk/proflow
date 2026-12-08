# Route optimization

> Let Jobsflow work out the most efficient driving order, then review it before it's applied

## Overview

Jobsflow can work out the most efficient order to visit your stops, saving you time and fuel. It shows up in a few places:

* **Optimize route** — a full preview of a better order for one crew's day. You see exactly what would move and what it saves, then apply it or leave it. This page.
* **Rebalance this day** — the same idea across several crews, moving jobs between them. See [Rebalancing the day](/help/routes/rebalancing-the-day).
* **Assign & optimize routes** — hands out the day's unassigned jobs and routes them in one pass. See [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew#assign-and-optimize-in-one-pass).
* **Background auto-optimization** — Jobsflow quietly reorders days as work is added, and tells you afterwards. See [Background auto-optimization](#background-auto-optimization).
* **Crew and start-time suggestions** — the same engine works out what each crew would cost you in driving when you assign one, and what start time fits the day. See [The Recommended crew](/help/scheduling/creating-appointments#the-recommended-crew-and-what-each-crew-costs-you-in-driving) and [The recommended start time](/help/scheduling/creating-appointments#the-recommended-start-time).

## Opening the Optimize route preview

Two doors lead to the same screen:

* **Schedule → Day view** — the *"Save about 40 min of driving"* row in the **Needs you** card ([Plan your day](/help/scheduling/plan-your-day#on-the-day-view)), whose verb reads **Optimize the route**
* **Schedule → Day view → Reorder stops → Optimize drive**

Either way, the screen opens headed **Optimize route** and starts working.

> [!NOTE]
>
> The **day note** on the Day view — *"This day runs 47 min past 5:00 PM."* with **Reorder** beside it — opens the [Reorder stops](/help/routes/reordering-routes) panel rather than this screen. **Optimize drive** at the top of that panel brings you here.

![Working out a better order](https://mintcdn.com/lawnstarter/d5uiFeBXcKC6ljx5/images/proflow/optimize-preview/01-computing-430.png?fit=max&auto=format&n=d5uiFeBXcKC6ljx5&q=85&s=94b6ff095b1d21fe821f966cb6a2c95d)

> **Working out a better order…**
> Checking the drive between your stops.

You can tap **Cancel** while it's thinking; nothing is written either way.

![Cancelling while Jobsflow is working the route out](https://mintcdn.com/lawnstarter/5qTOT6pe1l_nSOFx/images/proflow/routing-preview/02-cancelled-430.png?fit=max&auto=format&n=5qTOT6pe1l_nSOFx&q=85&s=28b84fc1c4178f796fe5d8426eb9f5ad)

## Reading the proposal

When Jobsflow finds a better order, the screen answers the only question that matters with a number: **Save 34 min of driving**, and underneath, what that costs you in movement — *"6 stops will move. New schedule: 6:30 AM – 2:41 PM."*

![A proposed route that saves 34 minutes](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimize-preview/02-improved-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=2f21a7f947a708ab780e734c05b7ec7b)

Below that is the day, stop by stop, with both sides of every time — what it is now and what it would become. A stop that doesn't move shows one time.

![The stop list in the preview](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/01-list-mixed-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=cf6060f1e63df2e29f0d629806e876c6)

On a computer the same proposal reads the same way, with more room for each row.

![The proposal on a computer](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/12-improved-desktop.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=b00cb5658332988f9ba26c0574204c02)

If the proposed route would still run past the crew's **End time**, the screen says so before you commit: *"New route runs 40 min past 5:00 PM."* A better order isn't always a short enough day. A crew with no **End time** set never gets this line — Jobsflow has no end of day to measure against.

![A proposed route that still runs past the end time](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/13-improved-new-route-runs-past-end-time-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=8931ad1f5b924bc89a711c86811a95eb)

### Pinned stops

Pinned stops keep their times — the preview lists them by name (*"2 stops pinned: David Chen, Ana Ruiz"*) and marks their rows **Pinned** instead of showing a new time.

![A pinned stop holding its time in the proposal](https://mintcdn.com/lawnstarter/3U1Q7ktrY8pmepxr/images/proflow/optimize-preview/07-improved-with-pin-430.png?fit=max&auto=format&n=3U1Q7ktrY8pmepxr&q=85&s=3f3eb24d792a0fc85960fadeeba93ee8)

**Calculate cost of pins** asks Jobsflow to work the day out a second time as if nothing were pinned, then tells you the difference: *"Unpinning them could save another 18 min."*, or *"Unpinning them wouldn't save you anything — they're already on the best route."* It's information only — no pin is touched. See [Pinning a visit's time](/help/routes/pinning-visit-times).

![The cost of the pins, answered](https://mintcdn.com/lawnstarter/zSO28C-dLXwkCR6j/images/proflow/optimize-preview/08-pin-cost-answered-430.png?fit=max&auto=format&n=zSO28C-dLXwkCR6j&q=85&s=c3ff5e7b0d83c65a5f1c1ab379ea4ba7)

## Applying it

Two buttons sit at the bottom:

* **Apply optimized route** — writes the new order and re-times every stop that moved.
* **Keep current route** — closes the screen, changes nothing, and marks the day as reviewed so it isn't offered to you again until the stops on it change.

After applying you get a confirmation: *"Route updated — 34 min saved. Undo before you start your first stop."* with **Undo** beside it.

![The applied confirmation with Undo](https://mintcdn.com/lawnstarter/d5uiFeBXcKC6ljx5/images/proflow/optimize-preview/03-applied-toast-430.png?fit=max&auto=format&n=d5uiFeBXcKC6ljx5&q=85&s=867f22ecb51f404c0251087c49fad711)

### Undoing

**Undo** puts every moved stop back where it was. It stays available until your crew starts the day — once a stop on the day is completed (or the day has passed) it expires. The undo also lives in **⋯ More → Undo the reorder — 34 min saved** on the Day view while it's good, so you don't have to catch the message.

![The route put back](https://mintcdn.com/lawnstarter/d5uiFeBXcKC6ljx5/images/proflow/optimize-preview/04-undone-toast-430.png?fit=max&auto=format&n=d5uiFeBXcKC6ljx5&q=85&s=a4aa1675c5301f9e837bd02ccfbf23bb)

> [!WARNING]
>
> If a stop on the day is **already done**, the preview warns you before you apply: **A stop on this day is already done — This can't be undone.** The route can still be applied; there's just no going back, so the confirmation afterwards carries no Undo.
>
> ![Applying on a day that's already been worked](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimize-preview/05-improved-already-worked-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=4592d438d18b41d60df7e3ea7b096d34)
>
> ![The confirmation on a day that can't be undone](https://mintcdn.com/lawnstarter/oe21a2CvmAkBhp0i/images/proflow/optimize-preview/06-applied-toast-no-undo-430.png?fit=max&auto=format&n=oe21a2CvmAkBhp0i&q=85&s=55ebfd217d655d3275246723e774b2e3)

Undo tells you what it did in every case:

| What it says | What happened |
| - | - |
| **Route put back.** | Every stop went back where it was. |
| **Route put back. 1 stop you moved yourself stayed where you put it.** | You'd moved a stop by hand after applying — Undo leaves your own change alone and restores only the rest. |
| **Nothing to put back — every stop has moved since.** | Every stop has changed since the optimization, so there's nothing left to restore. |
| **Too late to undo — this day's first stop is done, or the day has passed.** | The undo window has closed. |

> [!NOTE]
>
> If you leave the preview open for a while, the worked-out order can go stale — tapping **Apply optimized route** then works the day out again first (*"That preview had gone stale — working out the order again."*) so you never apply yesterday's arithmetic.

## The other answers

Not every day has a better order in it, and Jobsflow says which case you're in rather than showing a blank screen.

| What the screen says | What it means |
| - | - |
| **This is already the best order — nothing to change.** | The stops are as efficient as they get. **Close** marks the day reviewed. |
| **Couldn't work out a better order right now.** *Your day is unchanged.* | The routing service couldn't answer — a bad address, or a temporary problem. **Try again** re-asks. |
| **David Chen at 8:00 AM and Maria Lopez at 8:15 AM can't both happen — they're 22 minutes apart.** | Two pinned times are closer together than the drive between them. Nothing is written; move one pin and re-run. |
| **Can't reorder this day around the stop being worked.** | The day is too tightly booked to rearrange around the job a crew is standing on. |

![Already the best order](https://mintcdn.com/lawnstarter/5qTOT6pe1l_nSOFx/images/proflow/routing-preview/03-settled-already-optimal-430.png?fit=max&auto=format&n=5qTOT6pe1l_nSOFx&q=85&s=ffbca0a03d3c322dcf0bb775269eecb9)

![Nothing could be worked out](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/10-failed-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=080fd230ea38e97b7969ff47bb2c54a6)

### When the crew has no start address

If the crew you're optimizing has no start address saved, the preview doesn't leave you guessing. Beneath *"Couldn't work out a better order right now."* a yellow notice names the crew — *"Yardless Crew has no start address"* — and explains: *"Jobsflow can't build a route for a crew without one. Add a start address on the Crews page, then try again."*

Tap **Open Crews** to go straight to the Crews page, add the address, then come back and tap **Try again**. You can dismiss the notice with the **X** if you'd rather not see it; nothing on your day was changed.

![The optimize preview naming a crew with no start address](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimize-preview/05-failed-no-start-address-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=0efddeabf3778ff0014a4060bebeb5c5)

![The optimize preview after dismissing the notice](https://mintcdn.com/lawnstarter/3U1Q7ktrY8pmepxr/images/proflow/optimize-preview/06-failed-no-start-address-dismissed-430.png?fit=max&auto=format&n=3U1Q7ktrY8pmepxr&q=85&s=6a12992e36fde604f25b25eff86a6ac2)

## A day that's already underway

Optimizing today is different from planning tomorrow, and Jobsflow treats it that way. When a day is underway it works the route out from **where the crew actually is** and **no earlier than right now** — the stop being worked, or the last one completed, is the starting point. No stop is ever proposed at a time that's already gone, and the job your crew is standing on is never moved.

![Optimizing a day that's already underway](https://mintcdn.com/lawnstarter/3U1Q7ktrY8pmepxr/images/proflow/optimize-preview/06-day-underway-anchored-on-now-430.png?fit=max&auto=format&n=3U1Q7ktrY8pmepxr&q=85&s=bad99e6e4081fdef734cac30cdb041b5)

## Background auto-optimization

With **Optimize my routes automatically** switched on in [Settings](/help/getting-started/settings#scheduling), Jobsflow reorders a crew's day in the background as work is added or changed — no action from you.

It doesn't do it silently. The next time you open that day, a message tells you what happened: *"Jobsflow reordered this day — 22 min saved."* — or, on a multi-crew team where work moved, *"Jobsflow reordered this day and moved 2 jobs to Alex — 41 min saved."* — with **Undo** beside it.

![The auto-optimize receipt on the day view](https://mintcdn.com/lawnstarter/b4Ppp7dm93L3MkZA/images/proflow/schedule-today/29-auto-optimize-receipt-toast-430.png?fit=max&auto=format&n=b4Ppp7dm93L3MkZA&q=85&s=d357ec2b38e9bd76594d22baf487b50d)

The background pass only reorders a crew's day when the new order actually **saves** driving. If Jobsflow can't find an order that drives less than the one you already have, it leaves the day exactly as it is — no reorder, no message.

When the background pass places a job that had no crew onto someone's route, adding that stop can mean a little more driving, not less. In that case the message leaves out the time figure and simply reads *"Jobsflow reordered this day and moved 1 job to Alex."* — a minutes-saved figure only appears when time was really saved.

> [!WARNING]
>
> On a team with more than one crew, automatic optimization can move jobs **between** crews to build the most efficient routes. The setting says so when you turn it on.

Pinned stops are never moved by the background pass either.

## What optimization never moves

* A **pinned** stop keeps its time. See [Pinning a visit's time](/help/routes/pinning-visit-times).

* A stop a crew is **already working** stays exactly where it is — the preview marks it held rather than proposing a new time for the job someone is standing on.

  ![A stop being worked, held in the preview](https://mintcdn.com/lawnstarter/3U1Q7ktrY8pmepxr/images/proflow/optimize-preview/05-stop-being-worked-held-430.png?fit=max&auto=format&n=3U1Q7ktrY8pmepxr&q=85&s=6a5621c6950a4d246cea8d19e0bf1a6a)

* A stop is never proposed **before the crew's start time**, and on a day already underway, never before now.

* Nothing is written to **other days**.

## Requirements

Route optimization needs:

* The crew to have a **starting address** saved — it's where the drive is measured from. See [Start and end locations](/help/getting-started/adding-crews#start-and-end-locations).
* Property addresses that Jobsflow can find on the map.
* At least two stops for that crew on the date.

An **ending address** is optional: leave it blank and the day simply finishes at the last job.

A crew with no starting address can't be routed at all. Its card in the Crews list carries an amber line — *"No start address — Jobsflow can't build routes for this crew."* with an **Add a start address** link that opens **Edit crew** right on **Start location** — its page offers **Add start address**, and Home lists a starting-point setup for it under [Make it yours](/help/getting-started/homebase#where-your-routes-start). The Optimize route, Rebalance and Assign & optimize previews also name any crew they couldn't route for this reason, with an **Open Crews** link.

![A crew card with the amber line and its Add a start address link](https://mintcdn.com/lawnstarter/-J2db63K1NAxc0qM/images/proflow/crews/38-card-amber-line-add-a-start-address.png?fit=max&auto=format&n=-J2db63K1NAxc0qM&q=85&s=3eb2dbd3b45cc8827151ef12c7379c20)

## Drive time is padded

Every drive time Jobsflow plans with — in the preview, in the Reorder stops panel, in the crew suggestions — already includes your **drive time buffer**, so the numbers you see are the numbers it schedules with. Set it in [Settings → Scheduling](/help/getting-started/settings#drive-time-buffer).

![Padded drive times on the reorder panel](https://mintcdn.com/lawnstarter/-HZDE8_1iEqoXIAw/images/proflow/drive-time-buffer/01-padded-badges.png?fit=max&auto=format&n=-HZDE8_1iEqoXIAw&q=85&s=8f6e611006dad982db178c91282ccb32)

## Next steps

* [Reorder stops](/help/routes/reordering-routes) — hand-pick the order yourself
* [Rebalance the day](/help/routes/rebalancing-the-day) — move work between crews
* [Plan your day](/help/scheduling/plan-your-day) — where Home and the Day view surface all of this
* [Daily crew schedules](/help/routes/daily-crew-schedules) — track progress once the day starts
* [Ask the Jobsflow assistant](/help/support/contact-support#what-you-can-ask-the-assistant) — on accounts where Support opens the assistant, it can optimize a day's route from the chat
