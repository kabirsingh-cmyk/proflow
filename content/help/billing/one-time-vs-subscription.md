# Per-service vs subscription billing

> Understand billing types

## Why this matters

Jobsflow offers two billing methods: per-service billing (bill when work is done) and subscription billing (bill on a schedule). Understanding the difference helps you choose the right approach for your business and customers.

## Per-service billing

Bill customers when work is completed.

**How it works:**

1. Crew completes the visit
2. Charges are created automatically — the service's own price, plus a separate charge for each of the job's standing charges and for every [charge you added on the visit](/help/routes/visit-charges)
3. Customer's balance updates immediately
4. Share the payment link with customers to view their balance

**Best for:**

* One-time jobs (spring cleanup, mulch installation)
* Customers who want to pay per visit
* Variable services where work isn't always the same

**Example:**

* Customer has weekly mowing service
* Crew completes mowing on Monday
* Billing line item created for \$40
* Customer balance shows the new charge

## Subscription billing

Bill customers on a recurring schedule, regardless of when individual visits are completed.

> [!NOTE]
>
> A **One-time** job is always billed per service — even when the service you start from is normally a subscription. The job wizard and the quote editor offer only per-visit billing for a one-time job, and a subscription job can't be switched to One-time on its own.

**How it works:**

1. Set up the service with a billing interval (weekly, monthly, quarterly, semi-annual, annual, or a custom every-so-many weeks or months). Jobsflow works out the recurring billing day for you — there's no extra input to fill in.
2. The first charge is added as soon as the job is created and waits in the customer's **Ready to Invoice** until you put it on an invoice. After that, on each billing date, Jobsflow **automatically** creates a charge for the subscription amount
3. Work is performed separately from billing — completing a visit does not create a charge for the base subscription service or for the job's standing charges (those are part of the recurring amount and are billed on its schedule). Any [charges you added on the visit itself](/help/routes/visit-charges), however, are still billed when the visit is completed

**Best for:**

* Flat-rate monthly services
* Customers who want predictable monthly bills
* Seasonal contracts billed monthly

**Example:**

* Customer pays \$160/month for weekly mowing
* You create the service on the 7th, so this month's $160 charge is added straight away, and Jobsflow automatically adds a $160 charge on the 7th of each month after that
* Work is performed weekly throughout the month
* Customer sees one monthly charge on their payment link

### Every billing period gets its own charge

The subscription charge is added once per billing period, every period — finishing a visit never takes its place. If a visit is completed partway through a month, its \*\*$0 "Service completed"** entry and that month's subscription charge both show up in the customer's **Billing History** under **Not sent yet**. The visit reads **Included** there too, not $0.

