# Archiving customers

> Hide customers you no longer work with while keeping their full history

## What archiving does

Archiving is the way to clean up your customer list when you stop working with someone — a customer who moved away, cancelled for good, or was added by mistake. Archiving is **not deleting**: nothing is permanently removed.

When you archive a customer, Jobsflow:

* **Removes them from your active customer list**, so your list only shows people you're currently working with
* **Unschedules their upcoming visits** and takes them off the calendar and route optimizer
* **Stops generating new recurring appointments** for their services
* **Keeps every record** — jobs, invoices, payments, quotes, and notes stay intact and viewable
* **Keeps their money where it was** — unpaid invoices stay on your [Money](/help/billing/money-overview) page and in your follow-up lists, their balance doesn't change, and the links you sent them keep working, so they can still view and pay

> [!NOTE]
>
> Archiving keeps the full history on record, including any outstanding balance — nothing is permanently deleted. If a customer comes back, you can restore them yourself with **Unarchive** — see [Bring a customer back](#bring-a-customer-back).

## Archive a customer

**1. Open the customer's Edit screen**

Open the customer's profile from **Customers** in the sidebar, then click the **Edit** button in the top-right corner.

**2. Click 'Archive customer'**

Scroll to the bottom of the Edit panel. Below the **Save** and **Cancel** buttons you'll find the **Archive customer** action.

**3. Review the confirmation**

A confirmation dialog summarizes what archiving will do, including how many upcoming visits will be unscheduled. If the customer still owes you money, a warning shows what they have unpaid so you don't lose track of the receivable.

![Archive customer confirmation dialog](https://mintcdn.com/lawnstarter/Zxfhdju18IYOpz4l/images/proflow/customer-archive/01-archive-confirm.png?fit=max&auto=format&n=Zxfhdju18IYOpz4l&q=85&s=13a7183fb84ace7d3b3ec9298a2e84d9)

When a customer has upcoming visits and money unpaid, both are called out together:

![Archive confirmation showing upcoming visits and an unpaid balance warning](https://mintcdn.com/lawnstarter/Zxfhdju18IYOpz4l/images/proflow/customer-archive/03-confirm-balance-and-visits.png?fit=max&auto=format&n=Zxfhdju18IYOpz4l&q=85&s=547c1c7031ebe8eecca13c1fc675523e)

**4. Confirm**

Click **Archive customer** to confirm. You'll be returned to the customer list, where the archived customer no longer appears among your active customers.

> [!WARNING]
>
> Archiving a customer isn't a write-off. Whatever they owe stays owed — their unpaid invoices keep showing on Money as **Unpaid** or **Overdue** until they're paid. If you've decided not to chase an invoice, archive the invoice itself instead (see below).

> [!NOTE]
>
> If you (or a teammate) happen to have one of the customer's job pages open when they're archived, Jobsflow won't leave you stranded on a job that no longer exists. The next time that page updates, it shows a **"That job is no longer available"** notice and returns you to your schedule.
>
> ![Returned to the schedule after the job's customer was archived](https://mintcdn.com/lawnstarter/Fq6PcTYJfwhXxIv7/images/proflow/gw-1768-job-detail-archive/01-redirected-to-schedule.png?fit=max&auto=format&n=Fq6PcTYJfwhXxIv7&q=85&s=95c44cd6efd0effd771968d48ddf9c5d)

## Viewing archived customers

Archived customers are hidden from your customer list by default. To see them, open the **All Statuses** filter at the top of the **Customers** list and select the **Archived** option. Archived customers then appear in the list, marked with an **Archived** badge in place of their usual status.

Because the status filter lets you pick more than one option, you can select **Archived** on its own to see only archived customers, or combine it with active statuses (like **Active** or **Lead**) to show archived customers alongside your current ones.

![Customer list filtered to show an archived customer](https://mintcdn.com/lawnstarter/8CSqXG9d9JScvJ9q/images/proflow/customer-archive/02-show-archived-list.png?fit=max&auto=format&n=8CSqXG9d9JScvJ9q&q=85&s=cb4fd710e9ab791809093a5a7d9b993f)

You can open an archived customer's profile to review their history at any time. The profile is **read-only** — the **Edit** button and the **+** that books a new job beside the Services heading are removed, and you can't change their properties, services, or appointments.

Their **billing history and invoices are the exception**: they stay fully viewable *and* usable, so you can keep settling the account after archiving.

## Settling an archived customer's balance

Archiving doesn't close the books. An archived customer's invoices work just like an active customer's, so you can still chase and settle what they owe:

* **Record a payment** when the money finally comes in — cash, check, or a Venmo, Cash App or PayPal transfer that landed after you archived them. Use **Record payment** on the invoice or on the Money page — see [Recording payments](/help/billing/tracking-payments)
* **Send a draft invoice** from the invoice itself. Their drafts and any charges still waiting to be invoiced are left off the [Ready to Invoice](/help/billing/sending-invoices-in-batch) page, the Ready to Invoice row on Money, and Home's count, so they're never sent in a batch
* **Add a charge or a credit** on their invoice for something you missed or want to take off — see [Invoices](/help/billing/invoices)
* **Archive the invoice** if you've decided not to pursue it: open the invoice, tap **⋯ More → Archive invoice**, and pick a reason such as **Customer won't pay** or **Not worth chasing**. That takes it off Money and your follow-up lists. The invoice stays open, and the customer can still pay it

Wherever one of their invoices appears — the invoice itself, the Invoices list, and their billing history — it carries an **Archived customer** tag beside their name, so you know at a glance. The tag is only for you; the customer's own copy of the invoice never shows it, and it comes off when you bring the customer back.

![An invoice wearing the Archived customer tag](https://mintcdn.com/lawnstarter/Pp0EjycKMmSq0cJn/images/proflow/archived-customer-tag/01-invoice-record-430.png?fit=max&auto=format&n=Pp0EjycKMmSq0cJn&q=85&s=7a0ddb2ecf3cd1b938008c9104a20bd1)

![The Archived customer tag on the Invoices list](https://mintcdn.com/lawnstarter/CE-gy_zbCzFVX5qV/images/proflow/archived-customer-tag/02-invoices-card-430.png?fit=max&auto=format&n=CE-gy_zbCzFVX5qV&q=85&s=4df1e766528db4e60be5399abc9e5f5b)

To get to their billing history, open the archived customer from the **Archived** filter and tap the balance row in the top card. Their balance updates as you go, exactly like an active customer's — see [Customer balances](/help/billing/customer-balances).

> [!NOTE]
>
> Because the balance keeps recalculating after archiving, the figure you see is always current. If the customer ever comes back and you [bring them back](#bring-a-customer-back), their account picks up with the right number rather than a stale one from the day you archived.

## Bring a customer back

Archiving isn't permanent. If a customer you'd written off calls again, you can restore them yourself — nothing needs to go through support.

**1. Find them under the Archived filter**

Open the **Customers** list, set the status filter to **Archived**, and tap the customer.

**2. Tap Unarchive**

On an archived customer's page the usual **Edit** button is replaced by a single **Unarchive** button at the top. That's the only action an archived profile offers, so it's hard to miss.

![The Unarchive button at the top of an archived customer's page](https://mintcdn.com/lawnstarter/Zxfhdju18IYOpz4l/images/proflow/customer-archive/04-unarchive-top-bar.png?fit=max&auto=format&n=Zxfhdju18IYOpz4l&q=85&s=00101bf8e0d5d9dd8be8eaea28d26640)

**3. They're back**

Jobsflow confirms with *"Customer unarchived."* and reloads the page as a normal customer profile — the **Archived** badge gives way to their live status, **Edit** returns, and the **+** for booking new work is back beside the Services heading.

![The customer's page after unarchiving](https://mintcdn.com/lawnstarter/Zxfhdju18IYOpz4l/images/proflow/customer-archive/05-unarchived-page.png?fit=max&auto=format&n=Zxfhdju18IYOpz4l&q=85&s=4f35a47ecd6c24610a04fce5a4b6f954)

Unarchiving restores the properties, services, and appointments that were archived along with the customer, so their history comes back intact. Their **Lead** or **Active** status is worked out again from scratch — see [Understanding customer status](/help/customers/customer-status).

> [!NOTE]
>
> Unarchiving is available to the same people who can archive in the first place. If you don't see the **Unarchive** button, your [role](/help/team/roles-and-permissions) doesn't include it — ask an admin or the business owner.

> [!NOTE]
>
> [Marketplace customers](/help/marketplace/marketplace-customers) can't be archived or unarchived in Jobsflow — their lifecycle belongs to the marketplace.

## Next steps

* [Understanding customer status](/help/customers/customer-status) — how active customers are automatically categorized
* [Viewing customer information](/help/customers/customer-history) — review a customer's full profile and history
* [Customer balances](/help/billing/customer-balances) — collect or settle an outstanding balance
