# Creating appointments

> Schedule work for your customers

## Overview

Appointments are scheduled work visits for a service. You can create them from the service detail page or from the calendar.

## Create an appointment from a service

**1. Go to the service**

Navigate to **Customers**, click the customer name, click the property address, then click the service name.

**2. Tap Schedule Appointment**

For active jobs that don't have an appointment yet, a **Schedule Appointment** button appears in the top-right of the service page header — on the breadcrumb row on a computer, and beside the **‹** back arrow on a phone.

![Schedule appointment button on service detail](https://mintcdn.com/lawnstarter/gSwx-GkM_6VJ-3at/images/proflow/service-detail-schedule/01-schedule-button.png?fit=max&auto=format&n=gSwx-GkM_6VJ-3at&q=85&s=c678ff562816de1f54f18389f420fd6f)

**3. Fill in the appointment details**

A modal opens with date and time fields:

* Pick the **Date**
* Choose the **Start Time** — the end time is set automatically based on the previous appointment's duration (defaults to 60 minutes if there's no prior appointment)
* Optionally assign a **Crew** — if the service has a prior appointment, the same crew is pre-selected for you. The crew field only appears when you have more than one crew on your team.

If the service already has a scheduled appointment, a warning appears reminding you that the existing appointment stays on the calendar.

