# Weekly calendar

> View and manage a whole week of appointments on a time grid

## Overview

The **Week view** lays out a whole week — Monday through Sunday — on a time grid, like a calendar app. Each appointment sits in its column at the time it's scheduled, so you can see how your days stack up, spot gaps and clashes, and balance work across crews at a glance. It's the best view for planning ahead and office work.

![Week time grid](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/01-week-time-grid.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=a30748664fa1f04d133f0e1035de2696)

## Open the Week view

Click **Schedule** in the sidebar, then tap **Week** in the **Month / Week / Day** view picker at the top of the page.

![Week selected in the view picker](https://mintcdn.com/lawnstarter/cTLOLVeZW9I6QfSd/images/proflow/calendar-view-picker/02-week-active.png?fit=max&auto=format&n=cTLOLVeZW9I6QfSd&q=85&s=d9b0bc2ae4f3734107680bf0ee40583a)

Jobsflow remembers the view you last used, so once you switch to Week you'll keep landing there until you choose a different view. Your crew filter is remembered too. The focused date always resets to today at the start of a new day.

## Reading the week grid

The grid has one column per day and a time axis down the left side (running from early morning to evening, and stretching automatically if you have work outside those hours).

* **Day headers** across the top show each day's date and a small pill with the number of stops scheduled that day. Today's date is marked with a filled circle.
* **Appointments** appear as colored boxes positioned at their start time. **The color matches the assigned crew**, so you can read who's working when. Each box shows the customer's first name (or their last name, if that's the only name on file), the time, and the service.
* **Cancelled and rescheduled visits are hidden** unless you turn them on — a rescheduled visit shows once, on its new day, in its crew color. See [Show cancelled and rescheduled visits](#show-cancelled-and-rescheduled-visits).
* **Non-service stops** (lunch breaks, supply runs, drive time) appear as their own boxes, labelled with the stop name and duration.
* A **red line** runs across the grid at the current time, so you can see at a glance how the day is progressing against what's booked.
* **Marketplace jobs** carry the marketplace's small **brand mark** (its logo) at the start of the box, so work that came from a connected marketplace is easy to pick out. The same mark appears in the [day overview panel](#day-overview-panel). See [Marketplace jobs](/help/marketplace/marketplace-jobs).
* **Assessment visits** carry an **Assessment** pill beside the customer's name. Regular jobs carry nothing — a calendar is almost entirely jobs, so only the exception is marked. On a short visit, or in a narrow column where there's no room for the pill, the badge shrinks to a small dot. See [Assessments](/help/customers/assessments).

### Busy days collapse into a cluster

When three or more items overlap in the same part of a day, they collapse into a single **cluster box** showing the count (e.g. "3 items") above a row of crew color dots, so you can still tell who's involved. Tap the cluster to open a panel listing just those jobs and stops in time order — see [Day overview](#day-overview-panel) below.

The panel that opens from a cluster shows the **time window that group covers** — from the earliest start to the latest finish across everything in the cluster (for example, "9:00 AM - 10:30 AM") — right under the date. That tells you at a glance how long that block of work runs, without opening each job. Non-service stops in the cluster count toward the window too, so a 30-minute supply run at 8:30 AM stretches the start time back to 8:30.

![Cluster box tapped, opening the day overview](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/02-cluster-drawer-open.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=7bc776d3a9edda96d504e0910ab7f4bf)

## Revenue rollup strip

A summary strip pinned below the grid totals the week's revenue at a glance:

* **Done** — how many appointments are already completed, and the revenue they earned (in green).
* **Scheduled** — how many are still on the books, and the revenue they're projected to bring in (in orange).

Non-service stops and cancelled, rescheduled, or skipped appointments don't count toward either total.

On a phone the strip stays stuck to the bottom of the screen, just above the navigation bar, so the week's totals remain in view while you scroll through the grid. On a wider screen it sits at the bottom edge of the calendar card.

![Week revenue rollup strip](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/05-rollup-strip-totals.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=bcea4049f75ac25af039e3c9a64bd113)

## Day overview panel

Tap any **day header** (or a [cluster box](#busy-days-collapse-into-a-cluster)) to open the **day overview** — a bottom drawer on your phone, or a side panel on a wider screen. It lists that day's jobs and stops in start-time order, with the job count and total time booked, so you can scan the day without leaving the week.

![Day overview opened from a day header](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/03-day-header-panel-open.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=d3cb9a55ec6b6c7e74bad0ea568f05d3)

The heading tells you which kind of panel you're looking at:

* **Tapped a day header** — you get the date on its own, followed by the day's job count and total time booked. That's everything on the day.
* **Tapped a cluster box** — the same date, plus a **start-to-finish time window** for just the jobs in that cluster, so the group reads differently from the whole-day panel.

From either panel:

* If you've turned on [cancelled & rescheduled visits](#show-cancelled-and-rescheduled-visits), cancelled visits and the old day of a rescheduled visit are listed in pale grey with the name struck through, the same as on the grid. With it off, they're left out of the panel.
* Tap any job in the list to jump to its [visit page](/help/routes/visit-page).
* Tap **Open Day view** to drill into that day's full [Day view](/help/routes/daily-crew-schedules), where you can complete or reschedule jobs and reorder stops.
* Tap the **✕**, tap outside the panel, or press **Esc** to close it — the week stays exactly where it was. On a phone you can also drag the drawer down by its grab handle to flick it closed.

## Add work from an empty slot

Tap any **empty cell** on the grid to open a quick menu for scheduling something new at that day and time:

* **Add job** — book a service for a customer.
* **Add assessment** — visit a property to scope a quote.
* **Add stop** — a store run, drive time, or personal block.

The tapped date (and time, where it applies) is filled in for you, so you land in the right place in the creation flow. Tap **Cancel**, tap outside, or press **Esc** to dismiss the menu — nothing on your calendar changes.

![Add menu opened from an empty week cell](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/04-add-menu-from-empty-cell.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=2a85ad831d9f90b4fb0bf1be2b058679)

## When your week is empty

A week with nothing on the books still shows the full grid with a zeroed-out rollup strip, so you always know exactly what's scheduled — there's no separate empty message on the Week view. You can tap any empty cell to [add work](#add-work-from-an-empty-slot) straight into that day and time.

![Empty week with a zeroed rollup strip](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/07-empty-week-zeroed-rollup.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=5ce8f20628315daec5c696bae39edceb)

When you drill into a single **Day** that has nothing scheduled, Jobsflow shows a friendly prompt that points you at the next useful step. What it says depends on where you are in setting up your business:

* **You haven't added any customers yet** — the prompt reads "Nothing scheduled yet. Add a customer first, then come back to schedule their first job." and shows an **Add a customer** button. Tapping it opens the customer creation form right on the schedule, so you can add your first customer without leaving the page.

  ![Empty day prompting you to add your first customer](https://mintcdn.com/lawnstarter/5Zc1t5chPF6nWkRd/images/proflow/schedule-empty-state/01-variant-a-today.png?fit=max&auto=format&n=5Zc1t5chPF6nWkRd&q=85&s=9eb80c1e380b7fc5ff219be9e30321eb)

  ![Customer creation form opened from the empty schedule](https://mintcdn.com/lawnstarter/i3Ik5Hcmo_LTHovn/images/proflow/schedule-empty-state/02-variant-a-modal-open.png?fit=max&auto=format&n=i3Ik5Hcmo_LTHovn&q=85&s=b9cee18bee71e140181c752a513da2c7)

* **You have customers but nothing booked** — the prompt reads "No jobs scheduled yet. Pick a customer and schedule a service." and shows an **Add Job** button that takes you straight into the job creation wizard.

  ![Empty day prompting you to add a job](https://mintcdn.com/lawnstarter/5Zc1t5chPF6nWkRd/images/proflow/schedule-empty-state/04-variant-b-today.png?fit=max&auto=format&n=5Zc1t5chPF6nWkRd&q=85&s=239eaf67dff74a66e89041a275e0eb9e)

* **You're a crew member** — the prompt reads "No appointments scheduled for your crew(s)." so it stays focused on your own crew's work rather than business setup. An **Add Job** button appears only if your [role](/help/team/roles-and-permissions) lets you create jobs.

> [!NOTE]
>
> If you've never scheduled a job at all, a **Tour demo** card sits below that button, separated by a small **or** — tap it to drop into the Schedule of a fully-loaded sample business instead. See [Tour demo from an empty screen](/help/getting-started/exploring-a-demo#tour-demo-from-an-empty-screen).

## Filter appointments

### Filter by crew

Tap the **crew filter** (the funnel icon with colored circles) to choose which crews appear on the calendar. It's a multi-select list, so you can show one crew, a handful, or all of them at once:

* Tap any crew to toggle it on or off. The calendar updates immediately and the dropdown stays open, so you can fine-tune your selection in one go.
* Tap **All crews** (or **Select all** / **Clear** in the top corner) to show or hide everything at once.
* An **Unassigned** option lets you isolate jobs that don't have a crew assigned yet.

![Crew filter dropdown open](https://mintcdn.com/lawnstarter/OwYt9Nuuc8FXsH-0/images/proflow/calendar-crew-filter/02-dropdown-open.png?fit=max&auto=format&n=OwYt9Nuuc8FXsH-0&q=85&s=d9376e575789ca0d6b7f6778becd0892)

The funnel button shows colored circles for the crews you've selected, so you can see your filter at a glance without opening it. Tap anywhere outside the dropdown to close it.

![All crews shown](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/08-all-crews.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=589bdc88ffbf181da53e362f8188f69e)

![Filtered to a single crew](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/09-filtered-by-crew.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=20f5279ec117e401bf2699bbfbea9a2b)

The crew filter works the same way across the Month, Week, and Day views, and Jobsflow remembers your selection between visits.

### Show cancelled and rescheduled visits

Week and Month views leave out visits that won't be worked — cancelled visits, skipped visits, and the old day a visit was [rescheduled](/help/scheduling/rescheduling-jobs) away from. A rescheduled visit shows only once, on its new day, so a moved customer never looks booked twice.

![The week with cancelled and rescheduled visits hidden](https://mintcdn.com/lawnstarter/nWeZdhg5XlxkCUa7/images/proflow/calendar-show-inactive/01-week-hidden.png?fit=max&auto=format&n=nWeZdhg5XlxkCUa7&q=85&s=6577e0ba45fc8c8fe71ec7d915d93d34)

To see them, tap the **eye** button beside the crew filter. On a computer it's labelled **Cancelled & rescheduled**; on a phone it's just the eye icon.

* **Off** (the default) — the eye has a line through it, and those visits are hidden. They also drop out of the day's count, the **+N more** line on the month, and the day overview panel.
* **On** — the button is outlined in dark grey with an open eye, and those visits come back as pale grey boxes with the name struck through, on the day they used to be.

![The week with cancelled and rescheduled visits shown in grey](https://mintcdn.com/lawnstarter/nWeZdhg5XlxkCUa7/images/proflow/calendar-show-inactive/02-week-shown.png?fit=max&auto=format&n=nWeZdhg5XlxkCUa7&q=85&s=340c7fe39b8318f80e5d1e22ecc5513f)

Tap the button again to hide them. Week and Month share the same choice, and Jobsflow remembers it on your account — so it stays the way you left it when you reload, switch views, or sign in on another device. The [Day view](/help/routes/daily-crew-schedules) has its own separate toggle for these visits.

### Search

Type in the search box to filter appointments by customer name or service name. Results update as you type, making it easy to find specific appointments.

![Search by customer](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/10-search-by-customer.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=c0c8fce0dc52a844a69808ead41c8e49)

![Search by service](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/11-search-by-service.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=c356b5154b42aeffb83a3790c5ddfb3e)

## Move between weeks

The date controls at the top of the page work the same across all three views:

* Tap the **left and right arrows** to step back and forward one week at a time.
* Tap the **date label** in the middle to open a calendar and jump to any week.
* Tap **Today** to snap back to the week containing today.

![Date picker in Week view](https://mintcdn.com/lawnstarter/cTLOLVeZW9I6QfSd/images/proflow/calendar/02-date-picker-week.png?fit=max&auto=format&n=cTLOLVeZW9I6QfSd&q=85&s=23d1fe1f650764de2b9b2966e6e79906)

### Where the controls sit

The same controls — **Today**, the date arrows and label, the **Month / Week / Day** picker, the crew filter and (on Week and Month) the [cancelled & rescheduled](#show-cancelled-and-rescheduled-visits) button — rearrange themselves to fit the screen:

* **On a computer** they sit on one row: **Today** leads on the left with the date arrows and label next to it, and the crew filter and view picker sit together on the right.

  ![Calendar header on a computer](https://mintcdn.com/lawnstarter/nWeZdhg5XlxkCUa7/images/proflow/calendar-header/05-desktop-toolbar.png?fit=max&auto=format&n=nWeZdhg5XlxkCUa7&q=85&s=8f36e8cadf5e820cc77bc815a4e80f1b)

* **On a phone** they stack into two rows: the date arrows and label on the left with **Today** on the right, then the view picker stretched across the row below with the crew filter beside it.

  ![Calendar header on a phone](https://mintcdn.com/lawnstarter/nWeZdhg5XlxkCUa7/images/proflow/calendar-header/01-mobile-month.png?fit=max&auto=format&n=nWeZdhg5XlxkCUa7&q=85&s=8143b9b5410aaa6626b3ef95e6f432be)

Tapping **Today** jumps straight back to today in whichever view you're in — the view itself doesn't change.

![Today tapped in Week view](https://mintcdn.com/lawnstarter/nWeZdhg5XlxkCUa7/images/proflow/calendar-header/04-today-clicked.png?fit=max&auto=format&n=nWeZdhg5XlxkCUa7&q=85&s=803ccc1af2f089c8aa9c5190473c540e)

### How far you can browse

The calendar covers a fixed window: up to **one year ahead** and **three months back**. When you reach either edge, the arrow in that direction dims and stops — there's no scheduling data beyond those points to show.

![Next arrow disabled at the future edge](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/12-future-cap-next-disabled.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=87f240002442cb739524e197183b65a5)

![Previous arrow disabled at the past edge](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/13-past-cap-previous-disabled.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=4c0c3d7ace5df6598e60fdbb7e57ee37)

## Switching views keeps your place

Switching between **Month**, **Week**, and **Day** keeps whatever date you're currently looking at — only the layout changes. If you've browsed ahead to a future week and switch to Day view, you stay on that date.

![Switching from Day to Week keeps the focused date](https://mintcdn.com/lawnstarter/5Zc1t5chPF6nWkRd/images/proflow/schedule-tabs-snap-to-today/03-day-switch-week-keeps-date.png?fit=max&auto=format&n=5Zc1t5chPF6nWkRd&q=85&s=6d391a4332ca7fd53766172fd145b585)

> [!NOTE]
>
> When you open a job from the week and then tap the back arrow on the appointment detail page, Jobsflow returns you to the exact view you came from — the same week, crew filter, and search. You won't lose your place or have to re-apply filters after checking a job.

![Back from a job restores the week and filters](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/06-back-restored-week-and-filters.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=49e21f5f30c3fec34b904aa9b0678d4d)

## Day, Week, and Month views

Jobsflow offers three calendar views to fit different workflows. Switch between them with the **Month / Week / Day** picker at the top of the Schedule page.

### Day view

Best for field crews and daily operations:

* Shows a single day's work at a glance
* Progress tracking (e.g., "1 of 3 stops completed")
* Card and map views — toggle between them on a phone, or see the stop list and route map side by side on desktop
* Filter by crew or search for specific appointments
* Reorder stops and add non-service stops

See [Daily crew schedules](/help/routes/daily-crew-schedules) for details.

### Week view

Best for planning and office work:

* See a whole week on a time grid
* Read crew workload by color across the days
* Revenue rollup — done vs. projected
* Add work from any empty slot
* Search and filter by crew

### Month view

Best for the big picture:

* See a whole month of appointments on one grid
* Crew-colored bars make busy and quiet days obvious at a glance
* Tap any day to open its day overview, then drill into the Day view

See [Month view](/help/scheduling/month-view) for details.

All three views show the same appointments and respect the same crew filter and search — choose the view that fits your current task.

## Drag a visit to another day

On a computer, pick a visit's box up with the mouse and drop it on another day or another half-hour slot. Jobsflow asks you to confirm — *"Move Sarah's visit to Thu, Sep 3?"* — and nothing is written until you tap **Move visit**.

![The confirm sheet after dropping a visit on the week grid](https://mintcdn.com/lawnstarter/gF1V5p5OtNCqvtEv/images/proflow/schedule-week/02-drag-to-reschedule-confirm-sheet-1440.png?fit=max&auto=format&n=gF1V5p5OtNCqvtEv&q=85&s=8a9114bfe97f1b4a8f8fc7712001c1f0)

A plain click still opens the visit, so dragging never gets in your way. See [Drag a visit to another day](/help/scheduling/rescheduling-jobs#drag-a-visit-to-another-day) for what can and can't be dragged.

## Reorder stops and add stops

Reordering a crew's stops is done from the **Day** view: switch to Day view, navigate to the day you want, then use the **Reorder stops** button. It's always available — if the day is showing several crews, Jobsflow asks which crew's route you want before the panel opens. See [Reordering stops](/help/routes/reordering-routes) for full instructions.

You can add a non-service stop straight from the week grid using the [Add menu on any empty slot](#add-work-from-an-empty-slot), or from the Day view — see [Daily crew schedules](/help/routes/daily-crew-schedules#add-a-stop) for details.

## Next steps

* [View daily schedules](/help/routes/daily-crew-schedules) for today's work
* [Month view](/help/scheduling/month-view) for the big picture
* [Optimize routes](/help/routes/optimizing-routes) to plan efficient driving routes
* [Complete appointments](/help/routes/completing-jobs) when work is done
* [Create appointments](/help/scheduling/creating-appointments) to add new work to the schedule
