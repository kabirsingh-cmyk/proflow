# Recording payments

> Record cash, check, and other payments, see every payment in one list, and handle edits and refunds

## Overview

Jobsflow keeps track of every payment your customers make:

* **Card payments** through Stripe are recorded automatically.
* **Everything else** — cash, check, Venmo, Cash App, PayPal, Zelle, bank transfer and so on — you record yourself with **Record payment**.

Either way, the payment is applied to the customer's charges and their invoices show what's left — or read **Paid** — on their own.

## Online payments through Stripe

When you've [connected Stripe](/help/billing/stripe-setup), customers can pay by card from the invoice you send them:

1. You [send the invoice](/help/billing/sending-payment-links) (or include it with the [service report](/help/routes/sending-service-reports))
2. The customer opens the link and pays by card
3. Jobsflow records the payment and any tip, and the invoice updates
4. Stripe deposits the money in your bank account, minus its fee

You don't need to do anything. On your copy of a paid card invoice you'll see the **Card fee** and what was **Net to you**. If Stripe hasn't reported the fee yet, those lines show up on their own shortly after.

### You'll hear about it either way

Jobsflow drops an [update](/help/getting-started/updates) in the bell for everyone on your team who can see money when a card payment goes through — and when one doesn't:

* **Payment received** — the card cleared, whichever way it was taken
* **Payment failed** — the card was declined, so the invoice is still owed
* **Card on file removed** — the saved card is gone, so nothing can be charged automatically until the customer enters a new one
* **Payment disputed**, then **Dispute won** or **Dispute lost** — the customer challenged a charge with their bank

Tapping any of them opens that customer's billing history.