![Schedule appointment modal](https://mintcdn.com/lawnstarter/sOyU62GKEmGS26u1/images/proflow/service-detail-schedule/02-schedule-modal.png?fit=max&auto=format&n=sOyU62GKEmGS26u1&q=85&s=9b643392f7054fb74f78fff630a6622b)

**4. Save the appointment**

Click **Schedule** to schedule the visit. The appointment appears in the service's history and on the calendar. The **Schedule Appointment** button is hidden once an upcoming appointment exists.

![Service detail after scheduling](https://mintcdn.com/lawnstarter/gSwx-GkM_6VJ-3at/images/proflow/service-detail-schedule/03-after-schedule.png?fit=max&auto=format&n=gSwx-GkM_6VJ-3at&q=85&s=c7aa716849bfd6690102f3ecb3d22f82)

## View appointments

After creating appointments, you can view them:

* **On the service details page** - Shows all appointments for that specific service
* **On the calendar** - Click **Schedule** in the sidebar to see all appointments across all customers

![Calendar overview](https://mintcdn.com/lawnstarter/s2O5JWf8G_v6OUZq/images/proflow/calendar-appointments/01-calendar-overview.png?fit=max&auto=format&n=s2O5JWf8G_v6OUZq&q=85&s=8cd8a174d7fb65027d423713bb78083a)

## View appointment details

Click any appointment in the calendar or on a service page to open **the visit page** — the one screen your crew works the job from.

![The visit page](https://mintcdn.com/lawnstarter/ydBkPPr5EM7X6o7q/images/proflow/visit-page/01-today.png?fit=max&auto=format&n=ydBkPPr5EM7X6o7q&q=85&s=dd4a7858a53b1b14a21339a6adce05fa)

It holds, from the top down: the service name and the visit's state, the customer, property, date-and-time and crew rows, the **Directions** and **Text on my way** hand-offs, the action row (**Start visit** · **⋯ More**), the timer once the visit is started, and the **Visit · Details · Notes** tabs. [The visit page](/help/routes/visit-page) walks through all of it; the two things you set while planning your day are below.

### The address sheet

Tap the property row (the line with the map pin) on the header card and a sheet slides up from the bottom of the screen with everything you'd want to do with it:

![The property address sheet on a visit](https://mintcdn.com/lawnstarter/jOhh2Radx9X7TyLY/images/proflow/visit-header/12-property-row-address-sheet.png?fit=max&auto=format&n=jOhh2Radx9X7TyLY&q=85&s=f68a3af13110e87c7f7f77b07939f2c3)

* **A map preview** — a satellite view of the property with a pin on it, so you can see the place before you drive there. It's a picture, not a map you can pan or zoom. If Jobsflow couldn't place the address on a map, a short note says so instead
* **Copy address** — puts the full address on your clipboard, ready to paste anywhere. An *Address copied!* confirmation appears
* **Get directions** — opens turn-by-turn directions in your chosen [maps app](/help/getting-started/maps-preference)
* **Open property profile** — jumps to the [property page](/help/customers/properties-and-addresses)

### The contact sheet

Tap the customer row (the line with the person icon) to open the contact sheet. It's there on **every** visit, whatever its status — so you can still reach the customer about a job you finished this morning or one that got cancelled:

![The contact sheet on a visit](https://mintcdn.com/lawnstarter/jOhh2Radx9X7TyLY/images/proflow/visit-header/11-customer-row-contact-sheet.png?fit=max&auto=format&n=jOhh2Radx9X7TyLY&q=85&s=75be04ea839cb4ce66ed0c9111e43824)

* **Call** — dials the customer
* **Text message** — opens your messaging app with their number filled in
* **Copy phone number** — puts the number on your clipboard
* **Email** — opens your email app addressed to them
* **Copy email** — puts the address on your clipboard
* **Open customer profile** — jumps to the [customer page](/help/customers/adding-customers)

If the customer has no phone or email on file, that row reads **Not provided** instead.

> [!NOTE]
>
> If your role isn't allowed to see customer contact details, the sheet says so rather than listing the actions — see [Roles and permissions](/help/team/roles-and-permissions). On a [marketplace job](/help/marketplace/marketplace-jobs), there are no phone or email rows at all — the marketplace doesn't share the customer's contact details, so the sheet holds a short explanation and an **Open Customer Profile on LawnStarter** button instead.

### Assign or change the crew

When your business runs **more than one crew**, the visit's header card carries a crew row. Tap it to assign a crew (or swap to a different one) without leaving the visit.

* If the visit already has a crew, the row shows that crew's name.
* If no crew has been picked yet, it reads **Not assigned to a crew yet**.

![Unassigned crew row on the visit page](https://mintcdn.com/lawnstarter/5pi8SmMRRKWNtmce/images/proflow/crew-assign/01-unassigned-trigger.png?fit=max&auto=format&n=5pi8SmMRRKWNtmce&q=85&s=a2825be8829946389508728dcb5eea44)

> [!NOTE]
>
> With a **single crew** there's nothing to choose, so Jobsflow leaves the row out entirely — every visit belongs to that crew.

Tap the row and the **Assign a crew** sheet slides up, with one row per crew. **Tapping a crew row assigns the visit straight away** — there's no separate Save step.

![The Assign a crew sheet](https://mintcdn.com/lawnstarter/UUHws0hAr5Tfv9x9/images/proflow/GW-2738/move-03-assign-crew-sheet-430.png?fit=max&auto=format&n=UUHws0hAr5Tfv9x9&q=85&s=729375a801217f4caf7fe3a6ae4a07de)

Each row carries the crew's colour dot, its name, and a line describing that crew's day **with this visit added** — *"6 jobs · finishes 4:40 PM"*, or *"9 jobs · finishes 5:20 PM — 20 min over working hours"* when it would push them past their end time. It's the fastest way to see who actually has room.

![Crew rows with their load lines](https://mintcdn.com/lawnstarter/yFkvblJ85olsXfgR/images/proflow/assign-crew/load-lines-moved.png?fit=max&auto=format&n=yFkvblJ85olsXfgR&q=85&s=9e29aa64b50757780435e115c0f8ea43)

> [!NOTE]
>
> Every row on the header card works the same way: the whole row is the button, and a chevron at its right-hand end shows there's something behind it. If your role isn't allowed to assign crews, the crew row still shows who's on the job but isn't tappable — see [Roles and permissions](/help/team/roles-and-permissions).

#### The Recommended crew, and what each crew costs you in driving

When your team has more than one crew, Jobsflow suggests which one to send — and shows its working, so you can disagree with it.

A moment after the sheet opens, a **Recommended** badge appears next to one of the crews, and each crew Jobsflow was able to work out lands a short note on the right-hand side of its row saying how much extra driving that visit would add to that crew's day:

* **+10m drive time** — sending this crew adds about ten minutes of driving to their day
* **+1h 15m drive time** — an hour and a quarter more driving, so probably the wrong crew for this one
* **No added drive time** — it costs them nothing to take, because they're already going right past it

![The Assign a crew sheet showing a Recommended badge and each crew's drive time](https://mintcdn.com/lawnstarter/yFkvblJ85olsXfgR/images/proflow/assign-crew/drive-time-impact-per-crew.png?fit=max&auto=format&n=yFkvblJ85olsXfgR&q=85&s=fbd98036d8d87b0be1f5ab91ec3c5285)

The **Recommended** badge simply marks the crew with the smallest of those numbers. For each crew you can pick from, Jobsflow looks at that crew's other stops on the same date, works out the most efficient driving order for the day both with and without this visit (the same [route optimization](/help/routes/optimizing-routes) that powers **Optimize drive**), and compares the two totals. For a crew with nothing else booked that day, the figure is the whole trip — out from their **start location** on the [Crews page](/help/getting-started/adding-crews), and back to their end location if you've set one — because every mile of it is down to this visit.

It's a suggestion, not a decision — the badge doesn't select anything for you, and the numbers are there so you can weigh them against everything Jobsflow can't see (who's trained on this work, who's already having a long day). Tap whichever crew you want.

> [!NOTE]
>
> Working it out takes a second or two, because Jobsflow is planning a route for every crew. While it does, the service name at the top of the sheet is replaced by a small spinner and the line *calculating drive time impact for crews*; the service name comes back once the numbers land.
>
> **You never have to wait for it.** The crew rows and the all-future switch stay live while the spinner is going. Tap a crew mid-calculation and the assignment is saved right away, exactly as if the numbers had already arrived — Jobsflow just drops the half-finished comparison when the sheet closes.

> [!NOTE]
>
> If neither the badge nor the drive times appear, Jobsflow couldn't compare the crews this time — usually because the property's address hasn't been pinned to the map yet, or because there's only one crew to choose from. Pick a crew as usual; nothing else changes.
>
> A single crew can also come up blank while the others show a figure: a crew with **neither a starting nor an ending address** saved has no day to plan around, so there's nothing to measure. Add a starting address on the [Crews page](/help/getting-started/adding-crews) and it joins the comparison next time.

#### Assign one visit or every future visit

Recurring services [pre-schedule the whole chain of future visits](/help/scheduling/future-visits), so the sheet opens with an **Assign to all future service appointments** switch at the top. Jobsflow sets it for you based on what you're doing, and you can flip it before you tap a crew:

* **Giving a crew to a visit that hasn't got one** — the switch is **on**, so the whole upcoming chain gets that crew at once and you only pick once.
* **Moving a visit that already has a crew** — the switch is **off**, because swapping one Tuesday's crew shouldn't re-crew the rest of the job. A line says so: *"Moving this visit does not change the crew on its later visits."*

![The swap default when the visit already has a crew](https://mintcdn.com/lawnstarter/Bmzx0EXSg-yNAP5c/images/proflow/assign-crew/load-lines-swap-default.png?fit=max&auto=format&n=Bmzx0EXSg-yNAP5c&q=85&s=04cfdcdfd45b3b97d4912c7f4f77e41f)

![The all-future switch turned off for a single visit](https://mintcdn.com/lawnstarter/5pi8SmMRRKWNtmce/images/proflow/crew-assign-single/03-modal-toggle-off.png?fit=max&auto=format&n=5pi8SmMRRKWNtmce&q=85&s=556d14bb77c3d480880dee9f93dcc28a)

The new crew shows on the visit immediately, with a confirmation naming where it landed — *"Crew assigned."* on a first assignment, or *"Moved to Alex — now stop 4. Later visits keep the crew they have."* when you've moved one.

![The visit page after assigning a crew](https://mintcdn.com/lawnstarter/5pi8SmMRRKWNtmce/images/proflow/crew-assign/03-assigned.png?fit=max&auto=format&n=5pi8SmMRRKWNtmce&q=85&s=195e8130b22b3bd94df7973ac55de163)

> [!NOTE]
>
> On a multi-crew business the crew row is on every scheduled visit — the fastest way to pick a crew for an overdue or unassigned job without going anywhere else.

### Adjust the start time and length

The header card's date-and-time row carries the visit's day and time window — for example *Tue, Aug 18 · 8:00 – 9:00 AM*.

**1. Tap the date-and-time row and choose Change time**

Tapping the row opens a short sheet offering **Change time** or **Reschedule**. Pick **Change time** and the **Edit Time** window opens, its title naming the day you're working on — for example **Edit Time on Tue, Aug 18** — with the service name underneath. This is a same-day adjustment: there's no date to change here, only the time and how long the visit takes.

![The Change time or Reschedule chooser](https://mintcdn.com/lawnstarter/jOhh2Radx9X7TyLY/images/proflow/visit-header/13-date-time-row-sheet.png?fit=max&auto=format&n=jOhh2Radx9X7TyLY&q=85&s=127404410613300be7e5e05705449450)

**2. Set the new start time and duration**

Pick the new **Start Time** and set the **Duration**, in minutes. Duration can be anything from 5 minutes to a full day.

**3. Save**

Tap **Save**. Jobsflow confirms with *"Appointment time updated."* and the visit moves in your day and on the calendar.

> [!NOTE]
>
> To move a visit to a **different day**, choose **Reschedule** in that same sheet (it's also in the **⋯ More** sheet) — see [Rescheduling appointments](/help/scheduling/rescheduling-jobs).

#### Seeing the rest of the day while you pick a time

So you're not guessing at a time in the dark, the **Edit Time** window shows you the day you're moving the visit into, right above the fields.

![The Edit Time window showing the crew's day on a timeline](https://mintcdn.com/lawnstarter/DKqlIDDLk6XDsr_C/images/proflow/edit-timing-context/01-modal-with-timeline.png?fit=max&auto=format&n=DKqlIDDLk6XDsr_C&q=85&s=d4bbef73f9e8af954aa9746e0a624b95)

* The heading names whose day you're looking at — for example **North Crew's day**. If the visit doesn't have a crew yet, the heading reads **Crew schedules for this day** and you get a labelled column per crew instead, plus an **Unassigned** column when there's unassigned work that day, so you can see everyone at once.
* Every other stop on that day sits on the timeline in its own block, with the customer's first name, the time, and the service.
* **The pulsing block is the visit you're editing**, drawn at whatever start time and duration you've currently got in the fields. Change either one and the block moves and resizes as you type, so you can see the gap it lands in before you save.
* If nothing else is booked, a line reads *No other jobs scheduled this day.*

You can also pick a time straight from the timeline: tap any empty spot on the grid and **Start Time** fills in with that half-hour (tap the top half of an hour for :00, the bottom half for :30), or tap an hour label on the left to start on the hour. The pulsing block jumps there. Blocks can't be dragged, and tapping another visit's block just picks the half-hour underneath it. Nothing is saved until you tap **Save**.

With the timeline showing, **Start Time** and **Duration (min)** sit side by side on one row under the timeline, so the whole window still fits on a phone screen without scrolling.

> [!NOTE]
>
> The window opens straight away and fills the timeline in a moment later — you'll see a small spinner where the timeline will be while Jobsflow gathers that day's stops. The **Start Time** and **Duration** fields are usable the whole time, so you never have to wait for the picture to load before setting a time.

#### The recommended start time

Under the fields, across the full width of the window, Jobsflow suggests a start time for the visit. It's the last thing to arrive — the timeline fills in first, then the suggestion works itself out, so you'll see *Calculating optimal time…* for a second or two before it becomes a button, for example **Recommended: 7:40 AM**.

Tap the button and the **Start Time** field fills in with that time (the pulsing block jumps to match). Nothing is saved until you tap **Save**, and you're free to ignore the suggestion entirely and pick your own time.

The recommendation is the arrival time this visit would get if the crew drove its whole day in the most efficient order — the same [route optimization](/help/routes/optimizing-routes) behind **Optimize drive** — counted from the crew's **start time** on the [Crews page](/help/getting-started/adding-crews). If route planning can't be worked out — usually because an address hasn't been pinned to the map yet, or because the crew has neither a starting nor an ending address saved — Jobsflow falls back to the crew's start time and labels it **Suggested (crew start)** so you know the difference.

You may also see one of these instead of a suggestion:

* *Assign a crew to get a recommended start time.* — the visit has no crew yet, so there's no day to plan around. Assign one from the crew row and reopen **Edit Time**.
* *Not enough location data to recommend a time.* — Jobsflow couldn't work out a route and the crew has no start time to fall back on. Usually the property's address hasn't been placed on the map, or the crew has neither a starting nor an ending address saved. Pick a time yourself; nothing else changes.

> [!NOTE]
>
> You get the same day timeline and recommended start time when you book a brand-new job: they sit on the **Schedule** step of the [New Job](/help/getting-started/creating-jobs) wizard, so the first visit lands in a sensible gap too.

### The briefing

Once there's a note anywhere on that customer, property, service, or visit, a card headed **What you need for this visit** appears above the tabs with the key details in a few plain lines — gate codes, pet warnings, access notes, preferences — so the crew doesn't have to hunt for them. It's there only while the visit is still ahead of you. See [The AI briefing](/help/routes/visit-page#the-ai-briefing).

On a [marketplace job](/help/marketplace/marketplace-jobs#the-briefing) the same card is built from the notes the marketplace sent and what the customer asked for when they booked, and those are read-only.

### The Details tab

Holds the facts about the job behind the visit: a **Service** card with the service name, the estimated duration, how often it repeats, how it's billed, the price and tax, the job's standing **Charges** and **This visit**'s own charges as a separate list; and a **Property** card with the address and property details. Tapping one of the **This visit** rows reopens that charge for editing — see [Charges on a visit](/help/routes/visit-charges).

### Photos

Photos are taken on the visit's **Before photos** and **After photos** checklist rows on the **Visit** tab, and stay there read-only once the visit is completed. Tap a tile to open the full-size image. See [Notes and photos on a visit](/help/routes/job-notes-and-photos).

> [!NOTE]
>
> Looking for the customer's phone number or email? They live in the [contact sheet](#the-contact-sheet) — tap the customer row on the visit's header card.

## Next steps

* [Reschedule appointments](/help/scheduling/rescheduling-jobs) if plans change
* [Complete appointments](/help/routes/completing-jobs) when work is done
* [View the calendar](/help/scheduling/weekly-schedule) to see all scheduled work
