# Managing customer services

> View, edit, and manage services for your customers

## What are services?

Services are the work you perform for customers at their properties. Each service includes pricing, billing details, schedule information, and a history of all related appointments.

## Viewing service details

To view a service:

1. Go to **Customers** in the sidebar
2. Click on a customer name
3. Click on a property address
4. Click on a service name

The service details page shows all information about the service in organized sections.

![Service details page](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/01-service-details-page.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=caa08e0b3d041c5fd5a32ae9b9d41def)

> [!NOTE]
>
> Services that came from a connected marketplace work differently — they're read-only, carry a **Managed in LawnStarter** (or Lawn Love / Home Gnome) tag, and can't be re-priced, rescheduled, or cancelled from Jobsflow. Their page has no **Service plan** section at all; instead, **Service details** shows a read-only **Frequency** row with the marketplace's own cadence, and the amount is labelled **Payout** — what the marketplace pays *you* per visit. See [Marketplace customers](/help/marketplace/marketplace-customers#the-service-page).

## Service information sections

The page opens with the job's **header card**, and the detail sections sit underneath it.

### The header card

The card is the job itself, in one place:

* **The job's name** as the page title
* A **state pill** — **Active**, **Completed** or **Cancelled**
* A single line underneath carrying how often the work repeats and when the next visit is — *Every Sunday · Sun, Sep 20*. With nothing on the calendar it carries the cadence on its own
* A **trade chip** beside the pill, when the job has an [industry](/help/getting-started/industries)
* Rows for **the customer** (tap for the contact sheet — **Call**, **Text message**, **Open customer profile**), **the property address** (tap for the address sheet — a satellite preview, **Copy address**, **Get directions**, **Open property profile**), and **the crew** on a business with more than one crew. The crew row is a fact here, not a button — the crew is set per visit

