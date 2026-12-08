# Understanding customer status

> Track customer engagement with automatic status indicators

## What is customer status?

Every customer in Jobsflow carries an automatic status that tells you, at a glance, whether they're still a prospect or someone you've actually done work for. You never set it by hand — Jobsflow keeps it up to date as work is created.

## The two statuses

### Lead (amber)

Someone you haven't created any work for yet.

**What it means:**

* No job has ever been created for this customer

**Common examples:**

* A new enquiry that came in through your [contact form](/help/customers/contact-form)
* A contact you typed in so you wouldn't lose their number
* A customer with a quote or an assessment on the books, but no job yet — a quote is still the "thinking about it" stage

### Active (green)

Someone you've created work for.

**What it means:**

* At least one job exists for this customer

**Common examples:**

* A weekly lawn care customer on a recurring job
* A one-off clean-up you booked last spring — the job stays on record, so the customer stays Active
* A customer whose job you later cancelled — the work still happened (or was at least booked), so they don't drop back to Lead

> [!NOTE]
>
> A quote or assessment on its own never makes someone Active. The moment you accept the quote and it becomes a job, they flip to Active.

### Archived

**Archived** isn't really a third status — it's what happens when you [archive a customer](/help/customers/archiving-customers) you've stopped working with. Archived customers are hidden from your list by default and show a grey **Archived** badge in place of Lead or Active. [Unarchiving](/help/customers/archiving-customers#bring-a-customer-back) restores them and Jobsflow works out their Lead or Active status again from scratch.

## How status is calculated

The rule is deliberately simple:

* **Any job exists → Active**
* **No job exists → Lead**

The job's own state doesn't matter. An active job, a finished job, even a cancelled one all count — once you've booked work for someone, they're a customer, not a lead.

Jobsflow recalculates the status automatically whenever a customer is created and whenever a service is created, updated, or cancelled.

## Viewing customer status

### On the customer list

Open **Customers** in the sidebar. Every row shows:

* The status badge with its coloured dot (green **Active**, amber **Lead**)
* **Last Job** — the date of the most recent completed visit
* **Next Job** — the date of the next scheduled visit

Use the **All Statuses** dropdown to narrow the list. You can pick more than one option at a time, and the list updates instantly. Clear all selections to go back to the full list.

![The status filter dropdown on the customer list](https://mintcdn.com/lawnstarter/UIJ-gMIIFG0rL3Wf/images/proflow/customer-archive/02-show-archived-list.png?fit=max&auto=format&n=UIJ-gMIIFG0rL3Wf&q=85&s=5b610d49e66ee4c6d50d08187f96e9b4)

### On the customer page

The status badge sits right beside the customer's name at the top of their page.

![Active status badge beside the customer's name](https://mintcdn.com/lawnstarter/s2v5cNpIom_y3S5K/images/proflow/customer-detail/01-customer-overview.png?fit=max&auto=format&n=s2v5cNpIom_y3S5K&q=85&s=233f580cafe0cbfe9be330220d74c7a2)

## Status change examples

### Lead → Active

1. A prospect fills in your contact form — they arrive as a **Lead**
2. You send a quote; they're still a **Lead**
3. They accept, and Jobsflow creates the job — the badge flips to **Active**

### Active stays Active

1. A customer's recurring job is finished for the season and cancelled
2. They stay **Active**, because the work is on record. Archive them if you want them off your working list.

## Using status to manage your business

* **Filter by Lead** to see everyone you've quoted or captured but never booked — your follow-up list.
* **Filter by Active** to see the book of business you're actually servicing.
* **Ask the assistant** — if your **Support** chat is the [Jobsflow assistant](/help/support/contact-support#what-you-can-ask-the-assistant), *"Who are my leads?"* lists your leads right in the chat.
* **Sort by Last visit** (see [Sorting your customer list](/help/customers/adding-customers#sort-the-list)) to spot Active customers going quiet.

## Last and next visit dates

Alongside status, Jobsflow tracks two dates per customer:

* **Last Job** — the most recent completed visit
* **Next Job** — the next scheduled visit. A visit booked for today still counts until it's finished or becomes [overdue](/help/scheduling/overdue-jobs), even after its start time has passed

They appear on each customer row in a short format like "Feb 4", and they're what the **Next visit** and **Last visit** sort options order by.

## Next steps

* [View customer information](/help/customers/customer-history) to see the full customer page
* [Add new customers](/help/customers/adding-customers) to your business
* [Archiving customers](/help/customers/archiving-customers) to tidy your list
* [Create jobs](/help/getting-started/creating-jobs) to turn a lead into an active customer
