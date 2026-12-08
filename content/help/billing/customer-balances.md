# Customer balances

> See what a customer owes and everything they've been billed and paid

## Understanding balances

Pros see one figure for each customer: **Unpaid** — everything on their sent invoices and drafts that isn't paid yet, plus any charges waiting in Ready to Invoice. When nothing is owed it reads **Nothing unpaid**.

Money the customer has on their account — credit or a paid deposit — is shown beside it, for example *Unpaid $120.00 · $25.00 credit*. It's never subtracted from the Unpaid figure, because it only counts once you apply it to an invoice. See [Credit and deposits are held until you apply them](/help/billing/how-billing-works#credit-and-deposits-are-held-until-you-apply-them).

The figure updates the moment you add a charge, add a credit, or record a payment.

> [!NOTE]
>
> **The marketplace's own record is the one exception.** If you've [connected a marketplace account](/help/marketplace/connecting-accounts), the customer record named after that marketplace — **LawnStarter**, for example — holds your earnings and payout history instead of charges you collect. See [Marketplace earnings & payouts](/help/marketplace/payouts).

## See who owes you

The **Customers** list shows **Unpaid \$85.00** beneath the name of every customer with money to collect. To put the biggest amounts at the top, choose the **Highest unpaid** sort.

![Unpaid amounts on the customer list](https://mintcdn.com/lawnstarter/sYalOyzWknK1Y_3R/images/proflow/customer-list/01-owed-lines.png?fit=max&auto=format&n=sYalOyzWknK1Y_3R&q=85&s=96c16dfed295856336ed0d7b5c2e4663)

## View a customer's balance

Open the customer from the **Customers** list. The top card shows their **Unpaid** figure — for example *Unpaid $86.60*, or *Nothing unpaid* — with their **Lifetime value** beneath it. If the customer has deposits waiting to be added to an invoice, a line like *Deposits held · $500.00* sits under it — held deposits are kept apart from what's unpaid. Tap that row to open their billing history.

![Customer page with the Unpaid row](https://mintcdn.com/lawnstarter/bkH7n4NBO6292quJ/images/proflow/billing/14-customer-detail-with-balance.png?fit=max&auto=format&n=bkH7n4NBO6292quJ&q=85&s=07ec77f48a8aafc31aebc5b046b44ba6)

## Billing history

The **Billing History** page shows the customer's name and their **Unpaid** line at the top (with any credit beside it), then everything they've been billed and paid. Two buttons sit at the top: **Create invoice** and **More**.

![Billing History with charges waiting in Ready to Invoice](https://mintcdn.com/lawnstarter/rhetxLCqUO-N6BAI/images/proflow/billing-history/ready-to-invoice-430.png?fit=max&auto=format&n=rhetxLCqUO-N6BAI&q=85&s=f61fbc804ea17620a348103716dc9533)

### Service plans

If the customer has an active subscription plan, a **Service plan** section (**Service plans** when there's more than one) sits above the history. Each plan shows:

* **Next charge** — when the next charge posts and how much, for example *Posts on Dec 1 · \$120.00*
* **Last charge** — when the last one posted, with the invoice it's on (or *On the draft — not sent yet*, or *Ready to Invoice*)
* **Billing day** — the day of the month the plan bills
* **Paid through** — the last day the customer has paid for, or *Not yet · #00006 unpaid* while a plan charge is still unpaid

See [Next and last charge on the job page](/help/billing/one-time-vs-subscription#next-and-last-charge-on-the-job-page).

### Ready to Invoice

New charges — from finished visits, a service plan's billing day, or a charge you add — wait in the **Ready to Invoice** group until you put them on an invoice. The group's header sums it up, for example *2 charges · \$980.73 Ready to Invoice*. Nothing here has been sent to the customer.

Each charge shows its price before tax — the same amount you'll see on the invoice. A discount sits directly under the charge it comes off. When there's tax, the group's foot adds it up: **Subtotal**, any **Discount**, **Tax**, and the **Next invoice** total.

A payment you record toward everything the customer owes can pay part of a charge that's still waiting here (oldest charges first). That charge then shows what's left on it, before tax like the charge itself — for example *$30.00 left of $45.00* — and the group's header counts only the unpaid part, for example *2 charges · $30.00 unpaid of $90.00*.

![A part-paid charge in Ready to Invoice showing what's left](https://mintcdn.com/lawnstarter/52XbKbtK0OCEHcUp/images/proflow/billing-history/ready-charge-part-paid-430.png?fit=max&auto=format&n=52XbKbtK0OCEHcUp&q=85&s=600288a3632db26667453eb09cb35947)

A charge that a recorded payment pays **in full** doesn't stay here — Jobsflow puts it on a new invoice marked **Paid**, without sending anything. See [Paying for work that isn't on an invoice yet](/help/billing/tracking-payments#paying-for-work-that-isnt-on-an-invoice-yet).

**1. Tap Create invoice**

At the top of Billing History, tap **Create invoice**. Jobsflow puts every charge in Ready to Invoice on a new draft and opens it.

![Create invoice opens the new draft](https://mintcdn.com/lawnstarter/52XbKbtK0OCEHcUp/images/proflow/billing-history/create-invoice-opens-the-draft-430.png?fit=max&auto=format&n=52XbKbtK0OCEHcUp&q=85&s=1a9804c0b7565beb8a9256af7733081a)

**2. Review and send**

Check the draft, change anything you need, and send it. See [Managing invoices](/help/billing/invoices) and [Sending invoices and reminders](/help/billing/sending-payment-links).

Back on Billing History, the draft sits open at the top — **Draft invoice**, with its **Draft Invoice** pill and a line like *\$980.73 · Created Nov 11*. A customer can have more than one draft at a time.

The draft's group lists its charges exactly as the draft does — in the same order, at the same prices before tax, with each discount under the charge it comes off. When the draft has tax, its foot shows **Subtotal**, any **Discount** and **Tax**, ending with **Total** — what the customer will be asked to pay. The **Tax** line names the rate — for example *Tax (8.25%)* — only when every charge carries that same rate; when charges are taxed at different rates (a charge at 0% counts), it simply reads **Tax**. A discount is never counted as money paid: if part of the draft has been paid, the *left of* line measures it against that Total.

![The draft open at the top of Billing History](https://mintcdn.com/lawnstarter/fe8zO-eHtdTrZS0b/images/proflow/billing-history/draft-open-at-the-top-430.png?fit=max&auto=format&n=fe8zO-eHtdTrZS0b&q=85&s=13f077393109605b34ed57964c08e877)

> [!NOTE]
>
> **Create invoice** isn't shown for a marketplace customer, an archived customer, or while [invoicing is turned off](/help/billing/how-billing-works#turn-off-invoicing). If you leave a new draft without adding anything to it, Jobsflow discards it for you.

### Edit or delete a charge in Ready to Invoice

Tap a charge in Ready to Invoice to open **Charge Details**. A charge's details show its status: **Ready to Invoice** while it waits, or — once it's on an invoice — that invoice's pill and line, for example **Partially Paid** with *$20.00 left of $200.00 · Due Nov 25*. Two buttons sit at the bottom:

* **Edit this charge** — change the title, amount, or tax (a percentage). Tap **Save** and the charge updates in place.
* **Delete charge** — Jobsflow asks first, for example *"Delete the 1.5" Union, \$45.00? Vertex won't be charged for it."* You can add a short note saying why. Tap **Delete charge** to confirm.

![Charge Details for a charge in Ready to Invoice](https://mintcdn.com/lawnstarter/bkH7n4NBO6292quJ/images/proflow/billing-history/charge-details-ready-430.png?fit=max&auto=format&n=bkH7n4NBO6292quJ&q=85&s=59926338547055e870d245e1a30f3a37)

![Editing the charge](https://mintcdn.com/lawnstarter/Yn8EuYPCY6oqDkpb/images/proflow/billing-history/charge-details-edit-sheet-430.png?fit=max&auto=format&n=Yn8EuYPCY6oqDkpb&q=85&s=19b16de535edb30f4165a959d8ba0978)

![The Delete charge confirmation, with a note](https://mintcdn.com/lawnstarter/DjPwv2z55-e9FsOr/images/proflow/billing-history/charge-details-delete-sheet-430.png?fit=max&auto=format&n=DjPwv2z55-e9FsOr&q=85&s=83db9b40d8875085c08f3a5d37354edc)

After deleting, a message with **Undo** appears at the top of the screen and stays there until you dismiss it or something replaces it. Tap **Undo** to bring the charge back. A deleted charge still shows under **All activity**, marked *Deleted* with the day and your note.

![The Undo message after deleting a charge](https://mintcdn.com/lawnstarter/bkH7n4NBO6292quJ/images/proflow/billing-history/charge-details-deleted-undo-toast-430.png?fit=max&auto=format&n=bkH7n4NBO6292quJ&q=85&s=b4772bd82671db32a603142a2105855c)

![A deleted charge and its note in All activity](https://mintcdn.com/lawnstarter/OocUez5jpfzFRmRX/images/proflow/billing-history/deleted-charge-in-all-activity.png?fit=max&auto=format&n=OocUez5jpfzFRmRX&q=85&s=04259d6c2cbbc82ae3594d4f214d5572)

**Percentage discounts follow what's left.** When the visit the charge came from has a percentage discount — one set on that visit, or one set on the job for every visit — Jobsflow works the discount out again on the visit's remaining charges, tax share included. For example, a visit with a $100.00 mow and a $50.00 edging charge at 10% off takes $15.00 off; delete the edging and the discount becomes $10.00. Tap **Undo** and the discount is worked out again with the charge back. A dollar-amount discount, a discount already on an invoice, and other visits' discounts keep their amount.

**A visit's discount stays with the visit.** Jobsflow files a visit's discount under the visit's largest charge — never under a \$0 *Service completed* line, so the discount always reaches the customer's invoice. If you delete the charge the discount sat under while it's still waiting to be invoiced or on a draft, the discount moves to the visit's next charge rather than disappearing, whether it's a percentage or a dollar amount; it only goes when the visit's last charge does. **Undo** moves it back. A discount on an invoice you've already sent goes with its charge.

You can also delete a charge from **Charge Details** when it's already on a sent invoice that isn't fully paid. Jobsflow won't delete the last charge on an invoice, or take an invoice below what the customer has already paid. See [Delete a charge](/help/billing/invoices#delete-a-charge) for how it works on the invoice itself.

Tap **Cancel** to close Charge Details without changing anything.

### More

Tap **More** for the other things you can do from here:

* **Record payment** — see [Recording payments](/help/billing/tracking-payments)
* **Add charge** — *Goes to Ready to Invoice*, ready for the next invoice
* **Add credit** — held on the customer's account until you apply it to an invoice

![The More sheet on Billing History](https://mintcdn.com/lawnstarter/7GHjavy6avpUKzEr/images/proflow/billing-history/more-sheet-430.png?fit=max&auto=format&n=7GHjavy6avpUKzEr&q=85&s=f3a2e3470dde35cae095593d07174424)

![A credit added from More](https://mintcdn.com/lawnstarter/bkH7n4NBO6292quJ/images/proflow/billing-history/credit-added-430.png?fit=max&auto=format&n=bkH7n4NBO6292quJ&q=85&s=e659046f0441be48b9d9d6dfeea60703)

### Tabs

Below, pick what to see:

* **Invoices** — one card per invoice with its status pill — the same **Unpaid**, **Partially Paid**, **Paid** and so on as everywhere else (see [Invoice states](/help/billing/invoices#invoice-states)). Under the invoice number, a short line gives the amount, when it's due or was paid, and how it went out — for example *$1,200.00 · Due Nov 25 · Oct 20 via text*, or *Delivered* / *Delivery failed* once the carrier answers. Tap a card to open or close it and see its charges and payments — every payment is its own row, for example *Venmo payment, $120.00 · Oct 22* — or tap its header to open the invoice. Opening one card doesn't close another.
* **All activity** — every charge, discount, credit, payment, tip and refund
* **Payments**
* **Credits** — credits you've added. A discount — from a quote, a job or a visit — is filed as a **Discount** under **All activity**, never as a credit

![Invoice groups collapsed](https://mintcdn.com/lawnstarter/DjPwv2z55-e9FsOr/images/proflow/billing-history/01-groups-collapsed.png?fit=max&auto=format&n=DjPwv2z55-e9FsOr&q=85&s=38a8b56caa144c53f27953a049897b70)

![Two invoice groups open at once](https://mintcdn.com/lawnstarter/DjPwv2z55-e9FsOr/images/proflow/billing-history/02-two-groups-expanded.png?fit=max&auto=format&n=DjPwv2z55-e9FsOr&q=85&s=9a72fe791b46de83df09a107083ed2ed)

For a customer with two or more properties, each charge also shows the street of the property it belongs to.

An archived invoice's card reads *Archived · $X*, or *Bad debt · $X written off* if you archived it as bad debt.

A deposit's card keeps its name — *Deposit #00031* — even after you refund it. A refunded deposit reads **Refunded**, with the refund's own line under its number, for example *Refunded Nov 22 · \$100.00 · Zelle*, and the customer doesn't owe anything for it. On the **Payments** tab, a refunded payment's row ends with the same line.

![A refunded deposit in Billing History](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/63-refunded-deposit-billing-history-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=68991e625a8061dc7325f7e4253b5284)

![The refund on the Payments tab](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/64-refunded-deposit-payments-tab-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=79d58bd22a80691bd021612959458b30)

### Visits on this charge

Under each subscription charge, Jobsflow lists **Visits on this charge** — every visit of that job the charge paid for, from the day it was billed up to the job's next billing day, with where each one stands today: **Completed**, **Scheduled**, **Moved**, **Skipped**, or **Cancelled**. A visit that was moved shows *Rescheduled from Nov 5* (only you see this, never the customer). The list is worked out each time you open the page, so it always reflects the latest — nothing is added to the customer's bill. The same list appears under the charge on the invoice; see [Managing invoices](/help/billing/invoices).

### Period and search

The chip at the top sets the period (**Year to date**, **This month**, **All time**, a custom range, and more). Tap the magnifying glass to search the history. **Ready to Invoice** and your drafts always show, whatever the period or search.

### Entry details

Tap a payment to open its [payment details](/help/billing/tracking-payments#payment-details), where you can edit or remove a payment you recorded. Tap a charge, credit, or tip to see its full breakdown — subtotal, tax, total, whether it's paid, and what it was applied to.

## Add charges, credits, and payments

* **Add a charge or credit** — from **More** on Billing History, or on a draft or unpaid invoice with **Add charge** / **Add credit**. See [Edit an invoice](/help/billing/invoices#edit-an-invoice).
* **Record a payment** — tap **Record payment** in **More**, on Money, or on the invoice. See [Recording payments](/help/billing/tracking-payments).
* **Send an invoice** — tap **Create invoice**, then send the draft. See [Sending invoices and reminders](/help/billing/sending-payment-links).

## Archived customers

An [archived customer](/help/customers/archiving-customers) keeps their money. Their billing history still opens — with an **Archived customer** tag beside their name — their unpaid invoices stay on Money, and their invoice links keep working, so you can still collect and record payments.

![The Archived customer tag on billing history](https://mintcdn.com/lawnstarter/uBA-zxruJ1jW1XG_/images/proflow/archived-customer-tag/03-billing-history-430.png?fit=max&auto=format&n=uBA-zxruJ1jW1XG_&q=85&s=b051870115a342b16ac23693afff7c4a)
