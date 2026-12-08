# How recurring visits are scheduled

> Recurring services pre-schedule their whole chain of future visits

## The whole schedule, planned up front

When you create a **recurring** service (weekly, bi-weekly, monthly, every 2 months, quarterly, every 6 months, or a custom cadence like every 10 days), Jobsflow doesn't just book the next visit — it pre-schedules the **entire chain of future appointments** at once. Every visit from your start date through the end date appears on the calendar immediately, so customers and crews can see exactly what's coming.

![A recurring service with its full chain of future visits](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/01-chain-created.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=b372f39f435d610d8f843ba575c15ba9)

* If you set an **End Date** when creating the job, visits run up to that date.
* If you leave the End Date blank, the chain runs for **one year** from the start date.
* **One-time services** get a single appointment on the start date — there's no chain.

This means you don't have to remember to book the next visit after every job. The schedule is already in place, and you manage the exceptions (a cancellation here, a reschedule there) as they come up.

### Jobs that start without a date

A recurring job can exist with no start date at all — most often one created by [accepting a quote whose services had no dates on them](/help/customers/managing-quotes#accepting-a-quote-with-no-dates-on-it). There's nothing on the calendar yet, so the job waits in **Needs scheduling** on [Home](/help/getting-started/homebase#needs-scheduling).

Booking its **first** visit is what starts the clock. Open the job and tap **Schedule a visit**, then pick the day and time.

![Booking the first visit on a job that has no start date](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/first-visit-undated-job/01-schedule-modal.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=80f076f0910277e6ba6cbfd96d9d11c4)

That one booking anchors the whole schedule: the date you chose becomes the job's start date, and the rest of the chain is generated from it on the job's own cadence, right out to the one-year horizon. You book one visit and get the full year.

![The Future Appointments tab filled in after the first visit was booked](https://mintcdn.com/lawnstarter/oz-up9rDeoGoKI6t/images/proflow/first-visit-undated-job/02-future-schedule-filled.png?fit=max&auto=format&n=oz-up9rDeoGoKI6t&q=85&s=4f0cfe1d2f632ddc23b8d7727f76c562)

## Recent Activity and Future Appointments

On the service details page, the **Appointment History** section splits appointments across two tabs so the long visit chain stays easy to scan:

* **Recent Activity** — what just happened: completed, rescheduled, and cancelled visits, plus the next upcoming visit pinned at the top under an **Upcoming visit** label. This is the tab you land on.
* **Future Appointments** — every upcoming scheduled visit, soonest first.

![Recent Activity tab with the next visit pinned at the top](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/recent-future-tabs/01-default-recent-tab.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=7bf352e46cc069e7077daa097cc606b8)

Tap **Future Appointments** to see the rest of the chain.

![Future Appointments tab listing the upcoming visits](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/recent-future-tabs/02-future-tab.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=f5f089d17b325e4905dd41edbbac9cf8)

Each tab shows a few visits at a time with a **Show more** link to reveal the rest.

![Future Appointments tab expanded with Show more](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/recent-future-tabs/03-future-tab-expanded.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=93934fecf001c937aee64843194bbf9f)

If there's nothing to show, the tab says so plainly — **No recent activity yet.** on Recent Activity, or **No upcoming visits scheduled.** on Future Appointments.

## Changing the schedule rebuilds the chain

When you edit a recurring service's schedule from the **Change Schedule** modal, Jobsflow keeps the future chain in sync with your changes:

**1. Open Change Schedule**

On the service details page, tap the **→** button in the top-right of the **Service plan** section.

![Change Schedule modal open](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/02-edit-schedule-modal-opened.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=9429c65cc1f8d9459726663951885b68)

**2. Edit the schedule fields**

You can change the **Service Name**, **Description**, **Start Date**, **End Date**, and **Service Frequency**.

![The Change Schedule window on a recurring service](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/10-edit-schedule-modal.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=ca5f0f4916fb1893d60d04abffb896c9)

**Service Frequency** offers the usual presets plus **Custom**. Pick **Custom** and a **Days between visits** box appears — type any number from 1 to 365 and the chain is rebuilt on that cadence. See [Custom frequencies](/help/customers/managing-services#custom-frequencies).

![The Days between visits box revealed by picking Custom](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw2579-custom-frequency/01-change-schedule-custom-revealed.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=42542d091c10f55841b1d36996a650c2)

If you change the **Start Date** or **Service Frequency**, a warning appears letting you know the future visits will be rebuilt.

![Warning shown when the change will rebuild visits](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/03-interval-changed-rebuild-warning.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=739588c36f6bfc75a97820b21de60bf4)

**3. Save**

Tap **Save**. Jobsflow reshapes the chain and shows a green confirmation of how many visits changed. The job page updates straight away. If nothing was changed, you'll see *No changes to save.* instead.

![Confirmation after the chain is rebuilt](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/04-after-rebuild-toast.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=ad1438fae7ca1fbaf96c724b01a73a3b)

If the change can't be applied, nothing on the calendar changes and you're told why instead of seeing a confirmation. For a job that is finished, ended or cancelled, the window stays open and a red line under **Service Frequency** explains it and how to start the job again. See [If the schedule can't be saved](/help/customers/managing-services#if-the-schedule-cant-be-saved).

How the chain is reshaped depends on what you changed:

* **Start date or frequency changed** (or the chosen days) — future scheduled visits are rebuilt on the new cadence. Visits you've already started work on, moved, added by hand, or pinned are kept (see below).
* **End date pushed out (or cleared)** — Jobsflow fills in the additional visits up to the new horizon.
* **End date pulled in** — visits scheduled past the new end date are removed, unless work has already started on them.

![The service page after the chain was rebuilt on a new frequency](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/future-visits-lifecycle/11-schedule-updated.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=383df69d670fd16ef8cdc25e063df6c6)

> [!WARNING]
>
> Rebuilding the chain only ever touches **upcoming scheduled visits**. Completed, rescheduled, and cancelled visits are part of your history and are never changed or deleted.

### Visits you've already started are kept

An upcoming visit that already has work on it stays put when you change the schedule, even though it's still marked scheduled. That covers a visit where someone has:

* started the timer
* saved a checklist answer or photo
* typed into the notes pad
* added a note
* added a charge or a discount to that one visit

The visit keeps its date and everything on it, and Jobsflow doesn't put a blank copy on the same day. For example, if your crew started Thursday's visit and saved before photos, then you switch the job from weekly to every two weeks, Thursday's visit and its photos are still there. The rest of the chain is rebuilt around it. The same holds when you pull the end date in: a started visit past the new end date stays on the calendar.

### Visits you moved, added or pinned are kept

A rebuild also leaves alone the upcoming visits you arranged yourself:

* **Moved** — a visit you moved to another day with **Reschedule** stays on its new day, and Jobsflow doesn't book a fresh visit on the day it came from.
* **Added** — a visit you booked by hand (for example with **Schedule a visit** or from Dispatch) stays.
* **Pinned** — a visit you pinned on its own (**Just this one**) keeps its date and time. On a job where you chose **Pin every …**, the whole chain is rebuilt and the new visits come back pinned at the same time.

The rest of the chain is rebuilt around them, and their dates aren't booked twice.

If you don't want a kept visit any more, [cancel it](/help/routes/cancelling-visits) or [reschedule it](/help/scheduling/rescheduling-jobs) yourself.

![A completed past visit survives a schedule rebuild](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule-invariant/02-after-rebuild-completed-survives.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=80ff545b1643b2d338d3e04a36a00442)

## When a recurring job reaches its End Date

This is rolling out gradually. Where it has reached your account, the End Date field on the job's schedule reads *The job closes after this day.*, and a recurring job with an End Date closes by itself once that day ends in your business's time zone. For example, a weekly mowing job with an End Date of Nov 15 closes overnight after Nov 15:

* It reads **Completed** and stops billing — a monthly plan isn't charged for months after its End Date.
* Visits booked after the End Date that nobody has started are cancelled.
* Visits on or before the End Date, and any visit someone already worked on, are kept.

One-time jobs and [LawnStarter marketplace jobs](/help/marketplace/marketplace-jobs) never close this way. A recurring job with no End Date keeps running.

### Reopening a recurring job that closed at its End Date

* **Set a later End Date, or clear it**, through **Change Schedule**. The job reopens and books its visits again from **today** on — the days it sat closed are never booked as overdue visits.
* **Schedule a visit** after the End Date. The job reopens and the visit's day becomes the new End Date.

Billing days that passed while the job was closed aren't charged.

## Working through the visit chain

Because the whole chain already exists, the everyday actions you take on a single visit behave a little differently than booking one at a time.

### Completing a visit

The completion form shows a **Next visit** line naming the date already on the calendar, so you finish the job and move on — there's no extra step asking you to book the next one. See [Completing appointments](/help/routes/completing-jobs).

![Completion form confirming the next visit is already booked](https://mintcdn.com/lawnstarter/03lLSqEyWQq-l_-q/images/proflow/future-visits-lifecycle/02-complete-next-visit-callout.png?fit=max&auto=format&n=03lLSqEyWQq-l_-q&q=85&s=8e464138a562815dddf449992dc2efb8)

The finished visit carries a **Completed** pill, and the [send-report step](/help/routes/sending-service-reports) opens straight after so you can tell the customer what you did. Nothing else in the chain moves — the next visit is still on the calendar for its own day.

![The send-report step opening over the completed visit](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/future-visits-lifecycle/03-completed.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=8072a5b4789f8bdc110f103374a24eb1)

### Calling off one visit

Open the visit, tap **⋯ More**, and the **Cancel this visit** row names the next visit in the chain before you tap it — *Just this one — Fri, Aug 28. Your next visit is scheduled for Fri, Sep 4.*

![The Cancel this visit row naming the next visit in the chain](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/04-cancel-this-visit-row.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=ab4761b80c25079b4c870095579d82a7)

Confirm in the sheet that slides up. If the visit has charges or notes of its own, the sheet first offers to **move them to the next visit** so nothing is lost. See [Cancelling a visit](/help/routes/cancelling-visits).

![The Cancel this visit sheet on a visit in the chain](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/08-cancel-appointment-modal.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=30bebf7f691d3c1c8ed48aac12b42363)

> [!WARNING]
>
> Cancelling a visit can't be undone — it's permanently marked cancelled. If you just need it on a different day, [reschedule](#rescheduling-a-visit) it instead.

The visit now carries a **Cancelled** pill, with **Why it was cancelled** and a **History** line beneath it on the **Visit** tab. The rest of the chain is untouched — the next visit stays scheduled for its own day.

![A visit in the chain after it was cancelled](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/05-visit-cancelled.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=392e544599ac005491578f90a4375f82)

![A cancelled visit showing why it was cancelled](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/future-visits-lifecycle/09-appointment-cancelled.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=73c48ca08f7d150475f85a8cabb36625)

### Rescheduling a visit

Rescheduling moves that **one** visit to a new date — the rest of the chain stays exactly where it is. The original visit is kept as history and marked **Rescheduled**. See [Rescheduling jobs](/help/scheduling/rescheduling-jobs).

![Reschedule Appointment window on a visit in the chain](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/06-reschedule-modal.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=fe2158bbc45837eaa95f6207f3da1b4e)

After it saves, the service page confirms *Appointment rescheduled* and offers a **Send Reschedule Confirmation** button so you can let the customer know the new date.

![Confirmation after rescheduling a visit in the chain](https://mintcdn.com/lawnstarter/PVuRLzoq5B2jBG0j/images/proflow/future-visits-lifecycle/07-rescheduled.png?fit=max&auto=format&n=PVuRLzoq5B2jBG0j&q=85&s=2faca714ae2c714e409b90c5103b217a)

### Assigning a crew

You can assign a crew to just one visit or to every future visit at once. See [Assign or change the crew](/help/scheduling/creating-appointments#assign-or-change-the-crew).

### Cancelling the whole job

**Cancel job** — the last row of the visit's **⋯ More** sheet, in red — ends the job and cancels every upcoming visit in the chain at once. Past completed visits and their invoices are untouched. See [Cancel job](/help/customers/managing-services#cancel-job).

![The Cancel job window opened from a visit in the chain](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/future-visits-lifecycle/12-cancel-service-modal.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=0b97ea531cf811c097690d93500d8145)

Confirming shows *Service cancelled.* and the service plan drops its scheduled date — the chain is gone.

![Confirmation after cancelling the whole service](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/future-visits-lifecycle/13-service-cancelled.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=252e2c90faec8dcb1cfeed434fdd60d0)

> [!NOTE]
>
> **Marketplace services don't work this way.** A service that came from a connected marketplace has its recurrence set by the marketplace, so Jobsflow never builds a chain for it — each visit arrives as the marketplace schedules it. The **Change Schedule** control isn't available on those services either. See [Marketplace customers](/help/marketplace/marketplace-customers#the-service-page).

## Next steps

* [Creating jobs](/help/getting-started/creating-jobs) — set the start and end dates that drive the chain
* [Managing customer services](/help/customers/managing-services) — edit pricing, schedule, and cancel services
* [Completing appointments](/help/routes/completing-jobs) — mark visits done as you work through the chain
