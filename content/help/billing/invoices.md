# Managing invoices

> Find, read, edit, archive, and delete invoices

## What is an invoice?

An invoice is the bill a customer sees and pays. Charges — from a finished visit, a service plan's billing day, or a charge you add — first wait in the customer's [Ready to Invoice](/help/billing/customer-balances#ready-to-invoice) list. Nothing becomes an invoice until you say so: tap **Create invoice** on the customer's Billing History and Jobsflow puts every ready charge on a new **draft**. A customer can have more than one draft at a time.

## Invoice states

Every invoice wears one of these words beside its number:

| State | What it means |
| - | - |
| **Draft Invoice** | A draft. It has no number yet, and the customer can't see it. |
| **Unpaid** | Sent to the customer and waiting to be paid. |
| **Unpaid · Overdue** | Sent, still unpaid, and past its own due date. |
| **Partially Paid** | Sent, and the customer has paid part of it, but something is still left to pay. |
| **Partially Paid · Overdue** | Partly paid and past its own due date. |
| **Paid** | Nothing left to pay. |
| **Refunded** | The money you recorded for it was given back. |
| **Archived** | You've stopped chasing it. It's hidden from the customer. |

Beneath the state, every screen that shows it — the invoice page, the Invoices list, Billing History, a charge's details and the Ready to Invoice page — gives the same short line:

| State | The line beneath it |
| - | - |
| **Draft Invoice** | When it was started — *Created Nov 11* — or, once a payment is on it, what's left — *$40.00 left of $90.00* |
| **Unpaid** | Its due date — *Due Nov 25* — and how late it is once overdue — *Due Nov 25 · 3 days late* |
| **Partially Paid** | What's left and when it's due — *$20.00 left of $200.00 · Due Nov 25* |
| **Paid** | The day it was paid — *Paid Nov 20* |

Partially Paid works exactly like Unpaid: you can send a reminder, record a payment, refund or archive it just the same.

Only a payment makes an invoice Partially Paid. A credit, a discount or a deposit lowers what the customer is asked to pay, so it isn't a payment. For example, a $250.00 invoice with a $50.00 credit reads **Unpaid** · \*$200.00*. If the customer then pays $100.00, it reads **Partially Paid** · *$100.00 left of $200.00*.

An invoice can also carry a tag:

* **Couldn't be delivered** — the text or email you sent didn't reach the customer. See [Delivery status](/help/billing/sending-payment-links#delivery-status).
* **Archived customer** — the customer has been [archived](/help/customers/archiving-customers). Their invoice is still owed and still payable.

> [!NOTE]
>
> An invoice's due date is set the moment you send it, from that customer's [payment terms](/help/billing/payment-terms). Changing your terms later never moves an invoice you've already sent.

## The Invoices list

Open it with **All invoices** on the [Money](/help/billing/money-overview) screen, by tapping any row in Money's attention card, or by tapping **Unpaid** or **Draft Invoices** on the Money card. Tapping **Unpaid** shows the **Overdue** and **Unpaid** groups together.

![The Invoices list](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoices/01-all-groups-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=07729051860da26898add74f984e5f35)

At the top:

* **The period chip** — sets which **paid** invoices you see (the ones issued during that period). On **This month**, every open invoice shows, whenever it was billed. Pick any other period and the open groups, their tiles and the archived invoices narrow to the period too — a sent invoice by the day it was issued, a draft by the day it was started. It's the same period you picked on Money. See [What the period changes](/help/billing/money-overview#what-the-period-changes).
* **Four tiles** — **Draft Invoices**, **Overdue**, **Unpaid**, and **Paid**, each with its total. Tap a tile to see only that group; tap **Show all invoices** to clear it.
* **The filter button** (top right) — opens a search and sort panel right on the page, under the period chip. See [Searching and sorting invoices](#searching-and-sorting-invoices).

![Filtered to Overdue](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoices/07-overdue-filtered-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=d170d16d9e7305270486919cdf00270b)

![On a July range, the Overdue group holds only July's invoices — the same count as Money's overdue row](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoices-list/10-july-range-overdue-group-matches-moneys-row-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=119c47503df3653584c379fe3bd92ee3)

Below, invoices are grouped in this order, each group headed by how many invoices it holds and their total:

1. **Draft Invoices**
2. **Couldn't be delivered** — an invoice here also still counts in Overdue or Unpaid
3. **Overdue**
4. **Unpaid**

**Show paid (N)** and **Show archived (N)** at the bottom open the paid and archived invoices. Both start closed.

![Paid and archived invoices opened](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoices/02-paid-and-archived-open-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=48553d3f67ec952228a05b9c9c9a9205)

### Searching and sorting invoices

**1. Tap the filter button**

A panel opens under the period chip with a search box — *Search by customer or invoice number...* — and a **Sort by** choice of **Status** or **Due date**. Nothing covers the list.

**2. Type a name or number**

The list narrows as you type, and the matching invoices stay in view below the panel. Your search reaches paid and archived invoices too.

While you search, the tiles at the top add up only the matching invoices. For example, search *Faye* and the **Draft Invoices** tile shows the total of Faye's drafts — the same figure as the Draft Invoices group below it.

![Matching invoices show under the search panel as you type](https://mintcdn.com/lawnstarter/aJ1ICwvDmDfWrHD9/images/proflow/invoices/gw-4291-01-search-results-in-view.png?fit=max&auto=format&n=aJ1ICwvDmDfWrHD9&q=85&s=b87fafc4f403a8790dd57fe10984d2f9)

* Tap the **X** in the search box to clear what you typed. The panel stays open and the whole list comes back.
* Tap the filter button again to close the panel. Closing it also clears your search.

![The search cleared, with the whole list back](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/invoices/gw-4291-02-cleared-search-list-in-view.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=40d77cf4934819d273c3b1f850af5b32)

### What each card shows

Each card shows the customer, the state, the amount still to pay, the invoice number with the line beneath the state, and the address. For example, a partly paid overdue invoice reads **Partially Paid · Overdue** with *#00039 · $40.00 left of $80.00 · Due Sep 15 · 3 days late*, and a draft reads *Created Nov 11 · 3 charges*.

The bottom of a card holds the next step:

* **Draft** — **Review and send** opens the invoice.
* **Unpaid or overdue** — a split button: **Text David** on the left sends a [reminder](/help/billing/sending-payment-links#send-a-reminder), **Record payment** on the right opens [Record payment](/help/billing/tracking-payments) with the customer and invoice already chosen.
* **Couldn't be delivered** — the card explains what went wrong, and the left half of the button opens the explanation with **Try another way**.
* **Paid** — no buttons.

![A card's split footer](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoices/03-split-footer-375.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=dc622d6172cc1149f8d8be942be194d7)

![An undelivered invoice explained](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/invoices/06-undelivered-explained-375.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=3906a86d7f4d70967df6c0ca6197e977)

## The invoice page

Tap any invoice card to open the invoice. It opens as its own page, with the bottom navigation still on screen. The top of the page shows where you came from — for example **Money / Invoices / Invoice #00042** — with a back arrow on the left and a **⋯ More** menu on the right. Back (or your browser's back button) returns you to wherever you opened it from — the Invoices list, the customer's billing history, the visit, or the batch list.

![An unpaid invoice](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/invoice-record/03-unpaid-430.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=5d1ff5278e9a9463372a7f409913d042)

The page shows, top to bottom:

* **The header** — the invoice number (or **Draft invoice**), its state, and a line like *Issued Oct 1 · Due Oct 8 · Sent Oct 1 by text*. A draft shows the payment terms it will use, for example *Net 7 — due a week after you send it*. Tap the customer's name to call or text them. If the customer has other unpaid invoices, each is listed here too — for example *Also unpaid: #00001 · \$60.00* — and tapping one opens it.
* **Charges / Credits** — one row per charge with its date (a credit you add shows in the **Totals** instead — see [Where a credit shows](#where-a-credit-shows)). Tap a row to see the charge, its day, its amount, and a link to the visit it came from. When an invoice holds charges from two or more visits, they're grouped under each visit — for example *Oct 6 visit* with the service beneath and a **Visit total**. A finished visit is headed with the day it was completed, even if that wasn't the day it was scheduled; a visit not done yet shows its scheduled day. A discount on one visit names only the service it comes off — for example *Discount (off pool equip tidy up)*. For a customer with two or more properties, each charge also shows the street of the property it belongs to, so you can tell which address the work was for. On your own copy, a [named property](/help/customers/properties-and-addresses#property-names) shows its name instead — *Clubhouse* rather than the street. The customer's copy always shows the street; they never see your property names.

![Your copy of an invoice showing the Clubhouse property name under the visit](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/invoice-property-name/01-pro-copy-430.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=f3e8bde5afae80c2e7a58d180e16a6af)

* **Available on account** — shown when the customer has credit or a paid deposit you could use here. See [Use money held on the customer's account](#use-money-held-on-the-customers-account).
* **Totals** — subtotal, discount, tax, total (subtotal minus discount plus tax), any credit or deposit applied, payments applied, and **Unpaid** — what's still to pay. On a draft, the totals count only the charges you've checked, so they match the send button and the preview; with nothing checked they read \$0.00. See [Send only some charges](#send-only-some-charges).
* **Payments applied** — every payment that landed on this invoice. Tap one to open its details. A refunded payment stays listed, struck through.

The **Tax** line names the rate — for example *Tax (8.25%)* — only when every charge it adds up carries that same rate. When charges are taxed at different rates (a charge at 0% counts as its own rate), it simply reads **Tax**.

A **Discount** line shows only the price taken off. Tax is worked out after the discount, so the **Tax** line is already lower to match — the discount never has tax folded into it. The same figures appear on every visit group, in the totals, and on the customer's copy.

![A discounted visit with its Discount and Tax lines](https://mintcdn.com/lawnstarter/fxiS-UgzkJwUc5x-/images/proflow/invoice-discount-tax/01-record-430-visit.png?fit=max&auto=format&n=fxiS-UgzkJwUc5x-&q=85&s=a6da1fdf856afd3dd4cae1521854f653)

![The draft's totals: Subtotal, Discount, Tax (7.5%) and Unpaid](https://mintcdn.com/lawnstarter/fxiS-UgzkJwUc5x-/images/proflow/invoice-discount-tax/01-record-430-totals.png?fit=max&auto=format&n=fxiS-UgzkJwUc5x-&q=85&s=ba64ced57ca480a04636f31f454faf76)

![Tapping a charge opens its sheet, with a link to the visit](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/invoice-record/12-charge-sheet-visit-jump-430.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=d0b3c9b77fb21bcf1e800d4645a6e112)

> [!NOTE]
>
> **Card fees, for your eyes only.** When a customer paid by card, your copy of a paid invoice adds **Card fee** and **Net to you** beneath the totals, so you can see what reached your bank. The customer's copy never shows the fee. The fee normally appears the moment the payment lands; if Stripe hasn't reported it yet, the two lines are left off and appear on their own once it does (usually within the hour).

![Card fee and Net to you on a paid card invoice](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/42-paid-by-card-fee-and-net-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=c32a5b1826233cae883115a4d088b0d9)

![The customer's copy of the same invoice, with no fee](https://mintcdn.com/lawnstarter/F0Z2dDvNeCz-d8of/images/proflow/invoice-record/43-paid-by-card-customer-copy-no-fee-430.png?fit=max&auto=format&n=F0Z2dDvNeCz-d8of&q=85&s=eddf5c1bb7a9a425f55c6f62555df9ab)

### History

Once anyone has changed an invoice, a **History** card appears beneath it. Each line says what changed, what it was before, when, and who did it — newest first. For example:

* *Changed Hedge trimming · $125.00 → $95.00 · 3:14 PM by Callie*
* *Added Trip charge · \$25.00 · 3:16 PM by Callie*
* *Removed credit Late fee waived · \$15.00 · 3:20 PM by Callie*
* *The customer has the old total — resend needed*

A late fee Jobsflow creates for an overdue invoice reads *automatic* where a name would be, for example *Added Late fee (8%) · \$8.00 · 5:00 AM — automatic*. The fee itself waits in Ready to Invoice for your next invoice. See [Automatic late fee](/help/billing/payment-terms#automatic-late-fee).

Credit or a deposit you apply shows too. When applied money pays the whole invoice, the line reads *Paid with credit*, *Paid with deposit* or *Paid with credit and deposit* — with *— undone* added if you tapped **Undo**.

Each send and reminder shows who it went to — for example *Sent by email to [office@sunbelt.com](mailto:office@sunbelt.com)* or *Reminder sent by text to (555) 201-3344*. Making a PDF of the invoice reads *PDF created* (or *Reminder PDF created*).

An unpaid deposit withdrawn when the job's invoice was sent shows as well — for example *Deposit invoice #00067 withdrawn — never paid · \$250.00 · 4:10 PM — automatic*.

Changes to a recorded payment on the invoice show here too. An invoice nobody has edited has no History card.

![The History card on an invoice](https://mintcdn.com/lawnstarter/L3x_J8Ov7LH2JoCf/images/proflow/invoice-history/01-record-history-card-430.png?fit=max&auto=format&n=L3x_J8Ov7LH2JoCf&q=85&s=5b22215353df970bfac2664cbc4413c4)

> [!NOTE]
>
> The History card is for you and your team only. Your customer's copy of the invoice, the printed invoice, and the emailed invoice never show it.

### The buttons at the bottom

The bottom of the page always offers the one thing the invoice most needs. The buttons stay pinned just above the bottom navigation as you scroll:

| Invoice | Main button |
| - | - |
| Draft | **Send all N charges — \$185.00** (or **Send invoice**), with **Record payment** beneath — *Already paid? Record it. Nothing is sent to David.* |
| Unpaid or Overdue | **Record payment**, with **Send a reminder** beneath |
| Couldn't be delivered | **Resend this invoice** |
| Paid with credit or a deposit, never sent | **Send receipt** |
| Sent, then edited so nothing is left to pay | **Send receipt** |
| Archived | **Record payment** (outlined) |
| Paid | None |

Beneath the main button, a row of links offers **Preview** — to see the invoice as the customer will — and, on a draft, **Delete draft** beside it. On a draft, Preview shows only the charges you've checked; on a sent invoice it opens the customer's real invoice page.

![A draft's bottom bar with Preview beside Delete draft](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/39b-draft-preview-from-footer-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=3dcb3d592833e8d574e03065acc96e8c)

### The More menu

Tap **⋯** for everything else. You only see what fits the invoice's state and your role:

* **Send invoice** — on a draft
* **Resend** — on a sent invoice that's still owed
* **Preview as customer** — on a draft, a preview inside Jobsflow; on a sent invoice, opens the customer's real invoice page (in your phone's browser, if you use Jobsflow from your home screen)
* **Record payment** — while money is owed
* **Send a reminder** — while money is owed (**Reminder PDF** instead, when the customer has no phone or email on file)
* **Download PDF** — on a sent invoice, makes a PDF you can save, share or print (see [Invoice PDFs and printing](/help/billing/printing-invoices))
* **Copy customer link** — on a paid invoice, copies the link to the customer's invoice page
* **Refund** — on a sent invoice that a payment you recorded by hand still covers, whether it reads Paid, Unpaid, or Overdue (see [Refunds](/help/billing/tracking-payments#refund-a-payment))
* **Archive invoice** / **Unarchive**
* **Delete draft** — on a draft

![The More menu on a draft](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/41-draft-more-with-delete-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=38dde42f658380f604589c470f1c2332)

### Deposits on an invoice

When a customer pays a deposit, the money is **held** on their account until you apply it to an invoice — it isn't counted twice, it never disappears, and it never comes off an invoice on its own.

* **A deposit from a quote** — when you [require a deposit on a quote](/help/customers/creating-quotes#requiring-a-deposit) and the customer pays it, it's held on their account. Apply it on the invoice that bills the work.
* **A deposit you record by hand** — when a customer pays you up front, you can [record it as a deposit](/help/billing/tracking-payments#recording-a-deposit). It gets its own paid invoice and is held until you apply it.
* **A deposit bigger than the invoice** — only as much as the invoice owes comes off. The rest stays held on the customer's account.
* **A deposit that hasn't been paid yet** — it stays on its own deposit invoice, still open for the customer to pay, until the job's work is billed. See [An unpaid deposit when the work is sent](#an-unpaid-deposit-when-the-work-is-sent).

You can apply a held deposit from the [Available on account](#use-money-held-on-the-customers-account) card or with **Add deposit**.

#### Add a held deposit to an invoice

**1. Tap Add deposit**

On an invoice that isn't paid yet, **Add deposit** sits beneath **Add charge** and **Add credit** at the bottom of the **Charges / Credits** card.

![The Add deposit row](https://mintcdn.com/lawnstarter/0pBnos7M6chCtPvB/images/proflow/invoice-record/40-add-deposit-row-430.png?fit=max&auto=format&n=0pBnos7M6chCtPvB&q=85&s=8e9dd16debe12954a08396f47ddb90fc)

**2. Pick the deposit**

The sheet lists every deposit still held on the customer's account — for example *Deposit for materials · \$500.00 held · Paid Oct 8*. Tap one to take it off this invoice.

If nothing is held, the sheet says so — *No deposits are held on David's account.* Either way, **Record a new deposit** at the bottom opens [Record deposit](/help/billing/tracking-payments#recording-a-deposit) for this customer; once it's recorded it goes straight onto this invoice. If it pays a draft in full, the draft is marked paid the same way as [paying with held money](#when-held-money-pays-the-whole-invoice).

![The Add deposit sheet](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/41-add-deposit-picker-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=eb05db83ac0254eee8377087fcc4fbfd)

**3. Check the totals**

A message confirms it — *Deposit applied — \$185.00 off this invoice.* Only as much as the invoice owes comes off; the rest stays held. The deposit appears in the totals and **Unpaid** drops by it.

![The deposit applied to the invoice](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/42-deposit-applied-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=7dd554beeabee4524b94d3b2ec7c417f)

Add deposit isn't offered on a deposit's own invoice, or once the invoice is paid.

#### Remove a deposit from an invoice

Tap the deposit's line in the totals. The sheet shows the deposit, when it was applied and which invoice it came from (for example *Applied Oct 8 · from Invoice #00001*), and the amount that came off.

* **Remove this deposit** — takes it off this invoice. *It goes back to being held on the customer's account. Nothing is refunded.* A message confirms — *Deposit removed — \$185.00 is held again.*
* **Open Invoice #00001** — jumps to the deposit's own invoice

![The applied deposit's sheet](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/43-applied-deposit-sheet-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=516351cb94885c707662505432c73be2)

![After removing the deposit](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/44-deposit-removed-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=46d8b3e11fed4bb8f49b1eab4b41422e)

Once an invoice is **Paid**, a deposit can only come off it if that deposit (or credit) is all that paid it and no receipt has gone out yet.

#### The deposit's own invoice

A deposit's own invoice says where its money is now, beneath its dates:

* *Held on David's account · \$500.00* — not on any invoice yet
* *Applied to Invoice #00042* — all of it has been used
* *$185.00 applied to Invoice #00042 · $315.00 held* — partly used

![A deposit invoice showing the money is held](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/45-deposit-invoice-standing-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=ca95d2b84fac991cce4f9bdfcdd59ab5)

After you [refund part of a deposit](/help/billing/tracking-payments#refund-a-payment), the rest stays held and the line shows what's left — for example *Held on David's account · \$42.00*.

You can [refund](/help/billing/tracking-payments#refund-a-payment) a deposit only while it's held and none of it is on another invoice. If any of it is, remove it from that invoice first.

#### An unpaid deposit when the work is sent

A deposit is only asked for until the work is billed. When you send the invoice that holds the job's work and the customer still hasn't paid the deposit, Jobsflow withdraws the deposit on its own — so a customer who skipped a $250 deposit on a $500 job owes $500 on one invoice, not $750 across two.

* The deposit invoice leaves your invoice lists. Its number is kept and never reused.
* If the customer paid part of the deposit, that money moves onto the job's invoice and counts toward it — nothing is refunded and nothing is lost.
* The job's invoice gets a line in its [History](#history), for example *Deposit invoice #00067 withdrawn — never paid · $250.00 · 4:10 PM — automatic*, or *Deposit invoice #00067 withdrawn · $100.00 of \$250.00 paid, moved to this invoice* when part of it was paid.
* On the quote, the line under the outcome changes to *\$250.00 deposit withdrawn · billed on Invoice #00068* — tap it to open the job's invoice.

If the customer opens their old link to the deposit invoice, they see **This deposit is no longer due** — *The work has been invoiced — see Invoice #00068.* — with a button that takes them to the job's invoice.

![The customer's page for a withdrawn deposit](https://mintcdn.com/lawnstarter/cV5eD8Omt5GJi6hb/images/proflow/withdrawn-deposit/01-no-longer-due.png?fit=max&auto=format&n=cV5eD8Omt5GJi6hb&q=85&s=46b1d4c5b602309063e85e0a72304200)

![The job's invoice the customer is taken to](https://mintcdn.com/lawnstarter/NwXeQ9gFMorcTDkg/images/proflow/withdrawn-deposit/02-the-works-invoice.png?fit=max&auto=format&n=NwXeQ9gFMorcTDkg&q=85&s=9751c11302d6f1e1183b85bf7d1f26b5)

> [!NOTE]
>
> An applied deposit shows on every copy of the invoice — yours, the customer's, the printed one and the email — so the customer can see the money they already paid has been counted.

### A \$0 service report

Some older invoices are really \$0 service reports, sent for a visit that billed nothing. Their page reads *"This is a report, not a bill. Nothing is owed."* with an **Open the visit** button.

![A \$0 service report](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/13-zero-report-router-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=9f8da389f0ee7b753384e4ca6222f9b6)

### Older drafts of covered visits

Visits a customer's service plan already pays for no longer go on any invoice — they're recorded on the visit and listed under the plan's charge instead (see [Visits on this charge](#visits-on-this-charge)). An older draft made before this change may still hold only such **Included** visits. It has nothing to bill, so instead of the send button the bottom of the page reads, for example, *"These visits are covered by the Weekly Pool Service plan. Nothing to bill. Send the customer their service report."* with **Send service report**, **Add a charge** and **Preview**.

![A draft of covered visits with Send service report at the bottom](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/59-covered-draft-send-service-report-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=6595fb25baaf31f14ecb811cd9a2187f)

**Send service report** opens the report for the most recent covered visit whose report hasn't gone out yet, with no invoice switch — the report goes out on its own. Once every covered visit's report has gone out, the note says so and the button goes away. Tap **Add a charge** if you do need to bill something extra; the send button comes back with that charge's amount.

![The covered draft after its service reports were sent](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/61-covered-draft-reports-sent-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=66eab7f10b4d50f01f10e1494e357071)

A draft like this isn't counted as a draft to send on **Money**, Home, the **Invoices** list or the [Ready to Invoice](/help/billing/sending-invoices-in-batch) page.

### Visits on this charge

A service plan's charge is named after the plan, with the day it was billed — for example *Weekly Pool Service · Billed Nov 1*. Under it, every copy of the invoice lists **Visits on this charge**: each visit that charge pays for — the visits from the day it was billed up to the job's next billing day (a monthly plan billed on the 18th covers the 18th through the 17th of the next month) — with where it stands now — **Completed**, **Scheduled**, **Skipped**, or **Cancelled**. A visit that was moved shows on its new day, and on your copy only it reads, for example, *Rescheduled from Nov 5*.

The list has no prices and can't be tapped — the visits are paid for by the charge above them. It's worked out fresh each time the invoice is opened, so a visit you finish after sending shows up as it happens. The same list appears under the charge on the customer's [Billing History](/help/billing/customer-balances#visits-on-this-charge).

On older invoices, a covered visit may appear as its own **Included** line, sometimes with *Covered by invoice #00011* beneath it when the charge that paid for it went out on an earlier invoice.

## Add ready charges to an invoice

If charges land in the customer's Ready to Invoice list after you've created an invoice, the invoice offers them as its first row — **+ Add 1 ready charge** (or **+ Add 3 ready charges**). Tap it and they join the invoice straight away: *1 ready charge added.*

* **On a draft**, the send button counts them in.
* **On an invoice you've already sent** that isn't **Paid** yet, the row shows too, so you can keep one open invoice per customer. The invoice keeps its number and dates, and reminds you that the customer has the old total — tap **Resend** when you're ready. See [Editing an invoice you've already sent](#edit-an-invoice).

Once an invoice is **Paid**, the row doesn't show — new charges wait in Ready to Invoice for your next invoice. The row is also hidden on an archived invoice and while invoicing is turned off in your settings.

![The Add ready charges row on a draft](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/40-add-ready-charges-row-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=532b816301668e7c1806e0ee9e99cd18)

![The ready charge added to the draft](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/41-ready-charges-added-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=a2d15f223fd82c09bd85226e2b78bd50)

> [!NOTE]
>
> **A draft you leave empty is thrown away.** If you create a draft and leave it without adding anything, Jobsflow discards it for you, so empty drafts never pile up.

## Edit an invoice

You can change an invoice's charges while it's a draft, and after you've sent it, right up until it's **Paid**. A payment landing doesn't lock it — but you can never take the total below what's already been paid. If you try, Jobsflow tells you, for example, *"That would take the total below the \$150.00 already paid."*

![Lowering a charge below what's already paid is refused](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/k9-02-paid-minimum-refusal-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=8e605eca1ecc53261b2f05763998fdc1)

Once an invoice is **Paid**, it reads *"This invoice is paid, so it can't be changed. Refund it, or add a credit to a later invoice."* An archived invoice must be unarchived before you change it.

### Add a charge or a credit

**1. Open the invoice**

Find it in the Invoices list or from the customer's billing history.

**2. Tap Add charge or Add credit**

Both rows sit at the bottom of the **Charges / Credits** card.

![The Add charge sheet](https://mintcdn.com/lawnstarter/aelHETcgHOXZql53/images/proflow/invoice-record/31-add-charge-filled-430.png?fit=max&auto=format&n=aelHETcgHOXZql53&q=85&s=5f02dfba1356ce4cccd44005c7ef2c48)

**3. Fill it in**

* **Title** — what the customer reads, like *Pool filter replacement* or *Late fee*
* **Amount**
* **This is a deposit** (charges only, right under the amount) — marks the charge as money taken up front. Once it's paid, it's held on the customer's account until you apply it to an invoice. See [Deposits on an invoice](#deposits-on-an-invoice)
* **Tax** (charges only) — the tax percentage; set it to zero to bill a flat amount
* **Description** (optional) — extra detail that shows beneath the title on every copy of the invoice: yours, the customer's page, the printed one, and the email

**4. Add it**

Tap **Add charge** (or **Add credit**) at the bottom of the sheet. The charge or credit appears on the invoice and the totals update.

![The Add credit sheet](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/33-add-credit-sheet-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=bda84ebfa29ea559e3d84b4fe0421a74)

![The charge on the invoice](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/32-charge-added-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=45a2458c85756fb0c4b6cb596b006d9b)

If the customer already has credit on their account, the **Add credit** sheet lists it first — for example *Credit on David's account · $50.00 · Use $50.00 here* — with **Or add a new credit** beneath. Tap the account credit to apply it instead of typing a new one.

![Add credit lists the credit already on the account](https://mintcdn.com/lawnstarter/rBj2ma0VcDztgJez/images/proflow/invoice-record/54-add-credit-lists-account-credit-430.png?fit=max&auto=format&n=rBj2ma0VcDztgJez&q=85&s=b15c3c334c876258f59b938522d38b57)

#### List something at no charge

Handing over a product for free, like a bucket of chlorine tabs? Add it as a charge with an amount of **0**. The line shows on the invoice with **No charge** where the price would be, and it adds nothing to the total or the tax. A description is a good place to say why — for example, *Left a bucket by the pump*.

![A no-charge line on the invoice, with its description beneath the title](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/35-no-charge-line-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=cdddd45d455a2ce3374782647ed15ab6)

> [!NOTE]
>
> Only charges can be \$0. A credit, a deposit, and a late fee always need an amount above zero.

#### Where a credit shows

A credit you add on an invoice appears as its own row in the invoice's **Totals**, with its title and a minus amount — for example *Credit · Missed a bed −\$15.00* — and **Unpaid** drops by it. On the customer's copy the same row reads *Credit applied · Missed a bed*. Tap the row to edit or remove the credit.

![The added credit as a row in the Totals](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/51-added-credit-totals-row-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=796c6663aba362e8431d55b396f5eb26)

![Unpaid after the credit](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/52-added-credit-totals-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=ddce9d8f78856798a228bf7c035791b3)

![The customer's copy shows the credit](https://mintcdn.com/lawnstarter/qA1IjLLy2QhO1NLH/images/proflow/invoice-record/54-added-credit-customer-copy-430.png?fit=max&auto=format&n=qA1IjLLy2QhO1NLH&q=85&s=b8b74388378b5bb315fc573956d6bf37)

If the credit is bigger than what this invoice owes, the line adds, for example, *\$5.00 left as credit on the account*. That money is held on the customer's account until you apply it to another invoice.

### Change a charge

Tap the charge, then **Edit this charge**. Change the title, amount, tax or description and tap **Save** — the customer sees one corrected line, never a correction beside it.

A charge that came from a job — the job's price, its standing charges, its per-visit charge — keeps the job's tax rate: its **Tax** field can't be changed.

![The job's work line: its Tax can't be changed](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/materials-int/32a-work-line-tax-fixed.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=3cb644b00c2cfa4b7f98de52da7c2395)

Where the [material library](/help/getting-started/material-library) has reached your account, a charge that was added to the visit itself (with **Add a charge** on the visit) can change its tax rate here. For example, a bag of rock salt you billed at 0% turns out to be taxed at 5.5%: open the line, set **Tax** to 5.5 and tap **Save**. The invoice's tax and total update straight away, and any visit discount is worked out again so its share of the tax stays right.

![A visit's own charge with an editable Tax](https://mintcdn.com/lawnstarter/KBotn8MZENNnQyjC/images/proflow/materials-int/32-line-sheet-tax-editable.png?fit=max&auto=format&n=KBotn8MZENNnQyjC&q=85&s=7eeec355276e513918b3c76fa6b30ce9)

![The invoice after the rate change](https://mintcdn.com/lawnstarter/KBotn8MZENNnQyjC/images/proflow/materials-int/33-invoice-at-5-5.png?fit=max&auto=format&n=KBotn8MZENNnQyjC&q=85&s=eda3c5c13ccaba1035d0da35ce71fbf3)

Visit charges billed before this arrived keep the job's rate.

![Editing a charge](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/23-edit-charge-sheet-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=c3a07686f2c81696fd32fda3ad7dfab2)

On an invoice you've already sent, the last charge that still has money on it can't go to \$0 — Jobsflow tells you *A sent invoice keeps at least one charge. Archive it instead.* A charge that applied credit covers can't go below that credit — remove the credit first.

![A credit-covered charge still offers Edit this charge](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/43-covered-charge-keeps-edit-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=2a2ca12860790136e5f1c9fd62ba7b6b)

A quote's discount can be changed the same way: tap it and use **Edit charge**.

### Rename an Included visit

On older invoices, a visit covered by a service plan can show as **Included** with no price. You can't change its amount, but you can change what it's called: tap the line, then **Edit title**. *"Change what this line is called on the invoice. The amount stays Included."* Tap **Save**.

![An Included line's sheet with Edit title](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/55-included-line-edit-title-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=0818029520d9a387970244373c80d878)

![The renamed line, still Included](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/57-included-line-renamed-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=5e640e2dcd692454c64e81d88ca7076a)

### Change a credit

Typed a credit wrong? Tap the credit's row in the Totals, then **Edit this credit**. Change the title, amount, or description and tap **Save**. Credits carry no tax.

![Edit this credit on the credit's sheet](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/40-credit-sheet-edit-this-credit-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=19185bd696b14e3bd074bdcdf2c1f7e3)

![Editing a credit](https://mintcdn.com/lawnstarter/rBj2ma0VcDztgJez/images/proflow/invoice-record/41-edit-credit-sheet-430.png?fit=max&auto=format&n=rBj2ma0VcDztgJez&q=85&s=05ed71628b9eefc8caa3b81ff0206b05)

### Delete a charge

Billed something by mistake? You can delete a charge — including a visit's charge — or a discount from a draft or an unpaid invoice.

**1. Tap the charge**

Open the charge on the invoice and tap **Remove this charge**.

![A visit's charge offers Remove this charge](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/47-visit-charge-offers-remove-this-charge-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=8bdb8a924bae4aa2485e4ab15f1e1357)

**2. Confirm**

Jobsflow asks, for example, *"Delete the Hedge trimming, \$125.00? David won't be charged for it."* (For a discount: *David will pay the full price.*) You can add a **Note (for your records)** saying why. Tap **Delete charge**, or **Cancel**.

![The Delete charge sheet](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/40-delete-charge-sheet-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=b84bf852a5e894427e7ec6dcf72f0b49)

**3. Undo if you need to**

*Charge deleted.* appears at the top of the screen with **Undo**, and stays until you close it or something replaces it. Tap **Undo** to bring the charge back.

![The Undo message after deleting a charge](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/41-charge-deleted-undo-toast-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=24ec19b138b51d3aacca91fbca1fcf00)

![The charge restored](https://mintcdn.com/lawnstarter/F0Z2dDvNeCz-d8of/images/proflow/invoice-record/42-charge-restored-430.png?fit=max&auto=format&n=F0Z2dDvNeCz-d8of&q=85&s=0ce606941a3e7c44db7fe2626d8c02d8)

A deleted charge still shows in the customer's **All activity**, marked *Deleted* with the day and your note.

### Remove a credit

Tap the credit's row in the Totals, then **Remove this credit**. Jobsflow asks, for example, *"Remove this \$19.00 credit?"* and tells you what the customer's balance becomes. Tap **Remove credit** to confirm. Whatever the credit was paying off is unpaid again.

![Remove this credit on the credit's sheet](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/44-credit-sheet-remove-this-credit-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=ef59a9bb0f76750addb4303adf492902)

![Confirming the removal](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/45-remove-credit-confirm-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=d0e090bd81ff0e47a8dc4fd554102d45)

> [!NOTE]
>
> **Editing an invoice you've already sent.** The change saves, and the invoice reminds you that the customer has the old total. Tap **Resend** when you're ready. The invoice number and dates don't change.
>
> If your edit leaves nothing to pay — for example, a credit that covers what was still owed — the invoice reads **Paid**, and there's nothing to resend. Instead, **Send receipt** becomes the main button. It opens the send screen with the receipt's wording, so you can text or email the customer a receipt, or make a PDF of it. The History card then reads *Sent as a receipt by* followed by your name.
>
> ![A credit removed from a sent invoice, with the reminder to resend](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/46-credit-removed-needs-resend-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=91d6608de6bc07fe00d187166f0d4e5a)

## Use money held on the customer's account

Credit and paid deposits are held on the customer's account until you choose where they go. When a customer has some, the invoice shows an **Available on account** card — for example *Credit available to apply ($50.00)*. Each kind is named for what it is — *Deposit available to apply*, or *Deposit and credit available to apply ($400.00)* when the customer has both.

**1. Open the card**

Tap **Available on account**. Each credit and held deposit is listed with where it came from — for example *Apply account credit · Added · Oct 8 · Sorry for the missed visit · \$50.00*, or *Apply Deposit #00031* with the day and how it was paid.

![Available on account, closed](https://mintcdn.com/lawnstarter/mlk4jDNYiCVBWAMP/images/proflow/invoice-record/50-available-on-account-collapsed-430.png?fit=max&auto=format&n=mlk4jDNYiCVBWAMP&q=85&s=71c10ed9dc8525cb209d69c4072ec15b)

![Available on account, open](https://mintcdn.com/lawnstarter/tq_ncdW0QkSVfqaN/images/proflow/invoice-record/51-available-on-account-expanded-430.png?fit=max&auto=format&n=tq_ncdW0QkSVfqaN&q=85&s=fde260fb913701decbf3bfd7e4f789a5)

**2. Check what to apply**

Check a row. *Credit applied — $50.00 off this invoice.* The card now reads, for example, *$50.00 applied from David's account*, with **Total applied** and **Unpaid** beneath, and the send button's amount drops to match.

![Credit applied from the card](https://mintcdn.com/lawnstarter/mlk4jDNYiCVBWAMP/images/proflow/invoice-record/52-available-on-account-applied-430.png?fit=max&auto=format&n=mlk4jDNYiCVBWAMP&q=85&s=0f2a6366bc298f55632097242ab0cd0c)

To take it back off, uncheck the row, or tap the **Credit** line in the totals and choose **Remove this credit** — *Removing it puts the credit back on David's account.* Nothing is lost: *Credit removed — \$50.00 is held again.*

![The applied credit's sheet](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/53-applied-credit-sheet-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=8cffca8c12d71db7336316a5ccb333de)

Account credit pays the invoice's own charges first, then any prior balance carried over from an older invoice. When it pays a carried-over charge, that older invoice's **Totals** gain a row of their own naming where the credit came from — for example *Credit applied on #00042*, or *Credit applied on a later invoice* while that invoice is still a draft — so its balance still adds up. You and the customer see the same row.

### When held money pays the whole invoice

If the credit or deposit you apply covers everything on a draft, the draft is paid on the spot: it gets its invoice number and reads **Paid**. **Nothing is sent to the customer.** A message at the top says, for example, *"Invoice #00042 is paid with credit."* with **Undo**. It stays until you close it.

![The paid-with-credit message with Undo](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/60-paid-with-credit-toast-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=191b82903538f1500035bc5244d14164)

* **Undo** puts the draft back as it was and returns the money to the customer's account — *The draft is back. Nothing was sent.*
* **Send receipt** is the invoice's one button afterwards. It opens the send screen so you can text or email the customer a receipt, for the paid invoice, or make a PDF of it.

![The draft back after Undo](https://mintcdn.com/lawnstarter/VMaUK9DG1W8zmRG-/images/proflow/invoice-record/61-paid-with-credit-undone-430.png?fit=max&auto=format&n=VMaUK9DG1W8zmRG-&q=85&s=cf85c8496eecdbfe59e26a7ea9e8a2a9)

![Sending the receipt](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/62-send-receipt-composer-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=9f7abb6f31db69cbdb7298613a2d3775)

Once the invoice is paid, the **Available on account** card reads what was applied — for example *\$50.00 applied from David's account* — even if the customer still has more credit or deposits held. There's nothing left on this invoice to put them toward, so they wait for the next one.

Until a receipt goes out, you can still take the credit or deposit back off — the invoice goes back to **Unpaid**. After a receipt is sent, it's locked like any paid invoice.

**Undo** is only offered while it can still work. If it can't, a message says why and the credit or deposit stays applied — for example *A payment is on this invoice too, so the deposit stays applied.*, *A receipt went out for this invoice, so the credit stays applied.*, or *This invoice is archived, so the deposit stays applied.*

## Record a payment on a draft

A customer paid you on the spot before you sent anything? On a draft, **Record payment** sits under the send button — *Already paid? Record it. Nothing is sent to David.* It takes the charges you've checked.

What happens next depends on whether the payment covers the charges you've checked:

* **It pays them in full** — the draft gets its invoice number and reads **Paid**, but it **isn't sent** — *"Payment of \$40.00 recorded on Invoice #00042. Nothing was sent."* — with **Undo**. **Undo** brings the draft back; the payment stays on it.
* **It pays only part** — the draft stays a **Draft Invoice**, with the payment on it. It gets no number and nothing is sent; its line reads what's left, for example *$40.00 left of $90.00*. When you send it, it goes out as **Partially Paid** for what's left.

![The draft's Record payment button](https://mintcdn.com/lawnstarter/uHa6Jqzlo0QRn_17/images/proflow/record-payment-draft/01-draft-footer.png?fit=max&auto=format&n=uHa6Jqzlo0QRn_17&q=85&s=e0ceebab5694dd9ff17ee7c0ec087319)

![The payment recorded without sending](https://mintcdn.com/lawnstarter/LW_MeAHvlc5oW-s8/images/proflow/record-payment-draft/03-finalized-toast.png?fit=max&auto=format&n=LW_MeAHvlc5oW-s8&q=85&s=016cf97758c3cc1ae47ffdb1a1bf40e3)

An invoice like this is hidden from the customer until you send it.

## Send only some charges

When a draft holds more than one charge, each gets a checkbox — *"Deselect any item to take it off this invoice and hold it for later."* Uncheck any charge you're not ready to bill. The button counts what's going: **Send 1 of 2 charges — \$60.00**. The amount on the button is exactly what the customer will be asked to pay — tax included, and any credit already applied taken off.

The **Totals** card follows your checks too: subtotal, tax and **Unpaid** count only the charges you've checked, so they always match the button. Uncheck everything and the totals read **\$0.00**, and the button reads *Select a charge to send*.

![One charge unchecked](https://mintcdn.com/lawnstarter/voiMAWOR6TGAkItF/images/proflow/invoice-record/21-draft-one-unticked-430.png?fit=max&auto=format&n=voiMAWOR6TGAkItF&q=85&s=e85be78f454230b743f941b2055474db)

![The send button's amount with tax included, after unchecking a charge](https://mintcdn.com/lawnstarter/g5g9av4-ClV4ZWl2/images/proflow/invoice-record/31-draft-one-unticked-send-total-tax-in-430.png?fit=max&auto=format&n=g5g9av4-ClV4ZWl2&q=85&s=4a3c6285429fe6ae8ca843cd3042346c)

When you send, the checked charges go out on this invoice and the unchecked ones go back to the customer's **Ready to Invoice** list for next time. Nothing changes until you send.

![The checked charge sent as its own invoice](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/43-sent-the-ticked-charge-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=fd9c7fb5bb83430d72700f499974a2ca)

The next draft you create shows the sent invoice under **Also unpaid** while it's still unpaid.

![Also unpaid on the next draft](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/44-also-unpaid-on-the-next-draft-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=be1e8cf4e78b45fc9d1d357d5c7ca1be)

## Delete a draft

Tap **Delete draft** at the bottom of a draft (or in **⋯ More**). Jobsflow tells you what happens to its charges — for example *"Its 2 charges (\$185.00) go back to Ready to Invoice."* If the customer has a service plan, it reminds you that the plan bills again on its next billing day and that charge goes to Ready to Invoice too. To stop that, pause the plan on the service. Tap **Delete draft** to confirm, or **Cancel**.

![Deleting a draft](https://mintcdn.com/lawnstarter/SCHcAhJXRVkzcAzL/images/proflow/invoice-record/40-delete-draft-sheet-safe-area-430.png?fit=max&auto=format&n=SCHcAhJXRVkzcAzL&q=85&s=94f3d69181365e927c1569c5d1057943)

> [!NOTE]
>
> Deleting a draft never deletes its charges — they wait in Ready to Invoice for your next invoice. To stop billing a charge, [delete the charge](#delete-a-charge) instead. Only drafts can be deleted — once an invoice is sent, archive it instead.

If the customer still has an old link to a draft you deleted, opening it takes them to their account page instead of an error, so they can still see anything else they have with you.

## Archive an invoice

Some invoices will never be paid. Archiving takes the invoice off your Money screen, your follow-up lists and your unpaid total without pretending it was paid.

**1. Open ⋯ More and tap Archive invoice**

The sheet asks, for example, *"Archive invoice #00042?"* — *Hides it from David and from your unpaid total. Unarchive brings it back.*

![The archive sheet](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/invoice-record/10-archive-sheet-430.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=18bae8de8840ff158d587cf5325ba0c9)

**2. Pick a reason**

Under **Why?**, choose **Bad debt** — *You're writing it off. It's marked as bad debt for your accounting.* — or **Other**.

![Choosing Other](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/invoice-record/11-archive-sheet-other-430.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=fbc17394761c51fdda8f02719321df25)

**3. Tap Archive invoice**

The invoice now reads **Archived**, with a note such as *Hidden from David and from your unpaid total.* (or *\$240.00 written off as bad debt.*).

![An archived invoice](https://mintcdn.com/lawnstarter/L3x_J8Ov7LH2JoCf/images/proflow/invoice-record/12-archived-430.png?fit=max&auto=format&n=L3x_J8Ov7LH2JoCf&q=85&s=3297b25d91d67eb2efb7755db7c19ae6)

When you archive an invoice as **Bad debt** with money still owed, its **Totals** end on **Written off** instead of **Unpaid**, showing the amount you wrote off — the same figure your billing history calls *written off*. An invoice archived as **Other** keeps reading **Unpaid**.

![A bad-debt invoice whose Totals read Written off](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoice-record/bad-debt-written-off-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=09bc715ae49b512a02eb93bf4d0589fc)

An archived invoice is **hidden from the customer** — their link shows *This invoice is no longer available*. It can't be edited, and no late fee or reminder goes out. If they pay you anyway, **Record payment** is still on the invoice. Archived invoices sit behind **Show archived** on the Invoices list, and Money shows them on their own **archived** line. To bring one back, open it and tap **⋯ More → Unarchive** — *Invoice #00042 is back on Money.*

![The More menu on an archived invoice](https://mintcdn.com/lawnstarter/L3x_J8Ov7LH2JoCf/images/proflow/invoice-record/13-archived-more-430.png?fit=max&auto=format&n=L3x_J8Ov7LH2JoCf&q=85&s=310595118a9d27e4ef1959e5012c9cc7)

Drafts are deleted, never archived, and a paid invoice has nothing to archive.

## Preview as customer

Tap **Preview** at the bottom of the invoice (or **Preview as customer** in **⋯ More**, or on the [Send invoice](/help/billing/sending-payment-links) screen) to see the invoice exactly as the customer will — with your payment options, tip step and pay button. A banner reads *"Preview — nothing here is live."* Nothing can be tapped and nothing is saved; tap **Close** to go back. On a draft, the preview shows only the charges you've checked. When the customer will first meet the ["How was your service?" screen](/help/billing/service-ratings), the preview leads with it too.

![Previewing a draft as the customer](https://mintcdn.com/lawnstarter/D6kAd8werB39F0Us/images/proflow/invoicing/preview-as-customer-cards-430.png?fit=max&auto=format&n=D6kAd8werB39F0Us&q=85&s=ef68f684e5e042e5fbd3c587052c6041)

> [!NOTE]
>
> **Using Jobsflow from your home screen?** Links that open the customer's own page — **Preview as customer** on a sent invoice, **Open customer portal**, and the report preview on a visit — open in your phone's browser (Safari or Chrome) rather than inside the Jobsflow app, so you can close it and land straight back where you were.

## Customer billing address

The invoice shows the customer's billing address. If they don't have one, Jobsflow uses the service address — the [Send invoice](/help/billing/sending-payment-links) screen tells you so and offers **Use a different address**. You can also edit it on the customer's profile (**Edit** → **Billing Address**).

## Other unpaid invoices

Jobsflow no longer carries old charges onto a new invoice. Each invoice bills its own charges, and if the customer has other unpaid invoices, they're listed under **Also unpaid** — for example *Also unpaid: #00001 · \$60.00* — on your copy and the customer's, so they can see everything they owe.

![Also unpaid on the customer's copy](https://mintcdn.com/lawnstarter/L3x_J8Ov7LH2JoCf/images/proflow/invoice-also-unpaid/01-invoice-430.png?fit=max&auto=format&n=L3x_J8Ov7LH2JoCf&q=85&s=663dd6df7c88f9d6632f60cd20c95f45)

Older invoices made before this change may still show a **Prior balance** section with charges carried from an earlier invoice (on the customer's copy it's headed **Carried over from earlier invoices**). Those charges are still owed on the invoice that first billed them, and an [automatic late fee](/help/billing/payment-terms#a-late-fee-is-never-charged-on-another-late-fee) for them is only ever charged there.

## What customers see

The customer opens their invoice from the link you send. Any [licenses, certifications and insurance](/help/getting-started/settings#licenses-certifications-and-insurance) you've added show at the foot of their invoice. A sent invoice keeps the entries it was sent with, even if you change them later. See [Customer payment portal](/help/customers/customer-portal) for the full customer experience.

![Your licenses at the foot of the customer's invoice](https://mintcdn.com/lawnstarter/a9NYzI9Lk7xgtnF-/images/proflow/customer-portal/invoice-licenses.png?fit=max&auto=format&n=a9NYzI9Lk7xgtnF-&q=85&s=80fea2d5437e8eb6fac3822a52c21c1c)
