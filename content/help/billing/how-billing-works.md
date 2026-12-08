# How billing works

> Understand billing line items, invoices, and customer balances

## Overview

Jobsflow tracks all charges and credits on each customer's account using **billing line items**. New charges wait in the customer's **Ready to Invoice** list until you put them on an invoice and send it, so nothing reaches a customer without your say-so.

## The billing workflow

1. **Charges are created** — when work is completed, on a subscription's billing day, or when you add one
2. **They wait in Ready to Invoice** — on the customer's [Billing History](/help/billing/customer-balances#ready-to-invoice). Nothing is billed yet
3. **You create an invoice** — tap **Create invoice** on their Billing History to put every ready charge on a new draft, bill a visit straight from its [service report](/help/routes/sending-service-reports), or send many customers at once from the [Ready to Invoice](/help/billing/sending-invoices-in-batch) page
4. **You send it** — by text, email or print. See [Sending invoices and reminders](/help/billing/sending-payment-links)
5. **The customer pays** — by card online through Stripe, or by cash, check, Venmo, Cash App, PayPal and the like, which you record
6. **The invoice is marked paid** — once nothing is left to pay

> [!NOTE]
>
> To accept card payments online, [connect your Stripe account](/help/billing/stripe-setup) first.

> [!NOTE]
>
> **Bill your customers somewhere else?** You can turn on **I don't invoice in Jobsflow** so visits stop creating charges and billing is hidden. See [Turn off invoicing](#turn-off-invoicing).

## Invoice states

* **Ready to Invoice** — charges waiting to go on an invoice. They aren't an invoice yet.
* **Not Yet Sent** — a draft you've created. It has no number, and the customer can't see it.
* **Unpaid** — sent and waiting to be paid. Once some money has landed, the invoice still reads **Unpaid** and shows what's left.
* **Unpaid · Overdue** — sent, unpaid, and past its own due date.
* **Paid** — nothing left to pay.
* **Refunded** — the money you recorded for it was given back.
* **Archived** — you've stopped chasing it. It's hidden from the customer.

See [Managing invoices](/help/billing/invoices) for finding, editing, archiving, and deleting invoices.

## When billing line items are created

### Per-service billing

When you complete an appointment for a per-service customer:

1. Crew marks the appointment as complete
2. A billing line item (charge) is created automatically
3. Amount is based on the service price
4. Tax is calculated and added based on the service's tax rate
5. The charge waits in the customer's **Ready to Invoice** list until you invoice it

![Before completing a per-service appointment](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/20-per-service-before-complete.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=ce1277e143e4a9b73729af149b860e6f)

![Completion form for a per-service appointment](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/21-per-service-complete-form.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=48f5d39f0d0deff3aef049e4afbc149c)

![Appointment marked as completed](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/22-per-service-completed.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=5de5add6b1e9c07accc737dc45278994)