![The second month's subscription charge and a completed visit on the customer's draft](https://mintcdn.com/lawnstarter/brcHBW2cNpdCo8O0/images/proflow/billing/42-second-months-subscription-draft-on-billing-history-430.png?fit=max&auto=format&n=brcHBW2cNpdCo8O0&q=85&s=cb700eca45e783e49e12b3a6ee536dce)

Both go on the customer's draft invoice. The visit reads **Included** instead of a price, and the subscription charge shows the month's amount.

![The second month's draft invoice with the visit marked Included and the subscription charge](https://mintcdn.com/lawnstarter/brcHBW2cNpdCo8O0/images/proflow/billing/43-second-months-subscription-draft-record-430.png?fit=max&auto=format&n=brcHBW2cNpdCo8O0&q=85&s=c522dce8161b8fc414400a22c5bb3ab2)

You can change what an Included visit is called on the invoice — tap it, then **Edit title**. See [Rename an Included subscription visit](/help/billing/invoices#rename-an-included-subscription-visit).

### Seeing which visits a charge covered

Each subscription charge is named after the plan, with the day it was billed — for example *Weekly Pool Service · Billed Nov 18*. Under it, the invoice and the customer's Billing History list **Visits on this charge**: every visit of that job from the day the charge was billed up to the job's next billing day, each with where it stands — **Completed**, **Scheduled**, **Skipped**, or **Cancelled**. So a monthly plan billed on the 18th lists the visits from the 18th through the 17th of the next month, not the calendar month, and a plan billed every 4 weeks lists the four weeks of visits up to its next charge. See [Visits on this charge](/help/billing/invoices#visits-on-this-charge).

![Visits on this charge for a plan billed every 4 weeks](https://mintcdn.com/lawnstarter/O4Av5XWZe8uH-vqL/images/proflow/billing/custom-every-4-weeks-visits-on-this-charge-430.png?fit=max&auto=format&n=O4Av5XWZe8uH-vqL&q=85&s=e4d3d5adaeffabcaeef764be97364065)

A covered visit that shows on an older invoice after its plan charge went out on an earlier one reads, for example, *Covered by invoice #00011*.

## Billing intervals for subscriptions

The recurring billing day is set automatically — no extra input needed. For weekly, monthly, and annual intervals it follows the day you created the service; quarterly and semi-annual charges land on a fixed calendar cycle instead. Pick the interval that matches how the customer wants to be billed:

**Weekly**

* Billed on the same weekday each week — whichever weekday you created the service on
* Good for customers who pay weekly
* Example: Create the service on a Monday, the customer is billed every Monday after that

**Monthly**

* Billed on the same day of the month each month — whichever day you created the service on
* Most common for residential customers
* Example: Create the service on the 7th, the customer is billed on the 7th of each month

**Quarterly**

* Billed once every three months, on the **1st** of each calendar quarter — January 1st, April 1st, July 1st, and October 1st
* Good for customers on a quarterly maintenance plan
* Example: Create the service on March 15th, and the January–March charge is added straight away; the next charges land on April 1st, July 1st, October 1st, and so on

**Semi-annual**

* Billed twice a year, on the **1st** of each calendar half — January 1st and July 1st
* Good for spring/fall or open/close style contracts
* Example: Create the service on March 15th, and the January–June charge is added straight away; the next charges land on July 1st, then January 1st

**Annual**

* Billed on the same day of the year each year — whichever day you created the service on
* Good for seasonal contracts paid upfront
* Example: Create the service on March 1st, the customer is billed every March 1st

> [!NOTE]
>
> **Custom — every N weeks or months**
>
> * Pick **Custom**, then fill in **Every \[number] \[Weeks / Months]** — for example every **4** weeks, or every **6** months
> * Weeks can be any whole number from 1 to 52; months from 1 to 12
> * The first charge is added on the day the plan starts (the day you create the job or the quote is accepted), and every charge after that follows from that day: every 4 weeks means every 28 days, every 6 months means the same day of the month every sixth month
> * Good for customers on a 4-weekly cycle or a twice-yearly service contract
> * Example: Create the job on Tuesday, March 3rd with every 4 weeks, and the customer is billed March 3rd, March 31st, April 28th and so on
>
> Quarterly and semi-annual charges land on the same dates for every customer — the 1st of January, April, July, and October for quarterly, and the 1st of January and July for semi-annual. The date you created the service doesn't shift them. Weekly, monthly, annual, and custom intervals are the ones that follow your creation date.

> [!NOTE]
>
> A monthly plan (or a custom plan billed every few months) created on the 29th, 30th or 31st bills on the last day of any shorter month — Jobsflow says so wherever it names the billing day: *Bills on the 31st of each month (or the last day of a shorter month)*.

## When a plan bills

When you create a subscription job, the **Confirm and create job** screen and the **Job created** screen both show a **How this plan bills** note — the amount and billing day, when the first charge is added, and a reminder that nothing reaches the customer until you send it. See [Check the receipt and create the job](/help/getting-started/creating-jobs#how-to-create-a-job). Accepting a quote with a subscription service shows the same note.

![How this plan bills on the Job created screen](https://mintcdn.com/lawnstarter/dwIz3WTK4lvyeIjR/images/proflow/job-create/created-how-this-plan-bills.png?fit=max&auto=format&n=dwIz3WTK4lvyeIjR&q=85&s=a3157d0310a50d0cf4bbc12acf3305b9)

### Next and last charge on the job page

Once the plan is running, the job's **Service plan** section shows three rows:

* **Next charge** — when the next charge posts and its amount, for example *Posts on Nov 29 · \$1,100.00* (a weekly plan names the weekday too, such as *Thu, Nov 5*). It reads *None scheduled* when nothing more is due.
* **Last charge** — when the latest charge posted and its amount, for example *Posted on Oct 29 · \$1,100.00*. Underneath, a link opens where it sits — *On the draft — not sent yet* while it waits on the customer's draft, *Ready to Invoice* while it isn't on an invoice yet, or *On Invoice #00031* once sent. It reads *None yet* before the first charge.
* **Billing day** — for example *Bills on the 29th of each month*, *Bills every Monday* for a weekly plan, or *Every 4 weeks* for a custom plan.

![The Service plan rows on a job billed every 4 weeks](https://mintcdn.com/lawnstarter/UGcRUpZ6yGzWgdBl/images/proflow/job-create/job-page-billed-every-4-weeks-430.png?fit=max&auto=format&n=UGcRUpZ6yGzWgdBl&q=85&s=92e638da60ae3418b03fcd50a73706a0)

![A plan's next and last charge on the job page](https://mintcdn.com/lawnstarter/dwIz3WTK4lvyeIjR/images/proflow/job-page/service-plan-next-and-last-charge.png?fit=max&auto=format&n=dwIz3WTK4lvyeIjR&q=85&s=801b1bd3d9b26beb8ed60dd8d43a781b)

The customer's **Billing** page shows the same three rows for each of their plans, headed by the plan's name. The **→** beside **Service details** opens the **Edit service details** window, which repeats the next and last charge above the price fields.

These rows show amounts, so only team members who can see money see them. Everyone else sees the plan's billing day alone.

### When charges are ready to send

On the night a billing day comes round, the new charges wait on each customer's draft invoice — nothing is sent automatically. Jobsflow posts one update to your [Updates](/help/getting-started/updates) feed — **Your plan charges are ready to send**, for example *12 customers · \$13,200.00. Review and send.* — and tapping it opens the [Ready to Invoice](/help/billing/sending-invoices-in-batch). You get one update per night, never one per customer, and only team members who can view invoices see it.

## Set up per-service billing

Billing is set on the service template in your catalog, and every job created from it inherits it.

1. Open **Business** in the navigation drawer, then **Services**
2. Tap **Add service** to build a new one, or open an existing service and tap **Edit**
3. Set **Billing type** to **Per service**
4. Fill in the **Starting price**
5. Tap **Save**

![The Add your service form](https://mintcdn.com/lawnstarter/ouSFDKwmth3WUEd8/images/proflow/service-catalog/02-create-form-empty.png?fit=max&auto=format&n=ouSFDKwmth3WUEd8&q=85&s=372779242cf501126086ccd7cbfd89b1)

When visits are completed for jobs using this template, charges are created automatically.

## Set up subscription billing

1. Open **Business** in the navigation drawer, then **Services**
2. Tap **Add service**, or open an existing service and tap **Edit**
3. Set **Billing type** to **Subscription**
4. Pick the **Billing interval** that appears — **Weekly Charges**, **Monthly Charges**, **Quarterly Charges**, **Semi-annual Charges**, **Annual Charges**, or **Custom**. Custom opens an **Every** row: type a number and tap **Weeks** or **Months**
5. Fill in the **Starting price**
6. Tap **Save**

![A subscription service in the catalog](https://mintcdn.com/lawnstarter/Kb7yStqS6q5izSZd/images/proflow/service-catalog/23-show-page-subscription.png?fit=max&auto=format&n=Kb7yStqS6q5izSZd&q=85&s=4723b6dff90424d17bc39585ceab291a)

Charges for subscription services are created **automatically** on the recurring billing day each period. Weekly, monthly, annual, and custom subscriptions use the day you created the service; quarterly and semi-annual subscriptions charge on the 1st of the cycle month. Completing visits does not create subscription charges.

See [Your service catalog](/help/getting-started/service-catalog) for the rest of the form.

## Update pricing for a customer's service

Each customer's service has its own price, tax rate, and charges that can be updated independently.

To update pricing for a specific service:

1. Go to **Customers**
2. Click on the customer's name
3. Navigate to their property
4. Click on the service
5. Tap the **→** button in the top-right of the **Service details** section
6. Update the **Price** and **Tax rate** (and any **Charges**) in the **Edit service details** window, then tap **Save**

> [!NOTE]
>
> Billing type and billing interval are set when the service is created and cannot be changed afterward. If you need a different billing type, you'll need to cancel the existing service and create a new one.

## Combining both methods

You can use both billing types for the same customer:

**Example:**

* Weekly mowing: Per-service billing (\$40 per visit)
* Monthly fertilization: Subscription billing (\$60/month)

This gives you flexibility to match each service to the customer's preference.

## Viewing charges

For both billing types:

* Charges land on the customer's draft invoice and appear in their billing history (under **Not sent yet** until you send the invoice)
* Customer balance updates automatically
* Send the invoice so customers can view and pay it online
* On the invoice, a subscription visit that's covered by the plan shows an **Included** tag instead of a price, with the subscription named underneath
* A draft holding only covered visits has nothing to bill, so Jobsflow offers to send the visit's service report instead of an invoice — see [A draft of visits your plan already covers](/help/billing/invoices#a-draft-of-visits-your-plan-already-covers)

See [Sending invoices and reminders](/help/billing/sending-payment-links) for getting invoices to your customers.
