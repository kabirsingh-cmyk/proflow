# Payment terms and due dates

> Choose when invoices are due, set your next invoice number, add an automatic late fee, and decide whether customers see the due date and past-due wording

## What payment terms do

Payment terms set the **due date** on every invoice you send. When you send an invoice, Proflow counts forward from the send date by the number of days you've chosen and stamps that as the due date. The due date is what decides when an invoice counts as **Overdue** on your [Money](/help/billing/money-overview) page.

You choose one **default** for the whole business, and you can give any customer their own terms — a commercial account on **Net 30**, say, while everyone else stays on **Net 7**. See [Terms for one customer](#terms-for-one-customer).

## Where to find the setting

Click **Business** in the sidebar, then **Payments**. The **Invoice Settings** card sits in the **Invoice settings** group at the bottom of the page, below the Stripe, Venmo, Cash App and PayPal cards. It holds everything about what an invoice looks like to your customer — your payment terms, your [next invoice number](#next-invoice-number), the past-due wording switch, the [Google review request](/help/billing/google-reviews#turning-the-request-on-or-off), and your [tipping options](/help/billing/tips) — all saved together with one **Save** button.

![The payment settings page, with Payment settings above Invoice settings](https://mintcdn.com/lawnstarter/-H5Z6-7qiHJGJa0N/images/proflow/billing-settings/01-two-groups.png?fit=max&auto=format&n=-H5Z6-7qiHJGJa0N&q=85&s=7d9239a32f680c53efd8b238283af753)

> [!NOTE]
>
> The same **Invoice Settings** card also appears on the **Business Profile** settings page, so you can change it from either place.
>
> **Payments** only appears on the **Business** page for the **Admin** role and the business Owner — payment settings are one of the admin-level powers. See [Roles and permissions](/help/team/roles-and-permissions).

## Choosing your terms

Pick an option from the **Payment terms** dropdown:

| Option | When the invoice is due |
| - | - |
| **Upon receipt** | Immediately, the moment the invoice is sent |
| **Net 7** | 7 days after the invoice is sent (default for new accounts) |
| **Net 15** | 15 days after the invoice is sent |
| **Net 30** | 30 days after the invoice is sent |
| **Custom** | A number of days you choose |

Click **Save** when you're done. An *Invoice settings updated.* confirmation appears.

> [!NOTE]
>
> **New accounts start on Net 7.** A freshly sent invoice gets a week before it's considered late, so a customer who opens their invoice the same day never lands on something that's already past due. If your account was created before this change, your existing choice is untouched — switch it here whenever you like.

### Setting a custom due period

If none of the presets match how you bill, pick **Custom** from the dropdown. A **Custom due days** field appears underneath — type the number of days after sending that the invoice should be due (for example `45`), then click **Save**.

Custom terms must be between **1 and 180 days**. Leave the field blank or enter a number outside that range and Proflow shows an error under the field instead of saving.

> [!NOTE]
>
> Once saved, a custom period shows up as **Custom** in the dropdown with your number still filled in, so you can adjust it later without re-picking the option.

> [!WARNING]
>
> Changing your terms applies to **new invoices only**. Invoices you've already sent keep the due date they were given — the due date is fixed the moment an invoice is sent.

## Terms for one customer

Open the customer's page. The top card has a **Payment terms** row, reading **Same as my default** until you change it.

![The Payment terms row on the customer's top card](https://mintcdn.com/lawnstarter/wfZ8vHIkDw4SgZ4m/images/proflow/customer-payment-terms/01-row.png?fit=max&auto=format&n=wfZ8vHIkDw4SgZ4m&q=85&s=4493d7c5b95eee21e03fb715cee0b4e6)

Tap it to open the **Payment terms** sheet — *Applies to this customer's new invoices; it does not change ones you've already sent.* Pick **Same as my default** (it names your current default, for example *Same as my default (Net 7)*), **Upon receipt**, **Net 7**, **Net 15**, **Net 30**, or **Custom**, and tap **Save**.

![The Payment terms sheet for one customer](https://mintcdn.com/lawnstarter/JPTFdQ95-Ku6ccI9/images/proflow/customer-payment-terms/02-sheet.png?fit=max&auto=format&n=JPTFdQ95-Ku6ccI9&q=85&s=6da75a55c38a62ab700c82d654c676e0)

![A customer set to Net 30](https://mintcdn.com/lawnstarter/wfZ8vHIkDw4SgZ4m/images/proflow/customer-payment-terms/03-net-30.png?fit=max&auto=format&n=wfZ8vHIkDw4SgZ4m&q=85&s=2a64654fd2429dd8e948001070f4d285)

A customer on **Same as my default** follows your business default, including when you change it later. When you send an invoice, the **Send invoice** screen's **What sending locks** section spells out which terms apply and where they came from — for example *Net 30 — from David Chen's settings. Due Sep 25.*

## Next invoice number

Switching to Proflow from another invoicing tool? You can pick up where your old numbering left off, so your first Proflow invoice doesn't start over at #00001.

**1. Find the Next invoice number row**

Click **Business** in the sidebar, then **Payments**. In the **Invoice Settings** card, the **Next invoice number** row sits just below your payment terms. Its caption tells you the number your next invoice will take — for example *Your next invoice will be #00319. Set this to continue from another system's numbering.*

![The Next invoice number row](https://mintcdn.com/lawnstarter/Wlfs0J4rsCbhnHZ8/images/proflow/invoice-numbering/01-row-430.png?fit=max&auto=format&n=Wlfs0J4rsCbhnHZ8&q=85&s=d60605804b9ec16c946aa97afc1ec794)

**2. Enter the number you want next**

Type the number your next invoice should have — for example, if your last invoice in your old system was #00499, enter `500`. Then click **Save**. The caption updates to the new number.

![The caption names the new number after saving](https://mintcdn.com/lawnstarter/Wh1CahU0Em5ofK9W/images/proflow/invoice-numbering/03-moved-430.png?fit=max&auto=format&n=Wh1CahU0Em5ofK9W&q=85&s=b2666857026ac91d4b475cf17dc3d66d)

**3. Send as usual**

The next invoice you send takes that number, and the ones after it count up from there. When you send, the **What sending locks** section of the **Send invoice** screen names the number the invoice is about to get — for example *assigns Invoice #00500*.

![What sending locks names the next invoice number](https://mintcdn.com/lawnstarter/G2sFgBUUvh4EGpBO/images/proflow/invoice-numbering/04-send-locks-430.png?fit=max&auto=format&n=G2sFgBUUvh4EGpBO&q=85&s=f7eaae8f4e77c15e5b75d11313188443)

You can move the number **up** as far as you like — skipping numbers is fine. You can't move it **below** an invoice you've already sent, so no two invoices ever share a number. If you try, Proflow doesn't save the number and explains under the field — for example *Has to be above #00318, your highest invoice so far.*

![The number refused because it's below an invoice already sent](https://mintcdn.com/lawnstarter/Wlfs0J4rsCbhnHZ8/images/proflow/invoice-numbering/02-refused-430.png?fit=max&auto=format&n=Wlfs0J4rsCbhnHZ8&q=85&s=facd35b5c523d11529263ececead8ddb)

> [!NOTE]
>
> Changing the number never renumbers an invoice you've already sent — the number on your customer's copy stays the same. Drafts don't have a number yet; they take the next number at the moment you send them.

## Automatic late fee

Proflow can add a late fee to an invoice that's still unpaid after its due date. You choose the percentage and how many days of grace to give. Proflow adds the fee once, and the customer is told ahead of time on the invoice itself.

### Setting up your late fee

**1. Turn on the switch**

Click **Business** in the sidebar, then **Payments**. In the **Payment terms** card, below the terms dropdown, turn on **Charge a late fee automatically**.

**2. Enter the percentage and the grace days**

Two fields appear:

* **Late fee**: the percentage of the unpaid balance to charge, from **0.5% to 25%**.
* **Days after the due date**: how long to wait. **0** adds the fee the day after the due date, and **7** gives a week's grace. The most you can enter is **60**.

A line under the fields describes your rule in plain words. For example: *An invoice still unpaid the day after its due date takes a 8% fee on what is owed. Invoices already sent keep the rule they were sent with.*

![The late fee switch turned on, with an 8% fee charged the day after the due date](https://mintcdn.com/lawnstarter/U1abhTI3p2kJIgao/images/proflow/late-fee/01-settings-rule.png?fit=max&auto=format&n=U1abhTI3p2kJIgao&q=85&s=86b1fd623bca13411a35d140ac7a446b)

**3. Save**

Click **Save**. The *Invoice settings updated.* confirmation appears. To stop charging late fees, turn the switch off and save.

> [!WARNING]
>
> The rule only applies to invoices you **send after** you save it. Each invoice keeps the rule it was sent with. Changing or turning off the rule doesn't change invoices you've already sent, and invoices sent before you set a rule never get a late fee.

### What your customer sees before the fee

An unpaid invoice that was sent under a late-fee rule shows a notice under its totals, on your copy and on the customer's copy (online, printed and emailed). For example: *A late fee of 8% applies after Oct 14.* The date is the last day the customer can pay without the fee.

The notice only appears when Proflow will actually charge the fee. It's left off a draft, a paid or archived invoice, a LawnStarter marketplace customer's invoice, and any invoice once its late fee has been added. It's also left off while you've [turned off invoicing](/help/billing/how-billing-works#turn-off-invoicing), and when the fee day fell while invoicing was off — so your customer is never warned about a fee that won't come.

![The late fee notice under the invoice totals](https://mintcdn.com/lawnstarter/U1abhTI3p2kJIgao/images/proflow/late-fee/02-record-notice.png?fit=max&auto=format&n=U1abhTI3p2kJIgao&q=85&s=6b4e2743b0f44a9da2333e4192fd1445)

### When the fee is added

Every morning, Proflow checks your unpaid invoices. When an invoice is more than the number of grace days past its due date, Proflow:

1. Creates **one** charge, called something like **Late fee (8%)**. The fee is the percentage of that invoice's **own** charges still unpaid, so a partly paid invoice is only charged on what's left.
2. Puts the fee in the customer's [Ready to Invoice](/help/billing/customer-balances#ready-to-invoice) list. The overdue invoice itself doesn't change — its total stays the same and nothing is re-sent to the customer.
3. Records the fee in the overdue invoice's **History** as *automatic*, for example *Added Late fee (8%) · \$8.00 — automatic*.
4. Lets you know in [Updates](/help/getting-started/updates), behind the bell — for example *A late fee of 8% (\$8.00) on Marcus's overdue invoice #00012 goes to Ready to Invoice. It goes on the next invoice you send them.*

The notice is removed from the overdue invoice once the fee is created. The customer's copy of that invoice keeps its original total.

![The overdue invoice's History names the late fee, and its total is unchanged](https://mintcdn.com/lawnstarter/U1abhTI3p2kJIgao/images/proflow/late-fee/03-record-fee-waits-in-ready-to-invoice.png?fit=max&auto=format&n=U1abhTI3p2kJIgao&q=85&s=6d8738e19beebc378c1f5c9bdd26f9d3)

![The customer's copy of the overdue invoice, without the fee](https://mintcdn.com/lawnstarter/U1abhTI3p2kJIgao/images/proflow/late-fee/04-customer-copy-without-the-fee.png?fit=max&auto=format&n=U1abhTI3p2kJIgao&q=85&s=2f75d1d4eaf21e710a501da3ce5ff662)

The next time you tap **Create invoice** for that customer, the fee goes on the new draft with their other ready charges, and the customer sees it when you send that invoice.

![The next draft carries the late fee](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/late-fee/05-next-draft-carries-the-fee.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=de4b75ee8ba6f379411b205c4ed3bd84)

> [!NOTE]
>
> A late fee is only ever created **once** for an invoice. It's never added for a draft, a paid invoice, an archived invoice, or a LawnStarter marketplace customer's invoice — nor while invoicing is turned off, or for a fee day that fell while it was off. To waive a fee, delete it from Ready to Invoice (or from the draft it's on) like any other charge. Proflow won't add it again.

### A late fee is never charged on another late fee

The fee only counts the invoice's own charges. A late fee is never charged on another late fee, and older invoices that still carry an unpaid **Prior balance** from an earlier invoice are only charged for that balance on the invoice that first billed it.

## Showing overdue status to customers

By default, the invoice your customer opens stays **neutral**. The page is headed **Pay invoice**, the invoice shows only its **Issued** date, and the **due date isn't printed at all** — so nothing on the page tells the customer they're behind, even when the date has already passed.

![Customer invoice with the neutral heading and no due date](https://mintcdn.com/lawnstarter/jk8t8TPkJP99m-lz/images/proflow/settings/show-overdue/01-portal-neutral-heading.png?fit=max&auto=format&n=jk8t8TPkJP99m-lz&q=85&s=3c4ecc41b18a68924aa8a33cb471beb7)

If you'd rather your customers see the deadline — and see when they've missed it — turn on **Show overdue status to customers** in the same **Invoice Settings** card.

**1. Open the Invoice Settings card**

Click **Business** in the sidebar, then **Payments**. The **Show overdue status to customers** switch sits just under the payment terms in the **Invoice Settings** card and is **off** by default.

![The Show overdue status to customers switch, turned off](https://mintcdn.com/lawnstarter/J210w_2UiszI7gfl/images/proflow/settings/show-overdue/02-settings-toggle-off.png?fit=max&auto=format&n=J210w_2UiszI7gfl&q=85&s=64f3e93e4f47edccf73620cc2bad49a8)

**2. Turn the switch on and save**

Tap the switch, then click **Save**. The *Invoice settings updated.* toast confirms the change.

![The switch turned on and saved](https://mintcdn.com/lawnstarter/J210w_2UiszI7gfl/images/proflow/settings/show-overdue/03-settings-toggle-saved.png?fit=max&auto=format&n=J210w_2UiszI7gfl&q=85&s=2366253a4ed06e6391bf9fb348293072)

**3. Customers now see the due date**

The **Due** date appears on every unpaid invoice. Once that date passes, the payment heading changes from **Pay invoice** to **Pay past due invoice**. Invoices that aren't past due still read normally — they just show their due date.

![Customer invoice with the past due heading](https://mintcdn.com/lawnstarter/jk8t8TPkJP99m-lz/images/proflow/settings/show-overdue/04-portal-past-due-heading.png?fit=max&auto=format&n=jk8t8TPkJP99m-lz&q=85&s=fe80600d759d271a060e9cd605b6b522)

> [!NOTE]
>
> The switch only changes what your **customer** sees. Your own copy of the invoice always shows the due date — for example *Due Sep 6 · 12 days late* — and your bookkeeping is untouched either way: overdue invoices still show in the **overdue invoices** row on [Money](/help/billing/money-overview), still sit in the **Overdue** group of your [Invoices list](/help/billing/invoices#the-invoices-list), and still count on Home's **Overdue payments** item. Turning the switch off never changes *when* an invoice counts as overdue — it only stops the deadline being shown to the customer.

### Which one should I pick?

* **Leave it off** if you'd rather follow up on late payment yourself, in your own words — by text, call, or with **Send a reminder** on the invoice. The invoice page stays a plain request to pay, with no deadline printed on it.
* **Turn it on** if you want the deadline visible on the invoice and a past-due label doing the nudging for you the moment that date passes.

Either way, pairing the setting with realistic terms helps: a customer on **Upon receipt** is technically late the day after you send, while **Net 7** gives them a week before anything changes.

## Related

* [Tips and gratuity](/help/billing/tips) — the tipping options in the same card
* [Service ratings](/help/billing/service-ratings) — how customers rate your service before they pay
* [Managing invoices](/help/billing/invoices) — the invoice lifecycle and statuses
* [Money overview](/help/billing/money-overview) — where overdue invoices show up for you
* [Customer portal](/help/customers/customer-portal) — what customers see when they open their invoice
* [Setting up payment processing](/help/billing/stripe-setup) — connect Stripe so customers can pay online