![Billing entry created automatically after completion](https://mintcdn.com/lawnstarter/pOorbYnDstzhmHwV/images/proflow/billing/23-per-service-billing-page-balance.png?fit=max&auto=format&n=pOorbYnDstzhmHwV&q=85&s=82cd874514f90d6b16b44adb91518b33)

### Subscription billing

For subscription services, billing line items are created **automatically** by Jobsflow on each billing day — the day you created the job (the 1st of the period for quarterly and semi-annual plans). Unlike per-service billing, subscription charges are not created when appointments are completed — they are created on the billing schedule regardless of whether appointments were performed. Completing a subscription appointment still records a **\$0 "Service completed" entry** in the billing history so the visit is tracked, but it does not add a charge for the base service — the recurring charge appears separately on its billing date. Note that any [**charges** you add to a single visit](/help/routes/visit-charges) (extra work, materials, add-ons) *are* still billed when that visit is completed.

![Before completing a subscription appointment](https://mintcdn.com/lawnstarter/pOorbYnDstzhmHwV/images/proflow/billing/24-subscription-before-complete.png?fit=max&auto=format&n=pOorbYnDstzhmHwV&q=85&s=d2b8d60adb5bdeaa580687616b714c4b)

![Completion form for a subscription appointment](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/25-subscription-complete-form.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=7f4a831ce21cb327c0ac11c5dc87829b)

![Subscription appointment marked as completed](https://mintcdn.com/lawnstarter/_LneHUdvrrdqHiQ0/images/proflow/billing/26-subscription-completed.png?fit=max&auto=format&n=_LneHUdvrrdqHiQ0&q=85&s=d87e74553c6469d7a2b4f8e37590889c)

![Completing a subscription appointment records a \$0 visit entry — no charge is added](https://mintcdn.com/lawnstarter/o8e-UuviJGKc29Or/images/proflow/billing/27-subscription-billing-page-no-charge.png?fit=max&auto=format&n=o8e-UuviJGKc29Or&q=85&s=f42463667ced371933acc746ab7293fa)

See [Per-service vs subscription billing](/help/billing/one-time-vs-subscription) for details on choosing the right billing method.

## View billing history

Each customer has a **Billing History** page showing what's ready to invoice, their drafts and invoices, and every charge, credit, and payment. Open the customer and tap the **Unpaid** row in the top card. See [Customer balances](/help/billing/customer-balances).

![Billing History with charges waiting in Ready to Invoice](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing-history/ready-to-invoice-430.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=9d2be0f96050bfbfc6ec478df4bd69f2)

## Add a charge or credit manually

* **On Billing History** — tap **More**, then **Add charge** (it *Goes to Ready to Invoice*) or **Add credit** (it's held on the customer's account until you apply it).
* **On an invoice** — open a draft or an invoice that isn't paid yet and tap **Add charge** or **Add credit** at the bottom of the **Charges / Credits** card. See [Edit an invoice](/help/billing/invoices#edit-an-invoice).

To give back money a customer paid, use [Refund](/help/billing/tracking-payments#refund-a-payment) instead of a credit.

![The More sheet on Billing History](https://mintcdn.com/lawnstarter/i8VITcus1JaMvCiB/images/proflow/billing-history/more-sheet-430.png?fit=max&auto=format&n=i8VITcus1JaMvCiB&q=85&s=c0c764940691b9cfec260df284ff725f)

## Payment status

Charges are automatically tracked as **Paid** or **Unpaid**:

* **Unpaid** — the charge isn't fully covered yet
* **Paid** — payments or credits have fully covered the charge amount

When you record a payment, Jobsflow applies it to the unpaid charges you pick — a single invoice, or everything unpaid, oldest first. A partial payment leaves a charge **Unpaid** until it is fully covered.

![Charge still unpaid after partial payment](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/13-charge-still-unpaid-after-partial.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=69f3150b49987bc29a472fc04be76053)

![Charge marked as paid after full coverage](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/14-charge-paid-after-full-coverage.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=ad37b47fb38582063cda87ef822f84de)

## Credit and deposits are held until you apply them

Money a customer has on their account — credit left over from a payment, a credit you added, a refund credit, or a paid deposit — is **held** on their account. It never comes off an invoice on its own. You choose where it goes, on any invoice, from the invoice's [Available on account](/help/billing/invoices#use-money-held-on-the-customers-account) card. When you go to send an invoice and the customer has money waiting, Jobsflow reminds you.

## Understanding customer balances

Pros see one figure for each customer: **Unpaid** — everything on their sent invoices and drafts that isn't paid yet, plus any charges in Ready to Invoice. When nothing is owed it reads **Nothing unpaid**. Credit and held deposits are shown beside it — for example *Unpaid $120.00 · $25.00 credit* — and are never subtracted, because they only count once you apply them.

![Customer page with the Unpaid row](https://mintcdn.com/lawnstarter/cUHCZOh4_3Eq2ZC3/images/proflow/billing/14-customer-detail-with-balance.png?fit=max&auto=format&n=cUHCZOh4_3Eq2ZC3&q=85&s=e083aa90f56e53660e8d60bdfa62e17c)

## Turn off invoicing

If you bill your customers outside Jobsflow, turn on **I don't invoice in Jobsflow**:

**1. Open Payments settings**

Click **Business** in the sidebar, then **Payments**. The **Invoicing** section holds the switch — *For pros who bill customers somewhere else*.

**2. Turn on the switch**

Jobsflow asks first — *"Stop invoicing in Jobsflow? Visits won't create charges, and billing is hidden. Invoices you've already sent stay open, and customers can still pay them."* Tap **Stop invoicing**, or **Cancel** to leave it as it was.

![The Stop invoicing confirmation](https://mintcdn.com/lawnstarter/aSBkFQaNrRNQwjrX/images/proflow/invoicing-off/stop-invoicing-sheet.png?fit=max&auto=format&n=aSBkFQaNrRNQwjrX&q=85&s=b236260fb90e8ed017367d7fcc9a465b)

**3. Done**

The switch reads *On · Billing is hidden*.

![Invoicing turned off](https://mintcdn.com/lawnstarter/fk1m6ViNpfXaOV31/images/proflow/invoicing-off/settings-invoicing-off.png?fit=max&auto=format&n=fk1m6ViNpfXaOV31&q=85&s=edfa66059e473f0125d470310d302307)

While it's on:

* Finished visits and service plans don't create charges, and no late fees are added.
* A customer's Billing History reads *"Invoicing is off in your settings."* and has no **Create invoice** or **More** buttons. A service plan keeps its **Last charge** but drops **Next charge** and **Billing day**.
* The service report has no invoice switch and the batch Ready to Invoice page isn't available. Money shows only **Received** (no drafts, overdue or unpaid rows), Home drops its invoicing rows, and the Customers list drops each customer's Unpaid line.
* Invoices you've already sent stay open, and customers can still pay them.

![Billing History while invoicing is off](https://mintcdn.com/lawnstarter/fk1m6ViNpfXaOV31/images/proflow/invoicing-off/billing-history-while-off.png?fit=max&auto=format&n=fk1m6ViNpfXaOV31&q=85&s=75cfa6753040d0a90e0247e0b9bb762a)

To start again, turn the switch off and tap **Start invoicing**. From that day, visits and service plans create charges again. Visits done while invoicing was off aren't billed.

## Money overview

The **Money** screen shows what needs your attention (undelivered, overdue, and unpaid invoices), what you've received for any period, what's unpaid, and the drafts and work waiting to be invoiced. See [Money overview](/help/billing/money-overview).