> [!WARNING]
>
> A dispute has a deadline set by the customer's bank, and it's handled in your [Stripe Dashboard](https://dashboard.stripe.com), not in Jobsflow. Act on a **Payment disputed** update quickly. If you lose the dispute, Jobsflow puts the money back on the invoice automatically.

## Record a payment

Use **Record payment** whenever a customer pays you outside of a card payment on their invoice.

You'll find it:

* On the **Money** screen
* At the bottom of any invoice that's still owed (the customer and invoice are filled in for you)
* On an invoice card in the **Invoices** list
* In **⋯ More** on a completed visit

The steps you've already answered are skipped — open it from an invoice and you go straight to the amount.

**1. Who paid you?**

Type at least two letters of the customer's name, email, phone, or address. Each result shows what's unpaid — *Unpaid $85.00*, *$20.00 credit*, or *Nothing unpaid*. Tap the customer. While the next step loads, the row you tapped stays shaded and a small spinner replaces its arrow, so there's no need to tap again.

![Who paid you?](https://mintcdn.com/lawnstarter/8lWnMZc5gC0tZ3-g/images/proflow/payment-no-invoice/01-who-paid-you.png?fit=max&auto=format&n=8lWnMZc5gC0tZ3-g&q=85&s=fde62965200580876298c3e782bd1ec2)

**2. What is it for?**

Each place the money can go is a row with a checkbox, and **every row starts checked**:

* **Each unpaid invoice** (and any draft), oldest first, with its date and what's left — for example *Invoice #00002 · Nov 25 · \$100.00 left*.
* **Not invoiced yet** — shown when the customer has charges waiting in [Ready to Invoice](/help/billing/customer-balances#ready-to-invoice), with how many and their total, for example *2 charges · \$90.00*.

Leave everything checked to pay down all of it — *Settles their oldest unpaid charges first. We will tell you which invoices it cleared.* Uncheck anything this payment isn't for — say, an invoice the customer is disputing. With some rows unchecked, the note reads *"Settles the checked invoices oldest first, then checked work not invoiced yet. Anything unchecked is left alone."* Check just one row and the payment settles that one only.

If you tap **Continue** with nothing checked, Jobsflow asks you to *Check at least one.*

![Every place checked on What is it for?](https://mintcdn.com/lawnstarter/H4rANY4PazBYfrFD/images/proflow/record-payment-ticked-places/01-everything-ticked.png?fit=max&auto=format&n=H4rANY4PazBYfrFD&q=85&s=87f13a7bf55e5c643e392378dfa6b117)

![One invoice unchecked](https://mintcdn.com/lawnstarter/H4rANY4PazBYfrFD/images/proflow/record-payment-ticked-places/02-disputed-unticked.png?fit=max&auto=format&n=H4rANY4PazBYfrFD&q=85&s=4586f3486f979bd3adc70a92b2a6f8e0)

A customer with nothing unpaid just shows **Apply to everything unpaid · Nothing unpaid** — the payment goes on their account as credit.

![What is it for? for a customer with nothing unpaid](https://mintcdn.com/lawnstarter/r-sUtTt3wBQb3n8J/images/proflow/payment-no-invoice/02-what-is-it-for.png?fit=max&auto=format&n=r-sUtTt3wBQb3n8J&q=85&s=1dcc8ff5fc5f64b3507c7137a5540313)

If there's only one place the money can go, this step is skipped. When that one place is work that isn't on an invoice yet, the next step says what the money is for — for example *For work not invoiced yet · 1 charge*.

**3. How much, and how?**

If the customer already has money on their account, a card says so first — for example *David has \$25.00 credit on their account. Apply it on the invoice before you record cash.* (or *You can apply it on any invoice.*). See [Use money held on the customer's account](/help/billing/invoices#use-money-held-on-the-customers-account).

> [!NOTE]
>
> **Card (own reader)** is for a card you ran yourself — on your own card reader or terminal. Card payments customers make on their invoice through Stripe are recorded automatically, so you never pick them here. In your payment history and exports these still show as **Credit Card**.

* **Amount (\$)** — what you received. It starts filled in with what's owed: the invoice's unpaid amount when you opened it from an invoice (or the invoice you picked), otherwise everything the customer owes. Change it if they paid a different amount. It stays empty when the customer owes nothing or you're recording a deposit.
* **Date received** — today, or an earlier day if you're catching up. The payment is filed under the day the money actually came in.
* **How they paid** — Cash, Check, Card (own reader), Venmo, Zelle, Cash App, PayPal, Bank Transfer, or Other (type what it was). Venmo, Cash App and PayPal only appear when you've turned them on in your [payment apps](/help/billing/payment-apps). The method this customer used last time is marked **Last used** and already selected — as long as it's still one you take.
* **Notes** (optional) — a check number, a reference, anything worth remembering.

*"This records the money. Nothing is sent to David."*

![The amount already filled in with what the customer owes](https://mintcdn.com/lawnstarter/VjoMARjd7lVMyMaL/images/proflow/record-payment/starts-at-what-is-owed-430.png?fit=max&auto=format&n=VjoMARjd7lVMyMaL&q=85&s=3ebf43ac46df679bc5f86f0c830b11c9)

![Picking how they paid](https://mintcdn.com/lawnstarter/-bZywAlldlgbmtqe/images/proflow/payment-method-list/last-used-venmo.png?fit=max&auto=format&n=-bZywAlldlgbmtqe&q=85&s=a0e6471a1e03a45dd7b8c9c0a4a64d06)

![A back-dated payment](https://mintcdn.com/lawnstarter/ZRXLdfVUSlxgt0jo/images/proflow/record-payment-date/01-back-dated.png?fit=max&auto=format&n=ZRXLdfVUSlxgt0jo&q=85&s=dc2c4c87096cf1520180a06f2cb46f3c)

**4. Record payment**

Tap **Record payment**. A message confirms it — *"Payment of \$60.00 from David Chen recorded."* — and, when you paid down everything unpaid, which invoices it settled. From there you can tap:

* **Send receipt** — sends the customer a short receipt, by text or email depending on their [Invoices & reports](/help/customers/customer-history#how-invoices-and-reports-reach-the-customer) setting (by text unless they're set to email; by email if there's no phone number)
* **View invoice** — opens the invoice

  ![Payment recorded](https://mintcdn.com/lawnstarter/r-sUtTt3wBQb3n8J/images/proflow/payment-no-invoice/04-payment-recorded.png?fit=max&auto=format&n=r-sUtTt3wBQb3n8J&q=85&s=9c7ac96216bd89e086f9d7081cffc81a)

When you left some rows unchecked, the message names the invoices it paid — for example *"Payment of \$200.00 recorded on Invoices #00002 and #00003. Nothing was sent."* The unchecked invoice stays **Unpaid**.

![The payment recorded on the two checked invoices](https://mintcdn.com/lawnstarter/oJfdqwcRq7n-agtl/images/proflow/record-payment-ticked-places/03-recorded.png?fit=max&auto=format&n=oJfdqwcRq7n-agtl&q=85&s=85ffedc6149706861399b24a8502d0b4)

> [!NOTE]
>
> **Recording a payment never sends an invoice.** Record a payment on a draft that pays it in full and the draft gets its invoice number and reads **Paid**; record only part of it and it stays a draft with the payment on it. Either way, nothing goes to the customer until you send it. See [Record a payment on a draft](/help/billing/invoices#record-a-payment-on-a-draft).
>
> This works the same however you reach the draft — from its own **Record payment** button, by checking the draft on the **What is it for?** step (from Billing History, the customer's page or a visit), or with every row left checked. When one payment pays off two or more drafts, each one is numbered and named in the message.

![A draft picked on the What is it for? step](https://mintcdn.com/lawnstarter/H4rANY4PazBYfrFD/images/proflow/record-payment-billing-history-draft/02-picks-the-draft.png?fit=max&auto=format&n=H4rANY4PazBYfrFD&q=85&s=f036a2b071540b9d18082daf4588bfe7)

![The draft paid off — numbered and Paid, nothing sent](https://mintcdn.com/lawnstarter/h0393zaz7btU8MfF/images/proflow/record-payment-billing-history-draft/03-numbered-paid-not-sent.png?fit=max&auto=format&n=h0393zaz7btU8MfF&q=85&s=38f93141967a9078e7a4c398b072446d)

### Paying for work that isn't on an invoice yet

Customers often pay cash on the spot, before you've made an invoice. Record it the usual way — leave **Not invoiced yet** checked on **What is it for?** — and Jobsflow tidies up for you:

* Every charge the payment pays **in full** goes on a new invoice that's numbered and marked **Paid** straight away. Nothing is sent to the customer, and those charges leave Ready to Invoice — so they no longer show on the [Ready to Invoice](/help/billing/sending-invoices-in-batch) page or Home as work to send.
* A charge the payment covers only in part stays in Ready to Invoice, showing what's left.

![The amount step naming the work not invoiced yet](https://mintcdn.com/lawnstarter/FXwgyvuwVIjdUyPJ/images/proflow/cash-for-work-not-invoiced/01-amount-step-names-the-work.png?fit=max&auto=format&n=FXwgyvuwVIjdUyPJ&q=85&s=44d7ecb0a2b08e389f02074df47ab92c)

The message names the invoice — for example *"Payment of \$50.00 recorded on Invoice #00066. Nothing was sent."* — with **Undo** and **Send receipt**. When the payment also paid off an existing invoice or draft, the message names those too.

![The message names the new Paid invoice](https://mintcdn.com/lawnstarter/yIVIDKBxRr-0PiEm/images/proflow/cash-for-work-not-invoiced/02-toast-names-the-invoice.png?fit=max&auto=format&n=yIVIDKBxRr-0PiEm&q=85&s=3cb1cab2a688d72ebbecbb94202b29cd)

Tap **Undo** if you'd rather invoice the work yourself: *"The invoice is removed. Its charges are back in Ready to invoice. The payment stays."* The payment keeps covering those charges. Undo is offered only when the payment made a single new invoice.

![After Undo, the charges are back in Ready to Invoice](https://mintcdn.com/lawnstarter/3l87rXFJSdc9X2Al/images/proflow/cash-for-work-not-invoiced/03-undone.png?fit=max&auto=format&n=3l87rXFJSdc9X2Al&q=85&s=ce9f377975dce30a0683960a4f7380e0)

> [!NOTE]
>
> If a customer pays you through the **Pay on Venmo**, **Pay on Cash App** or **Pay on PayPal** button on their invoice, the money lands in that app — Jobsflow doesn't see it. Record it here with the matching method. See [Venmo, Cash App and PayPal](/help/billing/payment-apps).

### When they pay more than is unpaid

If the amount is more than what's unpaid, a box appears right under it. When you started from an invoice, it reads, for example, *"$300.00 covers the $90.00 unpaid. \$210.00 is left over."* — with the choices for the extra:

* **Apply to other unpaid invoices** — shown when the customer has other unpaid invoices, each listed with what's unpaid (for example *#00041 · \$185.00 unpaid*). The extra settles them.
* **Apply as credit** — the extra stays on the customer's account. *You can apply it to any invoice.* Best for a customer who paid twice by mistake.
* **Record as tip** — you keep the extra as a tip. It counts as income in your reports.

![The overpayment choices, with the customer's other unpaid invoices](https://mintcdn.com/lawnstarter/z0HiVV7ORx-UFtJU/images/proflow/record-payment-other/01-amount-step.png?fit=max&auto=format&n=z0HiVV7ORx-UFtJU&q=85&s=0288d1b39f34a5e3d07d643464f8ceca)

![The payment recorded across two invoices](https://mintcdn.com/lawnstarter/z0HiVV7ORx-UFtJU/images/proflow/record-payment-other/02-recorded.png?fit=max&auto=format&n=z0HiVV7ORx-UFtJU&q=85&s=2444492c10feda13fa4be0437bb98454)

When you chose where the money goes on the **What is it for?** step, the extra always becomes credit — there's no tip choice:

* **Every row left checked** — for example *"$120.00 clears everything David has unpaid. The extra $20.00 becomes credit on their account. You can apply it to any invoice."*
* **Some rows unchecked** — for example *"$250.00 covers the $200.00 you checked. The extra \$50.00 becomes credit on their account. You can apply it to any invoice."* — and *"Only what you checked is paid. Unchecked invoices are left alone."*

To record a tip, start from the invoice itself and tap **Record payment** there.

When every row is left checked and there's money left over, the box also offers *"Holding this for a job? Record it as a deposit instead."* — see [Recording a deposit](#recording-a-deposit).

If the customer has nothing unpaid right now and you didn't name an invoice, the box says so instead — for example *"David has nothing unpaid right now. The \$50.00 becomes credit on their account. You can apply it to any invoice."* **Choose a single invoice** takes you back if you meant to name one.

![Nothing unpaid — the payment becomes credit](https://mintcdn.com/lawnstarter/RRNP2a7ZaU47jfsN/images/proflow/payment-no-invoice/03-credit-statement-no-tip-control.png?fit=max&auto=format&n=RRNP2a7ZaU47jfsN&q=85&s=c912277ad37a834cf20d50ec13468d90)

![The overpayment box directly under the amount on a small phone](https://mintcdn.com/lawnstarter/VjoMARjd7lVMyMaL/images/proflow/record-payment/overpayment-module-375.png?fit=max&auto=format&n=VjoMARjd7lVMyMaL&q=85&s=a5670a530304db53c6a62e2efc10fb92)

If you change the amount back to what's unpaid, the box goes away.

### Recording a deposit

Sometimes a customer hands you money up front for work you haven't billed yet — say \$250 at the gate to hold a fence job. Record it as a deposit so it's held for that work instead of floating as a credit.

**1. Start a payment without naming an invoice**

Tap **Record payment**, pick the customer, and continue past **What is it for?** — it reads *Nothing unpaid*, or leave every row checked. Enter the amount. If the customer has unpaid invoices, the offer only appears once the amount is more than what's unpaid.

**2. Switch to a deposit**

Under the amount, the box offers *"Holding this for a job? Record it as a deposit instead."* Tap **Record it as a deposit instead.**

![The offer to record a deposit](https://mintcdn.com/lawnstarter/X5ZTo1AsznJXhfxJ/images/proflow/deposit-record/01-owes-nothing-offers-a-deposit.png?fit=max&auto=format&n=X5ZTo1AsznJXhfxJ&q=85&s=8b8b59a3ff66de97f7780b05f42e9700)

**3. Pick how they paid**

The flow becomes **Record deposit**, keeping the customer and amount you already entered. Choose the payment method. The closing line explains what happens — *"This records the deposit on its own invoice and holds it on Philip's account. Nothing is sent to Philip."*

![Record deposit](https://mintcdn.com/lawnstarter/X5ZTo1AsznJXhfxJ/images/proflow/deposit-record/02-record-deposit-mode.png?fit=max&auto=format&n=X5ZTo1AsznJXhfxJ&q=85&s=11b8003f9114592d756503db74281bc5)

**4. Record deposit**

Tap **Record deposit**. A message confirms it — *"Deposit of \$250.00 from Philip Okonkwo recorded. Held on their account until you apply it to an invoice."* — with **View invoice** to open the deposit's own paid invoice.

![The deposit recorded](https://mintcdn.com/lawnstarter/vFIt6tYhCrH2M0WA/images/proflow/deposit-record/03-deposit-recorded.png?fit=max&auto=format&n=vFIt6tYhCrH2M0WA&q=85&s=c51a8cfa913c5af3d12b1486389c406c)

The deposit gets its own numbered invoice, marked paid. Nothing is sent to the customer, and any draft they already have is left alone. The money doesn't change what's unpaid — it's held on the customer's account until you apply it to an invoice. See [Deposits on an invoice](/help/billing/invoices#deposits-on-an-invoice).

> [!NOTE]
>
> Recording a deposit takes permission to add charges as well as record payments, so team members who can only record payments won't see the option.

## The Payments list

Tap **N customer payments** on the Money screen to see every payment in one list, newest first.

![The Payments list](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/money/09-payments-list-430.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=4527d480ce4f785259bab42f494ef988)

* **The period chip** at the top sets which payments show — the same choices, and the same period you picked on Money.
* **The heading** shows the total of the payments showing, with how many there are underneath, like *5 payments, every method*.
* **The filter button** next to the period chip opens a search panel right on the page, under the period chip.

### Searching and filtering payments

**1. Tap the filter button**

A panel opens under the period chip with a search box — *Search payments by customer...* — and a **Payment method** picker set to **All methods**.

**2. Type a name or pick a method**

The list updates as you type, and the panel stays open, so the matching payments show right below it. The total and count above the list change to match — for example *\$378.88* and *1 payment*.

![Matching payments show under the search panel as you type](https://mintcdn.com/lawnstarter/r-sUtTt3wBQb3n8J/images/proflow/money/gw-4303-01-payments-search-results-in-view.png?fit=max&auto=format&n=r-sUtTt3wBQb3n8J&q=85&s=56573955370fc8104674a9573e094f79)

* Tap the **X** in the search box to clear what you typed. The panel stays open and the whole list comes back.
* Tap **Show every payment** to clear your search and method filter.
* Tap the filter button again to close the panel. Closing it also clears your search.

While the panel is open, a note under the list reads *Newest first. Search reaches every method.*, followed by **Export your records**, which takes you to [exporting your records](/help/getting-started/exporting-your-records).

![The search cleared, with the whole list back](https://mintcdn.com/lawnstarter/r-sUtTt3wBQb3n8J/images/proflow/money/gw-4303-02-payments-cleared-search-list-in-view.png?fit=max&auto=format&n=r-sUtTt3wBQb3n8J&q=85&s=253aaee6ca287ed0ab852f26aa82deec)

Each row shows the customer, the amount, the day the money was received, the method, and the invoice it settled (or *on account* when it went toward everything unpaid). Card payments add a line like *Card fee $2.62 · Net to you $77.38*. A refunded payment is struck through and says how much went back.

Tap a row to open the payment's details.

## Payment details

Open a payment from the Payments list, from **Payments applied** on an invoice, or from a **Payment** row in the customer's [billing history](/help/billing/customer-balances). You'll see:

* The amount
* **Date** and **Method**
* **Note**, if you added one
* **Applied to** — which invoices it settled (or *Ready to Invoice* charges), and any amount left as credit on their account
* **Recorded by**

![A payment's details](https://mintcdn.com/lawnstarter/QmK6ecoJX42ODrsX/images/proflow/invoice-record/14-payment-detail-430.png?fit=max&auto=format&n=QmK6ecoJX42ODrsX&q=85&s=c0b3a6f6ca4509cb1ad64a189e5b2aa0)

### Edit or remove a payment

If you recorded a payment by mistake, tap **Edit** to change the amount, method, or note, or **Delete** to remove it. The method list shows only the methods you take, plus whatever the payment was originally recorded as. Tap **Cancel** to close the payment without changing anything. Before removing, Jobsflow tells you what the customer's balance will become — *"Remove this $60.00 cash payment from David Chen? Their balance becomes $140.00."*

![Removing a payment](https://mintcdn.com/lawnstarter/Ww6LH2Ef83Ix4Xwk/images/proflow/invoice-record/16-payment-delete-confirm-430.png?fit=max&auto=format&n=Ww6LH2Ef83Ix4Xwk&q=85&s=46a48b4ad2190508508e70e796d53275)

**Payments that came with a tip.** A tip only stays on money that actually arrived. If you delete a payment that brought a tip, the tip goes with it. If you edit one down, the tip shrinks to whatever is left once the charges are paid — and comes off entirely if nothing is left. For example, a $100.00 payment on an $80.00 invoice with a $20.00 tip, edited to $80.00, leaves the invoice paid with no tip, rather than asking the customer to pay their own \$20.00 tip.

Card payments can't be edited or removed here — they're Stripe's record. You can only change payments you're allowed to record, and team members can edit their own.

## Refund a payment

If you gave money back for a payment you recorded by hand:

**1. Open the invoice and tap ⋯ More → Refund**

Refund appears on any sent invoice that a payment you recorded by hand still covers — whether it reads **Paid**, **Unpaid**, or **Overdue**. An invoice that's paid off only by credit, or already fully refunded, doesn't offer it.

On a deposit's own invoice, Refund is offered only while the deposit is still held. If any of it has been applied to another invoice, [remove it from that invoice](/help/billing/invoices#remove-a-deposit-from-an-invoice) first.

**Refunding a deposit from Billing History.** A deposit you recorded by hand also offers **Refund** on its payment details, beside **Edit** and **Delete**, for as long as it's held. Open the customer's [Billing History](/help/billing/customer-balances), tap the deposit, then tap **Refund** — the deposit's own invoice opens with the refund sheet already up.

![A held deposit's payment details with Refund, Edit and Delete](https://mintcdn.com/lawnstarter/SXFcg6wETylQx6N9/images/proflow/invoice-record/60-held-deposit-payment-details-refund-430.png?fit=max&auto=format&n=SXFcg6wETylQx6N9&q=85&s=2982af235422cc4971e3a068d64c749e)

![The refund sheet opened from the deposit's payment details](https://mintcdn.com/lawnstarter/Ww6LH2Ef83Ix4Xwk/images/proflow/invoice-record/61-held-deposit-refund-sheet-430.png?fit=max&auto=format&n=Ww6LH2Ef83Ix4Xwk&q=85&s=6db07f799d3343a2be978fa9df07b8a8)

**2. Fill in the refund**

The sheet is headed **Refund #00042**:

* \**Amount ($)** — *Up to $185.00 — what was paid by hand on this invoice.* Lower it for a partial refund.
* **How** — the method you used to give the money back (the same methods you take for payments)
* **Date** — today, or the earlier day you actually gave the money back

  ![The refund sheet](https://mintcdn.com/lawnstarter/QmK6ecoJX42ODrsX/images/proflow/invoice-record/11-refund-sheet-430.png?fit=max&auto=format&n=QmK6ecoJX42ODrsX&q=85&s=c0b123b57016d3b461a2b4ca1d63c504)

  ![A back-dated refund](https://mintcdn.com/lawnstarter/OSfu9BEvOVg5A2Nr/images/proflow/invoice-record/14-refund-sheet-back-dated-430.png?fit=max&auto=format&n=OSfu9BEvOVg5A2Nr&q=85&s=521c329630fe47f2a865f22fdca3bc89)

Refunding a deposit also takes its charge off what the customer owes, so nothing is left on their account — the sheet says so.

![Refunding a whole deposit](https://mintcdn.com/lawnstarter/Ww6LH2Ef83Ix4Xwk/images/proflow/invoice-record/50-deposit-refund-sheet-full-430.png?fit=max&auto=format&n=Ww6LH2Ef83Ix4Xwk&q=85&s=e7a45ca585a2388f3e5a10ef074adc41)

**Refunding only part of a deposit.** You can give back part of a deposit — for example, return $185 of a $227 deposit when the job is scaled back. Lower the amount, and the sheet says what happens to the rest: *"The other $42.00 stays held on their account for a future invoice. The $185.00 going back comes off what's unpaid."* The rest stays held for the customer, ready to [apply to their next invoice](/help/billing/invoices#add-a-held-deposit-to-an-invoice) — or to refund later.

![Refunding part of a deposit](https://mintcdn.com/lawnstarter/Dw9e_VUC2ahHskMR/images/proflow/invoice-record/51-deposit-refund-sheet-partial-430.png?fit=max&auto=format&n=Dw9e_VUC2ahHskMR&q=85&s=5921a0613db0a92e2b63f68e9cb95e15)

**3. Tap Record refund**

*Refund of $185.00 recorded.* A full refund turns the invoice to **Refunded**, with a line under its number such as *Refunded Sep 20 · $185.00 · Check*, and the refunded payment stays listed, struck through. The customer doesn't owe that money again — **Unpaid** reads \$0.00. Nothing is deleted. The customer's copy shows the refund too.

![A refunded invoice](https://mintcdn.com/lawnstarter/QmK6ecoJX42ODrsX/images/proflow/invoice-record/13-reversed-430.png?fit=max&auto=format&n=QmK6ecoJX42ODrsX&q=85&s=fa7341c1ac1e0178b3c3a6d4cf47ab09)

![The customer's copy shows the refund](https://mintcdn.com/lawnstarter/OSfu9BEvOVg5A2Nr/images/proflow/invoice-record/16-customer-sees-the-refund-430.png?fit=max&auto=format&n=OSfu9BEvOVg5A2Nr&q=85&s=758aa59f8bf1650d931e6b7811dc7054)

After a partial deposit refund, the deposit's invoice still reads **Paid**, with what's still held beneath its number — for example *Held on David's account · $42.00* — and the refund listed under its payments (*$185.00 refunded*). **Refund** stays offered for the rest.

![A deposit invoice after a partial refund](https://mintcdn.com/lawnstarter/Ww6LH2Ef83Ix4Xwk/images/proflow/invoice-record/52-deposit-partly-refunded-430.png?fit=max&auto=format&n=Ww6LH2Ef83Ix4Xwk&q=85&s=2c2a79f46cd55d9cbb96d65ed0f38fc0)

A deposit refunded in full turns **Refunded**, with a line such as *Refunded Nov 19 · \$100.00 · Zelle*, and nothing is held for the customer any more. In Billing History it's still listed as *Deposit #* with its number, marked **Refunded** — see [Billing history](/help/billing/customer-balances#tabs).

An invoice that's been refunded in full and owes nothing is treated like a paid one: it no longer offers **Record payment**, **Resend**, reminders or **Archive**.

![A held deposit refunded in full](https://mintcdn.com/lawnstarter/Dw9e_VUC2ahHskMR/images/proflow/invoice-record/62-held-deposit-refunded-430.png?fit=max&auto=format&n=Dw9e_VUC2ahHskMR&q=85&s=0d6ff3a393cf726a4b9db48f3b70b09e)

> [!NOTE]
>
> **Card payments are refunded in your Stripe dashboard** and Jobsflow picks up the refund automatically. Refunds are available to Admins.

## Payment status on charges

Behind every invoice, each charge is tracked as **Paid** or **Unpaid**. When a payment lands, Jobsflow covers the oldest charges first. If it's for a particular invoice, it pays off that invoice's own charges first. A partial payment leaves a charge **Unpaid** until the rest is covered.

![A charge still unpaid after a partial payment](https://mintcdn.com/lawnstarter/yhbEU37YCWNxVYM5/images/proflow/billing/13-charge-still-unpaid-after-partial.png?fit=max&auto=format&n=yhbEU37YCWNxVYM5&q=85&s=1fe20c3d59acb740f9289f17ee55f0bd)

![A charge paid after full coverage](https://mintcdn.com/lawnstarter/OxEQHJVdRC5u5Bmk/images/proflow/billing/14-charge-paid-after-full-coverage.png?fit=max&auto=format&n=OxEQHJVdRC5u5Bmk&q=85&s=4b33de8e816baedca63d0871a6886ea8)

## Payment methods compared

| Method | How it's recorded | Fees |
| - | - | - |
| **Card (Stripe)** | Automatically | Stripe's processing fee |
| **Cash** | Record payment | None |
| **Check** | Record payment | None |
| **Venmo, Zelle, Cash App, PayPal** | Record payment | Set by the service |
| **Bank Transfer** | Record payment | Set by your bank |

> [!NOTE]
>
> Card payments require you to [connect Stripe](/help/billing/stripe-setup) first.
