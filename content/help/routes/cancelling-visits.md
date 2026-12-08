# Cancelling a visit

> Call off one visit — or the whole job — and decide what happens to the work already on it

## Overview

Sometimes a visit doesn't happen. The customer is away, the weather turns, the gate is locked, the holiday lands on the service day. Cancelling takes that one visit off the books and leaves the rest of the job's schedule exactly where it is.

Cancelling is the only way to call off a visit. There's no separate "skip" — one action covers it, and it asks you the one question that actually matters: *what should happen to the work already sitting on this visit?*

> [!NOTE]
>
> If you just need the work on a different day, [reschedule](/help/scheduling/rescheduling-jobs) it instead. Rescheduling keeps the visit and moves it; cancelling ends it.

## Cancelling one visit

**1. Open the visit and tap ⋯ More**

Open the visit from your schedule, the calendar, Home, or the job page, and tap the outlined **⋯ More** button beside the main action.

![The More sheet on a visit](https://mintcdn.com/lawnstarter/UrfyVUoGftGcaLzD/images/proflow/overdue-jobs/08-visit-more-sheet.png?fit=max&auto=format&n=UrfyVUoGftGcaLzD&q=85&s=f8c4eebe7afd84114bbe774eb8d01247)

**2. Tap Cancel this visit**

It's second from the bottom of the sheet, with a line underneath naming the dates involved — *Just this one — Fri, Aug 28. Your next visit is scheduled for Fri, Sep 4.* — so you know what you're ending and what's still standing before you tap.

If this is the last visit on the books, the line reads *Just this one — Fri, Aug 28. There are no other visits scheduled.*

**3. Confirm**

A sheet slides up headed **Cancel this visit?**. Tap the solid **Cancel this visit** to go ahead, or **Keep the visit** to back out — nothing is written until you confirm.

![The cancel sheet with nothing to move](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/01-sheet-no-items.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=c15103fd6835076e3b50e4defe6c77c0)

The visit is now marked **Cancelled** and the page re-renders into the cancelled state.

![A cancelled visit](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/02-cancelled-from-sheet.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=a11b1c28695fd8cf35eae11fc65a6296)

> [!NOTE]
>
> Cancelled a visit you'd already started? The clock stops on its own and the time you worked is kept on the visit — see [If the visit is called off while the clock is running](/help/routes/timing-a-visit#if-the-visit-is-called-off-while-the-clock-is-running).

## If someone else got there first

Two people on the same job at the same time is normal — you open the cancel sheet in the truck while the office completes, reschedules or cancels that very visit from the desk.

When you confirm, Jobsflow checks the visit is still scheduled before writing anything. If it isn't, the sheet closes and you get a warning instead of a confirmation:

> This visit is no longer scheduled — nothing was cancelled.

Nothing is written, and in particular **the rest of the job is left alone** — a cancel aimed at one visit never widens into the whole job because that visit had already gone. Reload the page to see where the visit actually ended up.

## Moving charges and notes forward

If the visit has **its own** [charges](/help/routes/visit-charges) or notes on it, **and** another visit is already scheduled, the sheet asks what to do with them rather than quietly throwing them away:

> This visit has Hedge trim · \$35.00 and notes on it. Move them to the next visit — Fri, Sep 4?

![The cancel sheet asking about the visit's charges](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/04-sheet-with-items.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=c4647ec103124c0ac6c9cd71b12c71e6)

You get two answers:

* **Move to next visit** — the charges and your notes are re-parented onto the next scheduled visit. They'll be billed when *that* visit is completed. The cancelled visit records why: *Items moved to Fri, Sep 4.*
* **Don't charge for them** — the visit is cancelled and the charges go with it.

![After moving the items to the next visit](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/05-cancelled-items-moved.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=ee92c245dacbb0ca77c38a89105d51ff)

> [!NOTE]
>
> The question is only ever asked about the visit's **own** charges. A standing charge on the job rides every visit anyway, so it isn't something to move — which is why most cancels ask nothing at all and go straight to the confirm.

## Nothing is billed for a cancelled visit

Jobsflow bills a visit when it's **completed**, so a cancelled visit never creates a charge. That's true whether or not you moved the charges forward — if you moved them, they're billed once, when the next visit completes.

![A cancelled visit creates no charge](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/06-cancelled-not-charged.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=360eec4e40fe7884e2cc2c564d04022e)

## Offering a credit on a subscription job

Customers on a **subscription** job are billed on their own schedule, whether or not a particular visit happened. So after cancelling a visit on a subscription job, Jobsflow offers you the chance to put that right:

> **Add a credit?**
> Sarah is billed monthly, so this still bills.

![The credit offer after cancelling a subscription visit](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/07-credit-offer.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=69814df2fbb83b223fc4fec5a441677b)

Tap **Add a credit** and the credit form opens against that customer, with the title already filled in — *Cancelled visit · Fri, Aug 28* — so the ledger row says what it's for. Set the amount and save.

![The credit form prefilled from the cancel](https://mintcdn.com/lawnstarter/sOV8qXZ1o1zeAsOY/images/proflow/visit-cancel/08-credit-form-prefilled.png?fit=max&auto=format&n=sOV8qXZ1o1zeAsOY&q=85&s=989871518cd48ac1f4ebd3b99c75a529)

Tap **Not now** if you'd rather leave the billing alone. Nothing is credited automatically — the offer is a prompt, never an action taken on your behalf.

See [Customer balances](/help/billing/customer-balances) for how credits show up on the account.

## Cancelling the whole job

**Cancel job** is the last row of the **⋯ More** sheet, in red. It ends the job, not just this visit. You'll find it on upcoming visits, on a completed visit while its job is still active, and on the job page's **⋯** sheet — every one opens the same window.

![The Cancel job window](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/09-cancel-job.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=d99ed49caed6014bc23ac7022b080b2c)

* Every **upcoming** visit for the job is cancelled
* Past completed visits and the invoices for them are untouched
* A visit someone was in the middle of working has its [clock stopped](/help/routes/timing-a-visit#if-the-visit-is-called-off-while-the-clock-is-running), and the time already worked is kept on it
* You can add an optional reason, up to 191 characters

Tap **Cancel job** to confirm, or **Keep the job** to back out.

![The job cancelled](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-cancel/10-job-cancelled.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=04846b6883d0f3e996917dbfb78dde8a)

> [!WARNING]
>
> Cancelling a job can't be undone. To start the work up again you'd create a new job for the customer.

## What a cancelled visit looks like

A cancelled visit keeps the same page, but everything that captures work drops away — no timer, no briefing, no checklists, no charge row. There's nothing to do on it any more.

The **Visit** tab leads with **Why it was cancelled**:

![A cancelled visit's Visit tab](https://mintcdn.com/lawnstarter/B6P4wpkmaug3mgqY/images/proflow/visit-page/33-cancelled.png?fit=max&auto=format&n=B6P4wpkmaug3mgqY&q=85&s=3e38a1a124af67bbaf2a080ccabc150c)

* The note Jobsflow recorded — for example *Items moved to Fri, Sep 4* — or the reason entered when the job was cancelled
* *No reason was recorded.* when there's nothing to say
* The history line underneath: *Cancelled by Callie Gates · Wed, Aug 26*

The header still shows the customer and property rows, so you can still reach the customer about a visit you called off this morning. The [History card](/help/routes/timing-a-visit#the-history-card) at the bottom of the tab holds the full log.

> [!NOTE]
>
> Visits marked **Skipped** on older jobs still show correctly wherever they appear — that status is part of your history. New visits are cancelled rather than skipped.

## Cancelling from the day's list

You don't have to be on the visit page. Overdue visits can be cleared the same way — open the visit from [Overdue Jobs](/help/scheduling/overdue-jobs), tap **⋯ More → Cancel this visit**, and the list drops it.

![The overdue list after cancelling](https://mintcdn.com/lawnstarter/DQUWPlzb7O4ucvwb/images/proflow/overdue-jobs/11-overdue-list-empty-after-cancel.png?fit=max&auto=format&n=DQUWPlzb7O4ucvwb&q=85&s=c88e80a63cca3b2cb773269ba5e1e100)

## Who can cancel

Cancelling a visit needs the cancel permission, and only on a visit assigned to a crew you work. Roles that can't cancel don't see the row in the sheet at all. **Cancel job** needs permission over the job itself. See [Roles and permissions](/help/team/roles-and-permissions).

Marketplace visits can't be cancelled from Jobsflow — that happens in the marketplace app. See [Marketplace jobs](/help/marketplace/marketplace-jobs).

## Next steps

* [Rescheduling jobs](/help/scheduling/rescheduling-jobs) — move a visit instead of ending it
* [Charges on a visit](/help/routes/visit-charges) — what gets moved forward
* [Managing services](/help/customers/managing-services#cancel-job) — every place you can cancel a job from
