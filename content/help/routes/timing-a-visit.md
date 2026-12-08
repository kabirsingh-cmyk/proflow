# Timing a visit

> Start, pause and resume the clock so you know how long the work really took

## Overview

Every visit has a clock. Tap **Start visit** when you get to the property, **Pause** when you step away, **Resume** when you're back, and **Complete visit** when you're done. Jobsflow adds up only the time you were actually working, and keeps the result on the visit for good.

You never have to time a visit — a visit completes perfectly well without the clock ever being started. But when you do use it, you get an honest number for how long the job took against what you estimated, which is the quickest way to find out whether your pricing matches your day.

> [!NOTE]
>
> The clock is **yours and your crew's**. Customers never see the timer, the working windows, or how long you took.

## Starting the clock

Open the visit and tap **Start visit** — the solid button on the [action row](/help/routes/visit-page#the-action-row).

![The action row before starting a visit due today](https://mintcdn.com/lawnstarter/NoBySC7weHgPlQRF/images/proflow/visit-action-row/01-before-start-today.png?fit=max&auto=format&n=NoBySC7weHgPlQRF&q=85&s=ba21aae4b6d21764b5b74a4ed53b871e)

The page changes straight away:

* The state pill in the header reads **Working**, and the line underneath it becomes *Started 12:15 PM*
* The timer panel appears under the buttons and starts counting
* The solid button becomes **Complete visit**, with **Pause** as the quiet action underneath
* **Directions** and **Text on my way** move into the **⋯ More** sheet — you're already there, so they stop taking up the top of the screen

![A visit with the clock running](https://mintcdn.com/lawnstarter/_DHSo2r52VuBmo4c/images/proflow/visit-page/06-working.png?fit=max&auto=format&n=_DHSo2r52VuBmo4c&q=85&s=72ebc611f2648421dd2f5a9424616b8e)

![Directions and Text on my way inside the More sheet once the clock is running](https://mintcdn.com/lawnstarter/_DHSo2r52VuBmo4c/images/proflow/visit-clock/02-working-more-sheet.png?fit=max&auto=format&n=_DHSo2r52VuBmo4c&q=85&s=517ba30d6a867e276861f76b66b67229)

> [!NOTE]
>
> You can start a visit whenever you like — including one scheduled for a future day. Jobsflow doesn't stop you working ahead.

## The timer panel

The dark panel under the buttons is the live readout.

![The timer running](https://mintcdn.com/lawnstarter/kUaL2KwEyr3711TY/images/proflow/visit-timer/01-running.png?fit=max&auto=format&n=kUaL2KwEyr3711TY&q=85&s=ffd829f7ae3430470b45b4840310b168)

* **ON SITE** across the top while the clock is counting
* The big number is the working time so far — `12:07` under an hour, `1:07:12` once you pass one
* The line underneath reads *Started at 12:15 PM · estimated 45 min*, so you can see at a glance whether you're ahead of or behind the time you allowed for the job

The number ticks up on its own. You don't need to refresh the page, and leaving the visit and coming back picks up exactly where the clock is.

![The timer past an hour](https://mintcdn.com/lawnstarter/kUaL2KwEyr3711TY/images/proflow/visit-timer/03-long.png?fit=max&auto=format&n=kUaL2KwEyr3711TY&q=85&s=060f37ab1152b36dd85b700343e424c2)

## Pausing and resuming

Tap **Pause** — the quiet action under the main buttons — when you stop working: a supply run, lunch, a phone call, waiting on a gate to be opened.

![The action row while the clock is running](https://mintcdn.com/lawnstarter/NoBySC7weHgPlQRF/images/proflow/visit-action-row/03-working.png?fit=max&auto=format&n=NoBySC7weHgPlQRF&q=85&s=e314d86acbc75a41ccf80a3325c849f3)

The panel turns to **PAUSED**, the number holds where it is, and the caption tells you plainly: *Paused — this time isn't counting.*

![The timer paused](https://mintcdn.com/lawnstarter/kUaL2KwEyr3711TY/images/proflow/visit-timer/02-paused.png?fit=max&auto=format&n=kUaL2KwEyr3711TY&q=85&s=adc15cdcdfadb77228c15c68f3c88b4a)

Tap **Resume** to start counting again.

![The action row while paused](https://mintcdn.com/lawnstarter/NoBySC7weHgPlQRF/images/proflow/visit-action-row/04-paused.png?fit=max&auto=format&n=NoBySC7weHgPlQRF&q=85&s=fae2c56291f7494dc1d16d02816f71bd)

You can pause and resume as many times as the day needs. Each stretch of work is recorded separately, so a visit you came back to twice shows up as two working windows rather than one long block with the break silently included.

> [!NOTE]
>
> Pausing doesn't change the visit's status for anyone else — the job is still yours and still on the day's schedule. It only stops the clock.

## Finishing

Tap **Complete visit** and the clock stops for good. You go straight into the [completion flow](/help/routes/completing-jobs); the elapsed time is stamped on the visit whether you finish the completion form now or come back to it.

If you never started the clock, **Complete visit** works exactly the same way — the visit simply carries no timing, rather than a misleading `0:00`.

## What happened, after the visit

Once the visit is complete, the timer is replaced by a **What happened** block between the header and the buttons. It's a few plain facts:

| Row | What it says |
| - | - |
| **Completed by** | The person who tapped Complete, and the crew — *Callie Gates · My Crew* |
| **On site** | *Arrived 12:15 PM → finished 1:07 PM*, plus *· 2 working windows* if you paused at least once |
| **Took** | *52 min · estimated 45 min* — the working time beside what you'd allowed |
| **Report** | *Not sent yet*, or *Sent Fri, Aug 28* — see [Sending the service report](/help/routes/sending-service-reports) |
| **Charged** | *\$85.00 · Draft invoice* — what the visit billed, with a chevron opening that invoice |

![A completed visit](https://mintcdn.com/lawnstarter/Up322C3IbBpJ38Qa/images/proflow/visit-page/41-completed-unsent-additions.png?fit=max&auto=format&n=Up322C3IbBpJ38Qa&q=85&s=b34ecbd0b1b0f71f339428e17e83c36d)

A row with nothing true to say is left out rather than filled with a dash. A visit you never started shows no **On site** row, and **Took** reads *Not timed · estimated 45 min* — the estimate is still a fact about the job even when nobody timed the work. A visit that billed nothing has no **Charged** row, and a [marketplace visit](/help/marketplace/marketplace-jobs) has neither **Report** nor **Charged**, since the marketplace looks after both.

Under the rows sits the reminder: *Yours and your crew's — never the customer's.*

> [!NOTE]
>
> **Charged** is a money row, so it only shows for roles that can see invoices — **Manager** and up. A crew member reading the same visit sees the other rows and nothing about the bill. See [Roles and permissions](/help/team/roles-and-permissions).

## The History card

At the bottom of the **Visit** tab on a visit that's over — completed, cancelled, or moved to another day — a **History** card lists everything that happened on it, newest first:

* *Started 12:15 PM by Callie*
* *Paused 12:40 PM*
* *Resumed 12:52 PM*
* *Completed 1:07 PM*
* *Report sent 12:58 PM by Callie*, with *— with the invoice* on the end if the bill went with it. Every send gets its own line, so a report you sent twice shows twice
* *Checklist reopened* and *Checklist edited after completion*, if you went back in
* *Rescheduled to Fri, Sep 4 by Callie* — on the visit you moved, not the new one
* *Cancelled by Callie Gates · Wed, Aug 26*

Times are always shown in your business's timezone, so a line reads the same on every phone on the crew.

> [!NOTE]
>
> A visit that was finished before the clock existed has no history to show, so no card appears — you won't see an empty **History** heading.

## If the visit is called off while the clock is running

Sometimes a visit ends without being finished — the customer turns you away at the gate, or the office calls off the work while you're still standing on the lawn. Whatever calls it off, Jobsflow stops the clock for you rather than leaving it counting on a visit nobody is working:

* **Cancel this visit** on the visit you're on — see [Cancelling a visit](/help/routes/cancelling-visits)
* **Cancel job**, which takes this visit down along with the rest of the upcoming ones
* Cancelling an [assessment visit](/help/customers/assessments#cancelling-a-visit)
* A [marketplace visit](/help/marketplace/marketplace-jobs) the marketplace tells Jobsflow is no longer scheduled

The time you'd already worked is kept on the visit — the start, pause and resume lines stay in its [History card](#the-history-card), so a morning spent half-working a job you were then sent away from isn't lost.

What a cancelled visit never gets is a **finish** time. It wasn't completed, so there's no **What happened** block and no **Took** number — and the timer panel drops away with the rest of the working blocks.

## Timing an assessment visit

[Assessment visits](/help/customers/assessments) time the same way. Tap **Start visit**, and the solid button becomes **Mark assessment complete** with **Pause** underneath.

![An assessment visit with the clock running](https://mintcdn.com/lawnstarter/uOx5ORj4NSY0t4WG/images/proflow/assessment-clock/02-working.png?fit=max&auto=format&n=uOx5ORj4NSY0t4WG&q=85&s=78772f30a831922d6bf326a010f2dc8d)

## Timing a marketplace visit

You can run your own clock on a [marketplace visit](/help/marketplace/marketplace-jobs) too — it's your time, so Jobsflow tracks it for you even though the visit itself is completed in the marketplace app.

Once the marketplace tells Jobsflow the visit is no longer scheduled (because it was completed, cancelled or moved), a running clock is stopped automatically so it doesn't keep counting on a job that's already finished — the same as [any other visit that's called off mid-work](#if-the-visit-is-called-off-while-the-clock-is-running).

## Who can use the clock

Starting, pausing and resuming needs the same permission as completing a visit, and only on a visit assigned to a crew you work. If your role can't complete visits, the buttons simply aren't shown — nothing is greyed out. See [Roles and permissions](/help/team/roles-and-permissions).

## Next steps

* [The visit page](/help/routes/visit-page) — everything else on the screen
* [Completing a visit](/help/routes/completing-jobs) — the flow **Complete visit** opens
* [Charges on a visit](/help/routes/visit-charges) — bill for the extra you did
* [Cancelling a visit](/help/routes/cancelling-visits) — when the visit doesn't happen