![The job's header card](https://mintcdn.com/lawnstarter/Dw9e_VUC2ahHskMR/images/proflow/job-header/01-header-card-with-action-row.png?fit=max&auto=format&n=Dw9e_VUC2ahHskMR&q=85&s=a2d25106f53de197c43e785cf19e513e)

![The contact sheet opened from the customer row](https://mintcdn.com/lawnstarter/C1BOougdHrkFU1UJ/images/proflow/job-header/02-contact-sheet.png?fit=max&auto=format&n=C1BOougdHrkFU1UJ&q=85&s=672a3771164eda33f1d95591139e6ef4)

### Service details

Shows pricing and core service information:

* **Service name** — What you call this service
* **Description** — Details about what's included (if provided). When the job came from an accepted [quote](/help/customers/managing-quotes), the description is copied across with its formatting intact, so bullets and bold text you wrote on the quote read the same here
* **Price** — What the customer pays per service or per billing period
* **Charges** — The job's add-on charges (for example a *Dump fee*), each with its own price. These are billed alongside the price every time the job is billed
* **Tax** and **Total** — If a tax rate is configured, the tax amount and total are displayed

Tap the **→** button in the top-right of this section to open the **Edit service details** window and update the service name, price, tax rate, or charges. (On an assessment, the window is called **Change Pricing** and only has the price and tax rate.)

### Service plan

Two lines, and they're deliberately short — the cadence and the next date are already on the header card, so this section doesn't repeat them:

* **The schedule sentence** — the plain-language version of the plan: *Every Sunday · first visit Sep 20 at 12:15 PM.*, with the end date and the number of visits where the job has them. It's absent until a visit is on the books
* **How the customer is billed** — *Invoice: Per Job* on a per-service job, or the subscription interval (*Invoice: Monthly*, and so on). An [on-demand job](/help/scheduling/on-demand-jobs) uses the words from its billing setup instead: *By the visit*, or *Ongoing recurring · Monthly* (and so on) for a plan

Tap the **→** button in the top-right of this section to open the **Change Schedule** modal and update the service name, description, industry (trade), start date, end date, or frequency.

### Appointment History

Below the service plan, this service's appointments are organized into two tabs:

* **Recent Activity** — completed, rescheduled, and cancelled visits, with the next upcoming visit pinned at the top under an **Upcoming visit** label
* **Future Appointments** — every upcoming scheduled visit, soonest first

![Appointment History with the Recent Activity tab open](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/recent-future-tabs/01-default-recent-tab.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=7bf352e46cc069e7077daa097cc606b8)

Each tab shows a few at a time with a **Show more** link to reveal the rest. For recurring services, the Future Appointments tab lists the whole pre-scheduled chain — see [How recurring visits are scheduled](/help/scheduling/future-visits).

![The Future Appointments tab](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/recent-future-tabs/02-future-tab.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=f5f089d17b325e4905dd41edbbac9cf8)

Click any appointment to open its visit page.

## Viewing a visit

Tapping an appointment opens **the visit page** — the one screen your crew works a job from. It carries the service name and the visit's state, the customer, property, date-and-time and crew rows, the hand-offs (**Directions** and **Text on my way**), the action row, and the **Visit · Details · Notes** tabs.

![The visit page](https://mintcdn.com/lawnstarter/TjUXeCYyZI-xhZJ_/images/proflow/visit-page/01-today.png?fit=max&auto=format&n=TjUXeCYyZI-xhZJ_&q=85&s=f54a1a7007a79357c84fbbb55ca1435d)

See [The visit page](/help/routes/visit-page) for the full tour. The short version of what you can do from it:

* **Work the visit** — **Start visit**, pause and resume the clock, then **Complete visit**. See [Timing a visit](/help/routes/timing-a-visit) and [Completing a visit](/help/routes/completing-jobs)
* **Fill in the checklists** and add [charges](/help/routes/visit-charges) on the **Visit** tab
* **Assign or swap the crew** from the crew row on the header card (shown only when your business has more than one crew) — see [Assign or change the crew](/help/scheduling/creating-appointments#assign-or-change-the-crew)
* **Change time** (move the visit within its day) or **Reschedule** it to another day, from the date-and-time row or the **⋯ More** sheet
* **Cancel this visit** or **Cancel job**, at the bottom of the **⋯ More** sheet — see [Cancelling a visit](/help/routes/cancelling-visits)
* **Read the notes** — the visit's own pad, plus the property's and the job's notes, on the **Notes** tab

> [!NOTE]
>
> Actions your role isn't allowed to use simply aren't shown — see [Roles and permissions](/help/team/roles-and-permissions).

### A completed job visit

A completed job visit's action row holds **Send service report** — the customer's copy of the visit, with the invoice riding along if there's money due — and **Schedule another visit** underneath it. See [Sending the service report](/help/routes/sending-service-reports).

![A completed job visit](https://mintcdn.com/lawnstarter/Do4BM9CwFEXfd2Zp/images/proflow/visit-page/41-completed-unsent-additions.png?fit=max&auto=format&n=Do4BM9CwFEXfd2Zp&q=85&s=4781315e24cee872e9e703f4fce5f1fd)

To send the invoice on its own, tap the **Charged** row under **What happened** — it opens the invoice — and tap **Send invoice** there. See [Sending invoices and reminders](/help/billing/sending-payment-links).

![The Charged row on a completed visit](https://mintcdn.com/lawnstarter/iJWgHoYho_uOe4RE/images/proflow/send-invoice/01-completed-visit-charged-row.png?fit=max&auto=format&n=iJWgHoYho_uOe4RE&q=85&s=fd8806bcf9b0ba1c4958f00b02abe3be)

### A completed assessment visit

A completed [assessment](/help/customers/assessments) visit offers **Create Quote** instead — or **View Quote** once a quote exists for it.

![View Quote button on a completed assessment visit](https://mintcdn.com/lawnstarter/yhbEU37YCWNxVYM5/images/proflow/assessment-quote-flow/09-stop-view-quote.png?fit=max&auto=format&n=yhbEU37YCWNxVYM5&q=85&s=ac150b169b02a63929c72b755a8c80c3)

### A rescheduled visit

A rescheduled visit keeps a single **Send Reschedule Confirmation** button, which opens a pre-filled text naming the new visit's day, date and time (or simply noting that a new date will follow, if the replacement hasn't been booked yet). See [Rescheduling appointments](/help/scheduling/rescheduling-jobs#sending-a-reschedule-confirmation).

![A rescheduled visit](https://mintcdn.com/lawnstarter/TjUXeCYyZI-xhZJ_/images/proflow/visit-page/34-rescheduled.png?fit=max&auto=format&n=TjUXeCYyZI-xhZJ_&q=85&s=443cf3393ff34337d7d8b7282c166840)

## Scheduling appointments

### Schedule a visit

An **active** job shows a solid **Schedule a visit** button directly under the header card, with a **⋯** button beside it — whether or not a visit is already booked. A completed or cancelled job shows no button row at all.

![The Schedule a visit button under the header card](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-detail-schedule/01-schedule-button.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=d96b689d65a745673f370411cd1cd854)

Tapping it opens a modal headed **Schedule Appointment** where you pick a **Date** and a **Start Time**, and optionally assign a **Crew**. The visit length is carried over from the service's previous appointment (defaulting to one hour). Tap **Schedule** to book it.

![Schedule appointment modal](https://mintcdn.com/lawnstarter/-gkNBnPsaSkifi7R/images/proflow/service-detail-schedule/02-schedule-modal.png?fit=max&auto=format&n=-gkNBnPsaSkifi7R&q=85&s=ba747542fcc2357e49a2ded2f84aaea8)

Once scheduled, the appointment appears in the service's history, and the button row stays in place.

![Service after scheduling](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-detail-schedule/03-after-schedule.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=322d507413ddeb7d3118bf15c7e64171)

The **⋯** button opens a short sheet:

* **Open next visit** — only when the job has a visit booked, with the line *Need to cancel just one visit? Open next visit* underneath
* **Cancel job**, in red and always last — see [Cancel job](#cancel-job)

![The job's More sheet with a visit booked](https://mintcdn.com/lawnstarter/Dw9e_VUC2ahHskMR/images/proflow/job-header/07-more-sheet-with-a-visit-booked.png?fit=max&auto=format&n=Dw9e_VUC2ahHskMR&q=85&s=d9a7654d761970fd19ca0f8fa472109d)

> [!NOTE]
>
> Team members whose role can't create jobs don't see the button row at all, and without permission to cancel jobs the **⋯** button isn't shown either.

## Service actions

### Edit service details

Tap the **→** button in the top-right of the **Service details** section. A full-screen **Edit service details** window opens where you can:

* Update the **Service Name** — what this job is called on its page, its visits, and its invoices
* Update the **Price** (what the customer pays per service or per billing period)
* Update the **Tax rate** — entered as a number (e.g., `8.25` for 8.25%). Leaving the field blank saves it as **0%**, so you can clear the rate to stop charging tax. Jobsflow never sets, suggests, or verifies a tax rate for you — confirm the correct rate for the service before saving.
* Add, change, or remove the job's **Charges** — see [Edit a job's charges](#edit-a-jobs-charges)

![The Edit service details window with the Service Name field](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/61-rename-job-sheet.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=ae3a4bff11f6c2d613c4ba2d02c76648)

> [!NOTE]
>
> On an assessment, this window is called **Change Pricing** and only has the price and tax rate.

#### Rename a job

**1. Open Edit service details**

Tap the **→** beside **Service details**. The **Service Name** field is filled in with the current name.

**2. Type the new name**

For example, change *Weekly Pool Service* to *Backyard pool*. If another active job at the same property already has that name, a warning reads **Same name as a job already here** — you can still save, but giving each job its own name keeps them easy to tell apart.

![Typing a new service name](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/62-rename-job-filled.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=95361fbeefd6f607b126fdca8b42feaa)

**3. Tap Save**

The job page shows the new name.

![The job page with its new name](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/63-rename-job-completed.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=233fce16d3ad7e05bb92465858c38f52)

> [!TIP]
>
> Renaming a job doesn't change what it is. Its checklists and trade still come from the service in your catalog it was booked from, so the checklists you set up keep showing on every future visit.

#### Edit a job's charges

A job's charges are the add-ons billed every time the job is billed — a dump fee, mulch delivery, a filter. Charges added when you booked the job (or carried over from an accepted quote) can be changed at any time from the same window.

**1. Open Edit service details**

Tap the **→** beside **Service details**. Under **Price** and **Tax rate**, the **Charges** section lists each of the job's charges with its name and price.

![The Charges section in the Edit service details window](https://mintcdn.com/lawnstarter/2PpHg5-5Cwmh3AXw/images/proflow/service-details/61-edit-charges-sheet.png?fit=max&auto=format&n=2PpHg5-5Cwmh3AXw&q=85&s=383c1fdb6e2a08dd0052f915fbeb1d2d)

**2. Change the charges**

* To **change** a charge, edit its name or price
* To **remove** a charge, tap the trash icon beside it
* To **add** a charge, tap **Add a charge** and enter a name and a price

You can change the **Price** and **Tax rate** at the same time.

![Adding a charge and changing the price](https://mintcdn.com/lawnstarter/AfOpgOlLHk6l5TsC/images/proflow/service-details/62-edit-charges-filled.png?fit=max&auto=format&n=AfOpgOlLHk6l5TsC&q=85&s=16239a46337682de533d1902dcf55056)

**3. Tap Save**

The job page lists the updated charges under **Service details**.

![The job page with its updated charges](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/63-edit-charges-saved.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=b5f0ac1d32bd1d0e87c6bbf1de02a92f)

Every charge needs both a name and a price — if a row has only one of them, the row is flagged (for example *Give this charge a price*) and nothing is saved until you fix it. A completely empty row is simply ignored.

> [!NOTE]
>
> New charges apply to every bill created after you save. Charges that have already been billed — on a draft or sent invoice — are not changed. Charges you added to a single visit are separate and are edited on that visit; see [Visit charges](/help/routes/visit-charges).

#### Change the price or tax rate

![Change pricing modal with the redesigned tax rate field](https://mintcdn.com/lawnstarter/l6YUnCT18FXi1bxD/images/proflow/gw1938/02-edit-pricing-redesigned-tax-field-prefilled-430.png?fit=max&auto=format&n=l6YUnCT18FXi1bxD&q=85&s=4b9e710ef00fe7f57d8c6ac1ff96ab32)

Clearing the **Tax rate** field and saving stores the rate as **0%**, so the service stops charging tax going forward.

![Change pricing modal with the tax rate cleared](https://mintcdn.com/lawnstarter/l6YUnCT18FXi1bxD/images/proflow/gw1938/03-edit-pricing-tax-field-cleared-430.png?fit=max&auto=format&n=l6YUnCT18FXi1bxD&q=85&s=55026008e3afc99371a0a2754cc19fc3)

Changes take effect immediately and apply to all future appointments and billing. Past appointments and charges are not affected.

![Change pricing completed](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/60-change-pricing-completed.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=5518b8d05e4f512ca30f4731c360fd34)

### Change Schedule

Tap the **→** button in the top-right of the **Service plan** section to update the service's schedule. A full-screen modal opens where you can modify:

* **Service Name** - What you call this service
* **Description** - What's included
* **Industry** - The trade this job belongs to (only shown if you've set up more than one trade). See [Industries (trades)](/help/getting-started/industries).
* **Start Date** - When the visit schedule begins
* **End Date** (optional) - When the recurring schedule stops (leave blank to run for one year from the start date)
* **Service Frequency** - How often work is performed (One-time, Weekly, Bi-weekly, Monthly, Every 2 months, Quarterly, Every 6 months, or **Custom** for any other cadence)

![Change schedule modal](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/02-edit-schedule-modal-opened.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=9429c65cc1f8d9459726663951885b68)

Choosing **Custom** reveals a **Days between visits** box. Enter the number of days between visits — anything from 1 to 365 — and the line underneath confirms it in plain language.

![Custom frequency set to every 10 days in the Change Schedule modal](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw2579-custom-frequency/02-change-schedule-every-10-days.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=498527cb4baa42614fadbd7480d67ff7)

If your account has chosen days, the modal also lets you pick the days of the week (or month) the visits fall on — for example every 2 weeks on Monday and Wednesday — and a notice explains what will happen to the upcoming visits before you save. See [Repeating on chosen days](/help/scheduling/repeating-on-chosen-days#changing-the-days-on-an-existing-job).

A job billed as a subscription can't be changed to **One-time** here — Jobsflow explains *A one-time job is billed per visit. Change its billing first.* A subscription needs repeating visits to bill against.

For recurring services, changing the **Start Date** or **Service Frequency** rebuilds the entire chain of future visits. A warning appears so you know it's about to happen — your completed, rescheduled and cancelled history is never touched. An upcoming visit someone has already started (timer running, checklist answers or photos saved, notes, or its own charges) is kept too, and so are visits you moved, added by hand, or pinned. See [Visits you've already started are kept](/help/scheduling/future-visits#visits-youve-already-started-are-kept).

![Warning that the change will rebuild visits](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/03-interval-changed-rebuild-warning.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=739588c36f6bfc75a97820b21de60bf4)

Changes take effect immediately, and a green confirmation tells you how many visits were updated. The job page's header and **Service plan** update straight away, without a reload. If you tap **Save** without changing anything, Jobsflow says *No changes to save.* and leaves the visits alone.

![Change schedule completed](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw1494-edit-schedule/04-after-rebuild-toast.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=ad1438fae7ca1fbaf96c724b01a73a3b)

### If the schedule can't be saved

If Jobsflow can't apply the change, you're told why instead of seeing the green confirmation — so a change that didn't stick is never reported as saved.

A job that isn't active can't have its schedule changed. The **Change Schedule** window stays open and a red line under **Service Frequency** explains why, and how to start the job again:

| The job is… | The message reads | What to do |
| - | - | - |
| **Finished** (completed) | *This job is finished. To start it again, open its last visit and tap Schedule another visit, then change how often it repeats.* | Open the job's last visit and tap **Schedule another visit**. Once the job is active again, change its frequency. |
| **Ended on its End Date** | *This job ended on its End Date. Set a later End Date to start it again.* | Pick a later **End Date** (or clear it) and save. |
| **Cancelled** | *This job is cancelled, so its schedule can't be changed.* | Set up a new job if the customer wants the work to continue. |

For example, setting a finished one-time job to **Weekly** shows the *This job is finished* message, and nothing is changed.

A cancelled service keeps its history and you can still work its remaining visits. See [Working with cancelled services](#working-with-cancelled-services).

See [How recurring visits are scheduled](/help/scheduling/future-visits) for the full picture of how the visit chain is rebuilt.

### Cancel job

Cancelling a job ends the work: every **upcoming** visit is cancelled, while past completed visits and the invoices for them stay exactly as they are.

You can reach **Cancel job** from several places — they all open the same window:

* **The job page** — tap the **⋯** button beside **Schedule a visit** and take the last row, in red: **Cancel job**. This works whether or not a visit is booked.
* **Any upcoming visit** — tap **⋯ More** on the visit page; **Cancel job** is the last row, in red.
* **A completed visit** — handy when you've just finished the season's last visit. While the job is still active, the completed visit's **⋯** sheet ends with **Cancel job**.
* **Edit service details** — under the billing type, the note *To change the billing type, cancel this service and create a new one.* carries a **Cancel job** link.

![Cancel job at the bottom of a completed visit's More sheet](https://mintcdn.com/lawnstarter/TjUXeCYyZI-xhZJ_/images/proflow/visit-more/completed-visit-offers-cancel-job.png?fit=max&auto=format&n=TjUXeCYyZI-xhZJ_&q=85&s=7985a70c4ba83e5a9f20e2513720252f)

A window headed **Cancel job** names the job and confirms what it covers. Add an optional reason and tap **Cancel job**, or back out with **Keep the job**.

![The Cancel job window opened from the job page](https://mintcdn.com/lawnstarter/P2JVJflJ_TW6ebQN/images/proflow/job-header/05-cancel-job-modal.png?fit=max&auto=format&n=P2JVJflJ_TW6ebQN&q=85&s=28d5a88b6dfb353bf2bdf4106b6edbd7)

Your reason is saved on the job so anyone opening it later can see why the work was called off. Keep it short: a reason can be up to 191 characters.

![The job cancelled](https://mintcdn.com/lawnstarter/TjUXeCYyZI-xhZJ_/images/proflow/visit-cancel/10-job-cancelled.png?fit=max&auto=format&n=TjUXeCYyZI-xhZJ_&q=85&s=8a20f1b46f1a688e3fae2d643da5b0b4)

After cancelling the job:

* The job's status changes to **Cancelled**
* Every upcoming scheduled visit is cancelled
* A visit someone was in the middle of working has its [clock stopped](/help/routes/timing-a-visit#if-the-visit-is-called-off-while-the-clock-is-running), and the time already worked is kept on it
* Your reason is saved, if you entered one
* The **Schedule a visit** button is gone

![A cancelled service](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/49-cancelled-recurring-service-page.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=0a275345fec6bbd6f2cda402ff26423a)

> [!NOTE]
>
> Only calling off **one** visit? Open that visit and use **Cancel this visit** in its **⋯ More** sheet instead, and the job carries on. See [Cancelling a visit](/help/routes/cancelling-visits).

> [!WARNING]
>
> Cancelling a job can't be undone. If the customer wants the work to continue later, create a new job for them.

## Working with cancelled services

After cancelling a service, you can still:

* View appointment history and past service records
* Cancel individual remaining scheduled appointments (see below)

When you complete appointments on a cancelled service:

* The "Schedule next visit" step is automatically skipped (a cancelled service doesn't book new visits)
* Completion works the same as active services (you can add notes and service records)
* For per-service billing, charges are still created when appointments are completed

![Completing on cancelled service](https://mintcdn.com/lawnstarter/vPL1VRlOf_42lATQ/images/proflow/service-details/50-cancelled-recurring-complete-form.png?fit=max&auto=format&n=vPL1VRlOf_42lATQ&q=85&s=67b8e7f9d4dd38252295345f5c5ac95b)

### Cancelling individual visits on a cancelled service

If any scheduled visits were not cancelled along with the job and you want them off the calendar:

1. Open the visit from the service page, the calendar or your schedule
2. Tap **⋯ More → Cancel this visit**
3. Confirm in the sheet — if the visit has charges or notes of its own, it asks whether to move them to the next visit first

This cancels just that one visit and leaves any others alone. See [Cancelling a visit](/help/routes/cancelling-visits).

![Cancel individual appointment](https://mintcdn.com/lawnstarter/-gkNBnPsaSkifi7R/images/proflow/service-details/46-cancelled-service-cancel-appointment.png?fit=max&auto=format&n=-gkNBnPsaSkifi7R&q=85&s=41d948fa895434350ef0d2f9bfe1c0b4)

## Service types: Jobs vs Assessments

Services can be either Jobs or Assessments, representing different stages in your workflow:

### Jobs

Jobs are confirmed work ready to schedule and perform.

**Characteristics:**

* Service status is "Active", "Completed", or "Cancelled"
* Work is confirmed and ready for scheduling
* Appointments can be completed and will generate charges (for per-service billing)
* Most of your services will be Jobs
* Created when you accept a quote or create a job directly from the Quick Actions menu

**Completion Process:**
When completing job appointments, anything still **required** on the visit's checklists opens first, then a single-screen form: your private **visit notes** (already filled in from the visit's notes pad), the **customer notes** that become the service report, any records AI Assist pulled out of your notes, and a preview of what the customer will see, with the visit's **After photos** in it. For recurring services whose next visit isn't already on the calendar, a follow-up screen appears to schedule it (or skip scheduling if needed). When the next visit is already part of the pre-scheduled chain, that step is skipped automatically. See [Completing a visit](/help/routes/completing-jobs) for the full walkthrough.

![Job completion form](https://mintcdn.com/lawnstarter/Dw9e_VUC2ahHskMR/images/proflow/job-complete/01-empty-state.png?fit=max&auto=format&n=Dw9e_VUC2ahHskMR&q=85&s=8c586010c69759acfa01f5eca9497cf8)

### Assessments

Assessments are on-site evaluations where you gather information to create quotes.

**Characteristics:**

* Assessment status is **New**, **Waiting on customer**, **Visit scheduled** or **Ready to quote** while it's open, and **Quoted** or **Closed** once it's resolved
* Used for on-site assessments before providing formal quotes
* Schedule an appointment to visit the property and assess the work needed
* After completing the assessment, you create a quote with pricing and details

**Completion Process:**
When you've been to the property, tap **Complete visit**. A light sheet opens where you:

1. Answer the visit's checklist questions, if it has a [checklist](/help/checklists/overview)
2. Write your **Notes** about what you found on site — these are private to you and carry into the quote
3. Finish with **Complete and create quote** (a draft quote opens right away), **Complete — quote later** (the assessment moves to **Ready to quote**), or **Close assessment** (there's nothing to quote)

Choosing **Complete and create quote** opens an empty draft quote with your notes, the customer's words, and the visit's photos gathered under **Context from Assessment**, ready for you to add services and pricing.

See [Working assessments](/help/customers/assessments) for the full workflow.

**Quick access to the quote from the service page:**

The assessment service page header always shows a quick-access button for the quote:

* **View Quote** — Appears when a quote has been created for this assessment. Tap it to open the quote directly.
* **Create Quote** — Appears when no quote exists yet. Tap it to start the quote creation process.

![Assessment service page with View Quote button](https://mintcdn.com/lawnstarter/yhbEU37YCWNxVYM5/images/proflow/assessment-quote-flow/09-stop-view-quote.png?fit=max&auto=format&n=yhbEU37YCWNxVYM5&q=85&s=ac150b169b02a63929c72b755a8c80c3)

![Assessment service page with Create Quote button](https://mintcdn.com/lawnstarter/yhbEU37YCWNxVYM5/images/proflow/assessment-quote-flow/10-stop-create-quote.png?fit=max&auto=format&n=yhbEU37YCWNxVYM5&q=85&s=1089d2ebbd2cf47fd02e3abd1f603816)

**The assessment workflow:**

1. Create an Assessment service for a customer (see [Creating quotes and assessments](/help/customers/creating-quotes))
2. Schedule and complete an assessment appointment to visit the property
3. During completion, create a Quote with your recommended service and pricing based on what you observed
4. Review and send the quote to the customer for approval (see [Managing quotes](/help/customers/managing-quotes))
5. When the customer accepts the quote, it automatically creates a Job service with the first appointment scheduled
6. The job is ready to complete and will generate charges (for per-service billing)

> [!NOTE]
>
> The full workflow is: Assessment → Quote → Job. However, if you can quote without a site visit, create a Quote directly. If work is already confirmed, skip straight to creating a Job.

> [!NOTE]
>
> Once a customer accepts a quote, the original Assessment service is hidden from the customer's services list — only the resulting active Job appears, so the page doesn't show duplicate work. Draft, sent, and declined assessments still appear so you can re-engage them.

## The visit briefing

A visit that's still ahead of you carries a **What you need for this visit** card — a few plain lines the AI writes from the notes already on the customer, the property and the job, so your crew has the gate code, the dog and last visit's request before they get out of the truck. It's for you and your crew, never the customer, and it disappears once the visit is completed or cancelled.

To add notes that feed the briefing:

* **Customer notes** — the **Notes** card on the customer's page (see [Adding notes](/help/customers/adding-notes))
* **Property notes** — the **Notes** card on the property's page
* **Job notes** — the notes on the job itself

The visit's own notes pad isn't one of them. The pad is what you write *about* the visit, so typing in it never changes the briefing — and a visit whose only note is in the pad shows no briefing card at all.

See [The AI briefing](/help/routes/visit-page#the-ai-briefing) for how the card behaves, and [Notes and photos on a visit](/help/routes/job-notes-and-photos) for where each kind of note lives.

## Understanding service billing

### Per-Service Billing

* Customer is billed each time an appointment is completed
* A billing line item (charge) is created automatically when the crew marks the appointment complete
* Best for one-time jobs or pay-per-visit arrangements
* The price shown is the amount charged per visit

### Subscription Billing

* Customer is billed on a recurring schedule (weekly, monthly, quarterly, semi-annual, annual, or a custom every-so-many weeks or months)
* The first charge is added when the job is created; after that, charges are created **automatically** by Jobsflow on each billing day
* Completing appointments does NOT create charges
* The price shown is the amount charged per billing period
* **Charge dates** — the job's **Service plan** section shows the **Next charge**, the **Last charge** (with the invoice it's on) and the **Billing day**. See [Next and last charge on the job page](/help/billing/one-time-vs-subscription#next-and-last-charge-on-the-job-page)

See [Per-Service vs Subscription Billing](/help/billing/one-time-vs-subscription) for a detailed comparison.

## Service frequency

Service frequency determines how often work is performed:

* **One-time** - Work happens once (spring cleanup, installations)
* **Weekly (every 7 days)** - Work every week
* **Bi-weekly (every 14 days)** - Work every two weeks
* **Monthly (every 28 days)** - Work approximately once per month
* **Every 2 months (every 56 days)** - Work approximately once every two months
* **Quarterly (every 90 days)** - Work approximately once every three months
* **Every 6 months (every 182 days)** - Work approximately twice a year
* **Custom** - Any other cadence, from 1 to 365 days between visits

Some accounts can also repeat a job on chosen days — every Monday and Thursday, every other week on Wednesday, or the 1st and 3rd Friday of the month. See [Repeating on chosen days](/help/scheduling/repeating-on-chosen-days).

**Important:** Service frequency is different from billing interval. For example, a customer might receive weekly service but pay monthly (subscription with monthly billing interval).

For recurring services, Jobsflow pre-schedules the full chain of visits based on the service frequency when the job is created, so the next visit is usually already on the calendar. If a service ever has no upcoming visit, completing an appointment lets you schedule the next one (or check **Skip scheduling** to leave it unscheduled for now). See [How recurring visits are scheduled](/help/scheduling/future-visits).

### Custom frequencies

If none of the presets match how you work, pick **Custom** in the frequency picker and type the number of days between visits in the **Days between visits** box. The box starts out holding the cadence the service is on now, so you're always editing a real number rather than an empty field, and a line underneath confirms the result — *Every 10 days* — before you save.

![The Days between visits box revealed by picking Custom](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw2579-custom-frequency/01-change-schedule-custom-revealed.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=42542d091c10f55841b1d36996a650c2)

Custom cadences are available in every place you set a frequency: the New Job wizard, the **Change Schedule** modal, a quote's service editor, and your service catalog templates.

> [!NOTE]
>
> If your account has chosen days, **Custom** in the New Job wizard, **Change Schedule** and quotes shows a **Repeat every** box with **Days**, **Weeks** and **Months** instead. **Days** works just like the box described here. **Weeks** and **Months** go up to 12 and let you pick the days the visits fall on — see [Repeating on chosen days](/help/scheduling/repeating-on-chosen-days). Service catalog templates always use a number of days.

> [!NOTE]
>
> A year (365 days) is the longest gap you can set. Type more than that and the form won't save until you bring the number back down.

Once saved, the service reads its cadence back the same way a preset does — the summary line under the service name and the **Service plan** section both show **Every 10 days**, and visits are pre-scheduled ten days apart.

![A service scheduled every 10 days](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw2579-custom-frequency/03-service-shows-every-10-days.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=d95558a7f26e4dc5550c12e825a5d12b)

Re-open **Change Schedule** on that service and the picker comes back as **Custom** with your day count still in the box — it's never rounded to the nearest preset.

![Change Schedule re-opened on a ten-day service](https://mintcdn.com/lawnstarter/FMM_tB7SkOoZAnY9/images/proflow/gw2579-custom-frequency/04-change-schedule-reopens-as-custom.png?fit=max&auto=format&n=FMM_tB7SkOoZAnY9&q=85&s=ece0943f9768d87c2161eca737c85931)

## Next steps

* [Create appointments](/help/scheduling/creating-appointments) for your services
* [Complete appointments](/help/routes/completing-jobs) and document service records
* [Manage your service catalog](/help/getting-started/service-catalog) to create reusable templates
* [Understand billing types](/help/billing/one-time-vs-subscription) to choose the right billing method
