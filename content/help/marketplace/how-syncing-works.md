# How marketplace syncing works

> When marketplace customers, jobs, and payouts refresh in Jobsflow — and how to pull the latest right now

## Overview

Once a [marketplace account is connected](/help/marketplace/connecting-accounts), Jobsflow keeps a copy of that work so it sits on your schedule next to your own jobs. Syncing is **one-way**: the marketplace is the source of truth, and Jobsflow reads from it. Nothing you do in Jobsflow is pushed back out to the marketplace.

That's why marketplace records are read-only in Jobsflow — the real actions (starting, completing, rescheduling, cancelling, contacting the customer) happen in the marketplace app, and the result comes back to Jobsflow on the next sync.

## What comes across

| What | What you get in Jobsflow |
| - | - |
| Customer | First and last name, plus the service address. **No phone number or email** — you contact the customer in the marketplace app |
| Property | Address, map location, and any access notes the marketplace has on file. The map pin uses the location the marketplace sends; if a sync arrives without one, the property keeps the pin it already had, so it never drops off your map or route |
| Service | The service name, the **frequency** — how often the marketplace has it repeating — and the **payout**, what one visit of it pays you |
| Jobs (visits) | The day the visit is due and its status, on your calendar and daily route. The marketplace sets the **day**; Jobsflow fills in the start time and expected length — see [Where the start time comes from](/help/marketplace/marketplace-jobs#where-the-start-time-comes-from) |
| Job notes | The property's access notes and the customer's instructions for the job (*Please do not come before 10 am*), shown read-only in the visit's [**Job notes** briefing](/help/marketplace/marketplace-jobs#the-briefing) |
| Customer photos | Photos the customer sent with the job when they booked or asked for a quote. Jobsflow saves its own copy of each one and shows them in the visit's [**Booking photos**](/help/marketplace/marketplace-jobs#tabs-details-and-notes-when-there-are-notes) card |
| Money | Your full marketplace billing history — job earnings, tips, bonuses, fees, adjustments, and payout deposits — as locked entries on a customer record named after the marketplace, each dated the day the money moved on the marketplace |

## How often it refreshes on its own

You don't have to do anything to keep marketplace work current:

* **Every few minutes** — Jobsflow does a quick head-count check on each connected account: how many customers the marketplace has for you, against how many it has synced. If the two disagree, it pulls that account's whole book straight away. This is what catches a **brand-new customer** — the one that arrives with a job you just claimed — so they land in Jobsflow within a few minutes rather than waiting for the next full check. See [New customers arrive on their own](#new-customers-arrive-on-their-own).
* **Every 15 minutes** — Jobsflow re-reads each connected account's **customers, properties, services, and jobs**, so changes to work already on your books — a completion recorded in the marketplace app, a status change, a rescheduled visit, a changed access note — come across on their own.
* **Every night** — a full refresh runs in the early morning, local to your business, so your book is clean by the time you start the day. The nightly run also brings across your **earnings and payout deposits**.
* **Right after you leave for the app** — when you tap a button like **Open in LawnStarter** or **Complete in LawnStarter**, Jobsflow starts checking that one job much more often, so whatever you do in the app shows up in Jobsflow quickly without you asking. It watches closely for the first twenty minutes or so — long enough to cover the visit you just went off to handle — then keeps a slower watch on that job for several hours afterwards, in case the marketplace records your completion later in the day. After that it goes back to the normal 15-minute rhythm.

> [!NOTE]
>
> **The money side refreshes on a slower rhythm than your schedule.** The 15-minute check keeps your customers and jobs current; earnings and payout deposits come across with the nightly refresh, with a [**Full re-sync**](/help/marketplace/connecting-accounts#sync-status-and-a-full-re-sync), or when you tap **Refresh** on the marketplace record's [Billing History](/help/marketplace/payouts). So a deposit that lands mid-morning may not appear until you refresh or until that night.

> [!NOTE]
>
> The marketplace can't notify Jobsflow the instant something changes, so there's always a short lag. If you need the very latest, use **Refresh** below.

## New customers arrive on their own

When you claim a job in the marketplace app, that job's homeowner becomes a new customer on your marketplace account — and Jobsflow has to notice them before their visit can appear on your schedule. That's what the few-minute head-count check is for.

Here's what happens, without you doing anything:

**1. Jobsflow spots the difference**

The next head-count check sees the marketplace has one more customer than Jobsflow has synced.

**2. It pulls the account's book**

Jobsflow refreshes that whole account in the background — the same pull as a **Full re-sync**, just started for you. If you happen to have **Integrations** open you'll see the card switch to **Syncing…** and run its progress bar through, without anyone tapping anything.

**3. The customer and their work land**

The new customer appears in your customer list with their property, service, and visits, and the visits take their place on your calendar and daily route.

**4. You get an update**

A **New LawnStarter Customer!** update (naming whichever marketplace it came from) lands in your [Updates](/help/getting-started/updates) feed, with the customer’s name underneath — *Dana Whitfield was added to your customers from LawnStarter.* Tap it to open their page.

![The Updates drawer, where a new marketplace customer is announced](https://mintcdn.com/lawnstarter/f_fnPH5frvyodbDN/images/proflow/updates-drawer/drawer-open-430.png?fit=max&auto=format&n=f_fnPH5frvyodbDN&q=85&s=25cdf6302e6bb89dedcfd2241376442d)

> [!NOTE]
>
> **Connecting an account for the first time is silent.** That first import brings your entire existing book across at once, so Jobsflow deliberately doesn't announce every customer in it. Updates start once the account is set up and a genuinely new customer arrives.

The update goes to everyone on your team whose [role](/help/team/roles-and-permissions) lets them see customers, and arrives as a phone alert too if you've turned on [push notifications](/help/getting-started/push-notifications).

A check that finds no difference costs nothing and does nothing — the pull only happens when the counts actually disagree. It works the same in reverse: if the marketplace has **fewer** customers than Jobsflow has, the same refresh runs and clears out whatever is no longer yours — see [Work that disappears from the marketplace](#work-that-disappears-from-the-marketplace).

## Refresh one record now

Every marketplace-synced screen — customer, property, service, job, and the marketplace record's [Billing History](/help/marketplace/payouts) — shows a small **Last synced …** line with a **Refresh** link next to it.

![Last synced and Refresh on a marketplace customer profile](https://mintcdn.com/lawnstarter/jDtGj5yQaPmNy6Rw/images/proflow/platform-profiles/01-ls-customer-profile.png?fit=max&auto=format&n=jDtGj5yQaPmNy6Rw&q=85&s=0e104c92c22453850fdfbfca42b874ee)

Tap **Refresh** to pull that record's latest details straight from the marketplace. Nothing jumps around while it works: the **Last synced** time stays where it is, the small circular arrow beside it starts spinning, and the link itself reads **Syncing…** until the pull finishes and the timestamp updates.

* While it reads **Syncing…** the link can't be tapped again, so you can't set a second pull going on top of the first.
* Hover (or long-press) the timestamp to see the exact date and time of the last sync.
* If the refresh can't complete, the line turns into a short message with a **Try again** link.
* On a job, refreshing over and over is throttled — tap too fast and you'll see "Just refreshed — give it a moment before trying again." Wait a minute and try again.

On a **customer**, **property**, or **service** page the refresh pulls that customer's whole record — their properties, services, and visits — so one tap catches everything about them. On the marketplace record's **Billing History**, it pulls the latest earnings and payout deposits instead. See [Marketplace earnings & payouts](/help/marketplace/payouts).

### How old is "Last synced"?

The timestamp counts up on its own while you're looking at the page — *Last synced 12 seconds ago* becomes *13 seconds ago*, then rolls over to *1 minute ago*, *2 minutes ago*, and so on, without you reloading anything. So the age you see is always the real age, even if you've left the job open on your phone for a while.

![The Last synced line reading 1 minute ago on a marketplace job](https://mintcdn.com/lawnstarter/8ur_JOEc9j9Ugp4h/images/proflow/platform-last-synced-live/01-minute-label.png?fit=max&auto=format&n=8ur_JOEc9j9Ugp4h&q=85&s=df3a35dc850928e2e82ecb916cbc4796)

Hover or long-press the timestamp if you want the exact date and time instead of the "X ago" wording.

## Refresh everything for an account

To pull your entire marketplace book again rather than one record, use **Full re-sync** on the connected card under **Integrations**. See [Sync status and a full re-sync](/help/marketplace/connecting-accounts#sync-status-and-a-full-re-sync).

![Synced counts, last synced, and the Full re-sync control](https://mintcdn.com/lawnstarter/Sp1Htso-lPXcNaIe/images/proflow/platform-sync-state/01-panel-sync-state.png?fit=max&auto=format&n=Sp1Htso-lPXcNaIe&q=85&s=b5cbccd6cf923752064bd81ed2a79cd1)

A full re-sync runs in the background rather than making you wait: you get a confirmation right away and the records update over the next few minutes. While it runs, the **Full re-sync** control reads **Syncing…** with a spinning arrow and can't be tapped again, and it flips itself back to **Full re-sync** with **Last synced just now** when the pull finishes — no reloading needed.

![A LawnStarter card mid re-sync, showing Syncing…](https://mintcdn.com/lawnstarter/8ur_JOEc9j9Ugp4h/images/proflow/platform-sync-state/02-panel-syncing.png?fit=max&auto=format&n=8ur_JOEc9j9Ugp4h&q=85&s=954a59a29920d1b718108a9e1fa1b6e0)

Once Jobsflow has sized up your book, a progress bar shows how far the run has got — a percentage plus a tally like *12 of 27 customers synced* — and ticks up on its own about once a second while you watch.

![A LawnStarter card mid re-sync with a progress bar reading 12 of 27 customers synced](https://mintcdn.com/lawnstarter/8ur_JOEc9j9Ugp4h/images/proflow/platform-sync-state/03-panel-progress-bar.png?fit=max&auto=format&n=8ur_JOEc9j9Ugp4h&q=85&s=959e78b263b857fce2ab857d6e976cca)

If a run stops before it finishes, the card reads *The last full re-sync didn't finish.* with a **Try again** link. And if a run you asked for never gets going at all, the card doesn't sit on **Syncing…** indefinitely — it gives up after about half an hour and offers **Full re-sync** again. See [Sync status and a full re-sync](/help/marketplace/connecting-accounts#sync-status-and-a-full-re-sync).

> [!NOTE]
>
> **A card can start syncing on its own.** Jobsflow runs the same pull for you whenever its few-minute head-count check finds your marketplace book and your Jobsflow book out of step — usually because you just claimed a job. Seeing **Syncing…** on a card you didn't touch is normal; nothing is wrong, and there's no need to start another one on top of it.

## When something looks wrong

**1. Check the connection isn't expired**

Open **Business** in the sidebar, then **Integrations**. An expired connection stops syncing entirely until you reconnect — you'll also see an amber banner on Home. See [Reconnecting an expired account](/help/marketplace/connecting-accounts#reconnecting-an-expired-account).

**2. Refresh the record**

On the customer, job, or service that looks stale, tap **Refresh** next to **Last synced**.

**3. Run a full re-sync**

Still off? Tap **Full re-sync** on the account's card to pull the whole book again. It works in the background — the card reads **Syncing…**, then shows a progress bar counting your customers through, and updates itself when it's done. If it reads *The last full re-sync didn't finish*, tap **Try again**. If you've just reconnected the account, running it right away is fine — it will pick up everything that changed while the connection was down.

**4. Test the connection**

Use **Test** on the card to confirm Jobsflow can still reach the marketplace and is looking at the right account. See [Testing a connection](/help/marketplace/connecting-accounts#testing-a-connection).

> [!NOTE]
>
> A job that was cancelled on the marketplace side changes status in Jobsflow on the next sync; one that's no longer assigned to you disappears from it. Either way you don't need to clean it up by hand — see [Work that disappears from the marketplace](#work-that-disappears-from-the-marketplace).

## Why a marketplace job might not appear at all

A visit that's on your marketplace account but has *never* shown up in Jobsflow is a different situation from [one that vanished](#work-that-disappears-from-the-marketplace). Jobsflow only takes on work it can confidently put on your schedule, so a visit crosses over when **all** of these are true:

* **The job is yours.** Jobsflow takes on a job when the marketplace has **you** as the pro on it — or when one of its recent visits was assigned to you, which is how a job the marketplace has since cancelled keeps its history in your book even after it takes your name off it. Another pro's work never crosses over, and neither does an **offer still waiting for you to accept it**: work sitting in the marketplace's pool becomes yours once you claim it in the app, and syncs in from there. See [Available to claim](/help/marketplace/claiming-jobs).
* **The visit is assigned to you.** A visit the marketplace hasn't put a pro on yet, or has handed to a different pro, stays out of Jobsflow rather than sitting on your schedule as work you might not end up doing. If one you'd already seen becomes unassigned or moves to another pro, it's removed on the next sync.
* **The visit has a day.** The marketplace owns the date, so a visit with no day on it yet can't be placed on a calendar. It waits until the marketplace gives it one, then arrives on the next sync with your start time and length filled in — see [Where the start time comes from](/help/marketplace/marketplace-jobs#where-the-start-time-comes-from).

> [!NOTE]
>
> The job itself can be in Jobsflow while one of its visits isn't. If the service shows on the customer's page and most of its visits are on your calendar but one is missing, it's usually that single visit that isn't assigned or isn't dated yet — not the whole job.

**A visit dated far in the future stays out too.** Now and then the marketplace puts a placeholder date on a visit that's decades away (2042, for example). Jobsflow can't place a visit dated after January 2038 on your calendar, so it skips that one visit and keeps syncing the rest of your book. If a visit that's already on your schedule gets moved to a date like that, it stays on its last date and status in Jobsflow until the marketplace gives it a real date.

**A long cancellation or status note doesn't block a visit.** When the marketplace attaches a very long note explaining why a visit was cancelled or changed, Jobsflow keeps the start of the note and still brings the visit in.

If you believe a job meets all three and still isn't in Jobsflow, work through it in this order:

**1. Confirm it in the marketplace app**

Open the job in the marketplace app and check the marketplace shows **you** as the pro on it, that the visit is assigned to you, and that it has a date. That screen is the source of truth — Jobsflow can only show what the marketplace hands it.

**2. Run a full re-sync**

On the account's card under **Integrations**, tap **Full re-sync** to pull your whole book again. See [Refresh everything for an account](#refresh-everything-for-an-account).

**3. Compare the synced counts**

The card shows how many customers the marketplace has for you against how many Jobsflow has synced. If the two agree but the job still isn't there, the marketplace isn't handing that visit over yet.

![Synced counts and Last synced on a connected marketplace card](https://mintcdn.com/lawnstarter/Sp1Htso-lPXcNaIe/images/proflow/platform-sync-state/01-panel-sync-state.png?fit=max&auto=format&n=Sp1Htso-lPXcNaIe&q=85&s=b5cbccd6cf923752064bd81ed2a79cd1)

**4. Contact support**

If all three hold and a re-sync doesn't bring it in, [contact support](/help/support/contact-support) with the customer's name, the address, and the date the visit should be on. Support can check what the marketplace is actually sending for that customer and tell you which of the three conditions isn't met.

## Work that disappears from the marketplace

Syncing keeps Jobsflow matching the marketplace in both directions: it adds what's new **and** removes what's gone. If a customer, property, service, or visit is no longer on your marketplace account — the customer was reassigned, a duplicate visit was cleaned up, the job was pulled — the matching record disappears from Jobsflow on the next sync.

### Jobs that are no longer assigned to you

A visit only appears in Jobsflow while the marketplace has it assigned to **you**. If it stops being yours — taken off you, handed straight to another pro, or returned to the pool while it waits to be picked up — it's removed from Jobsflow on the next sync rather than being left on your schedule as something you still owe. Work that was never assigned to you doesn't sync in at all.

* A **cancelled** visit is different: it stays on your schedule marked **Cancelled**, so you keep the record.
* The removal happens even if the visit was already hidden in Jobsflow — for example because you'd [archived that customer](/help/customers/archiving-customers).
* If the same work is assigned back to you later, it syncs in again as a new job.

See [If a job goes back to the marketplace](/help/marketplace/marketplace-jobs#if-a-job-goes-back-to-the-marketplace).

### What's never removed

* Only **marketplace-synced** records are removed this way. Customers, properties, services, and jobs you created yourself in Jobsflow are never touched, and neither are records from a different marketplace account.
* **Your history is safe.** Past visits that have already aged out of the marketplace's recent window stay in Jobsflow, so your completed-work record and earnings history don't thin out over time.
* **Your earnings record is never removed.** The customer record named after the marketplace — the one that holds your [earnings and payout ledger](/help/marketplace/payouts) — isn't one of the marketplace's own customers, so this cleanup always skips it. Your money history stays put no matter how your customer book changes.
* If the marketplace can only be reached partway during a sync, Jobsflow skips the removal step entirely for that run rather than risk deleting work that's simply missing from a half-finished response.

> [!WARNING]
>
> Removals are permanent — a record that comes off the marketplace is deleted from Jobsflow, not archived. If the same work is later restored on the marketplace, it syncs back in as a new record.

When a customer is removed, any [update](/help/getting-started/updates) that pointed to them comes out of your feed as well. If you follow an old link to them anyway, Jobsflow opens your customer list with a short notice explaining that the customer isn't in your account anymore.

## Next steps

* [Marketplace jobs](/help/marketplace/marketplace-jobs) — what you can and can't do on a synced visit
* [Marketplace customers](/help/marketplace/marketplace-customers) — the read-only customer, property, and service pages
* [Marketplace earnings & payouts](/help/marketplace/payouts) — earnings and deposit history
