# Customer payment portal

> Give customers access to view their invoices and pay online

## Overview

The customer portal is a simple, secure set of pages where customers can read their [service reports](/help/customers/service-reports), view their invoices, see all charges, add a tip, and pay online with a credit card. Each customer gets a unique link that you can share via text or email. No login is required — customers just open the link.

> [!NOTE]
>
> To take card payments online, you'll need to [connect your Stripe account](/help/billing/stripe-setup) first. Without it, customers can still view their invoices — and pay you with [Venmo, Cash App or PayPal](/help/billing/payment-apps) if you've turned them on, or see how to reach you to arrange payment.

## How it works

1. You send a link to a customer — an invoice from the **Send invoice** screen, or a [service report link](/help/routes/sending-service-reports) when you finish a visit
2. Customer opens the link (no login required)
3. From any page, the header's back chevron takes them to their portal home — their account page, with what they owe, their invoices, plans, payments, and **Your visits**
4. Customer taps an invoice to view the full breakdown
5. The first time a customer opens an invoice for a completed job, they're shown a **service review page** where they can rate the service and add a tip — both optional
6. Customer pays by card (when Stripe is connected) or with Venmo, Cash App or PayPal (when you've turned them on)
7. Payment is processed and applied to the invoice automatically

## How your links look when shared

When a customer gets one of your links in a text, iMessage, WhatsApp, Messenger or an email, their phone or app usually shows it as a small preview card instead of a bare web address. Each kind of link has its own picture, a title with your business name, and one short line:

| Link | Title on the card | Line under it |
| - | - | - |
| Quote | **Quote from** (your business name) | *Review the details and approve online.* |
| Invoice | **Invoice from** (your business name) | *See what you owe and how to pay.* |
| Service report | **Service report from** (your business name) | *See what was done on your visit.* |
| Customer portal | Your business name | *Invoices, payments and visits in one place.* |
| Photo upload ([Ask for photos](/help/customers/assessments#asking-for-photos)) | **Send photos to** (your business name) | *A few wide shots and a close-up of anything tricky works best.* |

For example, if your business is Green Acres Lawn Care, an invoice link shows up as **Invoice from Green Acres Lawn Care**.

> [!NOTE]
>
> Customers sometimes forward these links, so the card only ever shows your business name. It never shows an amount, an invoice or quote number, the customer's name, their address, a service or a date. The card stays the same after a quote or invoice is withdrawn. Your [request form link](/help/customers/contact-form#shareable-link) gets its own card too.

## Share the portal link from the customer's page

You don't have to wait for an invoice to go out. Open a customer's page and, under **Pays by** on the top card, tap **Share customer portal access**.

![The Share customer portal access row on the customer's top card](https://mintcdn.com/lawnstarter/QE1FnfrQrgB46K6n/images/proflow/customer-portal/01-share-portal-row.png?fit=max&auto=format&n=QE1FnfrQrgB46K6n&q=85&s=d3450dd2811fb9b6776e61de259ba593)

The **Customer portal** sheet opens with:

* **The link itself**, with a **Copy link** button. Paste it into a text or an email. When Jobsflow sends texts for your account, a **Send text** button above it texts the link to the customer for you — see [Texting your customers](/help/customers/texting-customers).
* **The text** — the message that goes with the link appears in an editable box above the buttons, written from your **Customer portal link** [message template](/help/customers/message-templates). Edit it for this customer, or turn on **Save as the default Customer portal link text** to make your wording the new default.

![The Customer portal sheet with the editable text and Save as default switch](https://mintcdn.com/lawnstarter/QE1FnfrQrgB46K6n/images/proflow/customer-portal/04-share-sheet-save-as-default-off.png?fit=max&auto=format&n=QE1FnfrQrgB46K6n&q=85&s=b78b5978b9625a952794169632653eee)

* **What \[name] sees** — a preview of their portal: your business name, their name, and each invoice or service report with its status badge (**Paid**, **Refunded**, **Unpaid**, or **Completed**). If there's nothing for them to see yet, the preview says so rather than showing an empty page.
* **Open customer portal**, which opens their page in a new tab so you can check it yourself. If you use Jobsflow from your home screen, it opens in your phone's browser instead of inside the app.

![The Customer portal sheet with the link and preview](https://mintcdn.com/lawnstarter/QE1FnfrQrgB46K6n/images/proflow/customer-portal/02-portal-sheet.png?fit=max&auto=format&n=QE1FnfrQrgB46K6n&q=85&s=b2048b7a07358bec0edf015ae3520210)

Tapping **Copy link** confirms with a **Link copied!** message.

![Link copied confirmation](https://mintcdn.com/lawnstarter/QE1FnfrQrgB46K6n/images/proflow/customer-portal/03-link-copied.png?fit=max&auto=format&n=QE1FnfrQrgB46K6n&q=85&s=40214a3f52de21d95baae7b543ef8f71)

![The Customer portal sheet with Send text](https://mintcdn.com/lawnstarter/QE1FnfrQrgB46K6n/images/proflow/customer-portal/share-sheet-proflow-sends.png?fit=max&auto=format&n=QE1FnfrQrgB46K6n&q=85&s=37298c7b34d5aba4d8fe8a37dc8bef29)

> [!WARNING]
>
> Anyone with the link can open it — there's no password. Treat it like the customer's own copy of their invoices and send it only to them.

> [!NOTE]
>
> The row only appears for team members whose role allows sharing payment links. See [Roles and permissions](/help/team/roles-and-permissions).

## Send an invoice

Open the invoice — from **Money → All invoices**, from the customer's billing history, or from the **Charged** row on a completed visit — and tap **Send invoice**. The **Send invoice** screen lets you choose **Text**, **Email**, or **Print / PDF**, shows who it's going to, and lets you **Preview as customer** before anything goes out. Every invoice you send carries the customer's own link to this portal. See [Sending invoices and reminders](/help/billing/sending-payment-links) for the full walkthrough.

![The Send invoice screen](https://mintcdn.com/lawnstarter/p6shNRBHBtg66AW_/images/proflow/send-invoice/05-billing-send-screen.png?fit=max&auto=format&n=p6shNRBHBtg66AW_&q=85&s=21b88d1954ef03a8ebac3d17cccf0e0b)

> [!NOTE]
>
> The link always shows the invoice as it stands right now. If you add a charge or record a payment after sending, the customer sees the updated balance the next time they open it.

## What customers see

### Every page carries the same header

Your business name — with your logo beside it, if you've uploaded one in [Business Profile settings](/help/getting-started/settings#business-logo) — sits at the top of every portal page: service reports, quotes, invoices and the portal home. Alongside it are a back chevron to the customer's portal home (on every page but the home itself) and a **Contact us** button.

![A report with the back chevron](https://mintcdn.com/lawnstarter/UA7oIDul-toOGsSI/images/proflow/portal-shell/01-report-with-back-430.png?fit=max&auto=format&n=UA7oIDul-toOGsSI&q=85&s=0f24397e6069d08048b86a34a6a91d7b)

![The portal home, with no back chevron](https://mintcdn.com/lawnstarter/UA7oIDul-toOGsSI/images/proflow/portal-shell/02-home-no-back-430.png?fit=max&auto=format&n=UA7oIDul-toOGsSI&q=85&s=d35432d8622dfc5f05047dfe9ba8dc8d)

**Contact us** opens a sheet with **Call**, **Text message** and **Email** rows, built from the business phone and email you set in [Business Profile settings](/help/getting-started/settings). With no business phone saved, the **Call** and **Text message** rows use the phone number you signed up with. A detail Jobsflow has no value for is left out.

![The Contact us sheet](https://mintcdn.com/lawnstarter/VrVQxuQ13EtSfDKK/images/proflow/portal-shell/04-contact-us-sheet-430.png?fit=max&auto=format&n=VrVQxuQ13EtSfDKK&q=85&s=389cf1e6f8d0f5e3bee1f10b97e366ee)

![The Contact us sheet on a computer](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/portal-shell/06-contact-us-sheet-desktop.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=b23f163c00418e56da0fe266eb2be3e3)

![The portal header with no Contact us button, for a business with no phone or email set](https://mintcdn.com/lawnstarter/uJFXlObjwZhdKiR4/images/proflow/portal-contact-states/03-contact-us-absent-430.png?fit=max&auto=format&n=uJFXlObjwZhdKiR4&q=85&s=1db921deb5bd46f29d9ed8d7685221b7)

The header is hidden when the customer prints — see [Printing invoices](/help/billing/printing-invoices).

### The account page

The portal home is the customer's account page. It opens with a card showing their name and **You owe** — the total of the invoices you've sent them that are still unpaid, for example *You owe \$580.73*. Charges you haven't put on a sent invoice yet aren't counted.

![The customer's account page with You owe at the top](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-account/01-account-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=9d2bba265fd122d64292e0c8f54259d1)

![The account page on a computer](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-account/02-account-desktop.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=008643480cbe54b612e9090d58e57fe5)

Below that, the page lists:

* **Invoices and reports** — see [Invoice list](#invoice-list) below. If the customer has credit on their account, a line beneath the list says so — for example *Credit \$5.00 · Lu Blue Pools can use it on a future invoice*. Credit is never taken off by itself; you choose when to apply it.
* **Your plans** — each subscription plan they're on, with the date and amount of the next invoice (for example *Next invoice Dec 11 · \$225.00*) and how far it's paid through
* **Your payments** — each payment they've made, titled by how they paid (for example *Cash payment*) with the day it was paid, the amount, and where the money went — for example *#00012 · $40.00; $5.00 credit*. A payment that was partly refunded also says how much came back
* **Your visits** — see [Your visits](#your-visits) below

A section with nothing in it isn't shown. If the customer opens an old link to a draft invoice that has since been removed, they land on this account page.

### Invoice list

Under **Invoices and reports**, the customer sees their invoices and service reports. Each entry shows one of the following:

**Invoices** (with a dollar amount):

* **Unpaid** — money is still owed. Once part of it has been paid, the entry shows what's left alongside the original total — for example *$40.00 left of $80.00*
* **Paid** — fully settled
* **Refunded** — the money paid for it was given back

**Service reports** (no dollar amount):

* **Completed** — an older \$0 service report. No payment is required; tapping it shows the service details. A visit covered by a subscription plan no longer creates one of these — its report is the visit's own page (see [Service reports](#service-reports) below).

They can tap any item to view details and, for invoices, complete payment.

If a customer has no invoices or service reports, they see a "You're all set!" confirmation message.

### Your visits

Underneath the invoices sits a **Your visits** section — the customer's own record of the work, with no money in it. It has two groups:

* **Upcoming** — the next visit booked for each of their services, soonest first
* **Past** — the most recent completed visit of each service, newest first

Each group's **Show more** opens the whole of it: the full schedule ahead, and the full history behind. A group with nothing in it isn't shown at all.

![Your visits on the portal home](https://mintcdn.com/lawnstarter/KuP4Zy38hIxZp47w/images/proflow/customer-portal/home-visits-01-430.png?fit=max&auto=format&n=KuP4Zy38hIxZp47w&q=85&s=4c9103986d9c3a854cceee9b73249840)

![Your visits expanded](https://mintcdn.com/lawnstarter/KuP4Zy38hIxZp47w/images/proflow/customer-portal/home-visits-02-expanded-430.png?fit=max&auto=format&n=KuP4Zy38hIxZp47w&q=85&s=4e4d4cb0951912b7e720b3751d40d2b4)

![Your visits on a computer](https://mintcdn.com/lawnstarter/KuP4Zy38hIxZp47w/images/proflow/customer-portal/home-visits-03-desktop.png?fit=max&auto=format&n=KuP4Zy38hIxZp47w&q=85&s=a29fced1e6bc339b64e4f51be1dea6df)

Each row names the service and the date. A past visit whose [report you sent](/help/routes/sending-service-reports) also reads **Report sent** and, once the customer rated it, their stars as text — *Aug 28 · Report sent · 5 of 5* — and tapping it opens that report.

![A reported row beside an unreported one](https://mintcdn.com/lawnstarter/6LLQnwgmtgkDbP6O/images/proflow/report-visit-row/rated-and-unrated.png?fit=max&auto=format&n=6LLQnwgmtgkDbP6O&q=85&s=f9fa365f22252764deff004a337a38a6)

Rows that have no report to open aren't tappable: upcoming visits, and completed visits whose report you haven't sent. Nothing of a report is shown before you've chosen to send it.

![An upcoming visit row](https://mintcdn.com/lawnstarter/6LLQnwgmtgkDbP6O/images/proflow/report-visit-row/upcoming.png?fit=max&auto=format&n=6LLQnwgmtgkDbP6O&q=85&s=b8b89ebbc6e4b5de677445a48183ee6e)

> [!NOTE]
>
> Assessment visits and [marketplace visits](/help/marketplace/marketplace-jobs) are never listed here, and neither are cancelled or rescheduled ones.

### Service reports

A completed visit's [service report](/help/customers/service-reports) is the customer's copy of the work: what you did, anything your checklists recorded, the photos, a place to rate you, and the bill if it rode along. It has a page of its own, opened from the link you sent or from **Your visits**.

![The customer's service report](https://mintcdn.com/lawnstarter/7IWHmy6QT0VRQARd/images/proflow/visit-report/01-report-430.png?fit=max&auto=format&n=7IWHmy6QT0VRQARd&q=85&s=079827a9d1516589fda2108114060b50)

When you complete a visit that a subscription plan already covers (for example, a weekly visit included in a flat-rate monthly plan) and send its report, the customer gets the visit's report page — *Your service today*, or *Your service on \[day]* for a visit on another day — with no invoice and no \$0 amount on it. Nothing is owed, so nothing is billed; the visit waits on their draft as an **Included** line until there's something to bill.

![A subscription visit's report, with no invoice on it](https://mintcdn.com/lawnstarter/F32m1C_eWqN5iyHY/images/proflow/service-report/05-subscription-visit-report.png?fit=max&auto=format&n=F32m1C_eWqN5iyHY&q=85&s=4737ac8b340477c8f4440a12cf2ee960)

The summary is the **Customer notes** you wrote when completing the visit, drafted for you by AI Assist if you used it. It gives customers a clear, readable account of the visit without exposing your internal notes — a record of every visit, even when no invoice is generated.

### What we recorded

If you use [checklists](/help/checklists/overview) and mark items to include in the customer summary, those filled-in items appear under a **What we recorded** heading, grouped under the checklist they came from — readings, completed tasks, and even a customer signature (shown as **Signed by customer**).

![Checklist answers on a customer's document](https://mintcdn.com/lawnstarter/4GTsoDlONpGC62ZT/images/proflow/checklist-service-report/02-subscription-visit-report.png?fit=max&auto=format&n=4GTsoDlONpGC62ZT&q=85&s=7e6c12af2b4680b582c78dcf480760f3)

You control which items appear when you build the checklist — see [The customer Service Report](/help/checklists/completing-checklists#the-customer-service-report).

### Service review

The first time a customer opens an invoice tied to a completed service appointment, they're shown a **"How was your service?"** page before the invoice. It gives them a chance to rate their experience, add a tip, and preview the full invoice they're about to pay. Rating and tipping are both optional — they can tap **Continue to payment** without either. The page appears once per invoice; opening the link again goes straight to the invoice. See [Service ratings](/help/billing/service-ratings).

![Service review screen with the stars and the tip question](https://mintcdn.com/lawnstarter/0FfgmRW-cGn8lwj0/images/proflow/optional-rating/01-page-on-open.png?fit=max&auto=format&n=0FfgmRW-cGn8lwj0&q=85&s=6e081f458a4578d73d18dc9e8679b88a)

The page is laid out as a single, scrolling experience:

1. **Star rating at the top.** Customers can tap 1–5 stars to rate their service.
2. **Tip selector.** Right under the stars, from the start, your three suggested percentages appear as buttons — each showing the dollar amount it works out to — alongside a full-width **Other** button for a custom dollar amount. Nothing is pre-selected, so customers who don't want to tip simply leave the section untouched. When they pick one, the **Balance Due** card below shows it as a **Tip** line and its total goes up to match **You'll pay**. The percentages come from your [tipping settings](/help/billing/tips), and the whole section is hidden if you've turned tipping off.
3. **Balance Due card.** Directly below the tip selector, customers see the same **Balance Due** card they'd see on the payment page — their name and billing address, invoice number and dates, line items, totals, and the balance due. They can preview exactly what they're about to pay before continuing.
4. **One card per visit.** Below the Balance Due card, each visit the invoice covers gets its own bordered card — the service name, the property address and the date, the plain-language summary of the work, **What we recorded**, and the photos in their **Before** and **After** groups. A visit with nothing to report draws no card. These always render last, beneath the balance and payment area.
5. **Floating "Continue to payment" button.** The CTA sticks to the bottom of the screen on mobile and desktop so it's always within reach.

![Tip section under the stars](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-other-tip/02-rated.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=b47a1540b3bb5d1fcd323d199e1d8029)

If a customer wants to enter a custom tip amount, they tap **Other** to reveal a dollar-amount input. (If you've set tipping to **Custom amount only**, that dollar box is shown from the start and there are no percentage buttons.)

![Other tip selected revealing custom amount input](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-other-tip/03-other-selected.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=8327d2c048e91094011a7ba1cd77226a)

![Custom tip amount entered](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-other-tip/04-other-amount-entered.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=e59e0d2cedd0dd6c3d6d3f2b6fa877ea)

![Each visit's summary on the review page](https://mintcdn.com/lawnstarter/CQATGbww7SGZc_up/images/proflow/invoice-visit-summaries/04-review-430.png?fit=max&auto=format&n=CQATGbww7SGZc_up&q=85&s=dea89ade2202d72f71751d80db2760d7)

Once the customer taps **Continue to payment**, their rating (if any) is saved, the tip (if any) is added as a line item to the invoice, and they're taken to the payment page. If they chose no tip, they go straight to the card form; the tip question comes back the next time they open the invoice.

![Invoice on the payment page after a custom tip was added](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-other-tip/05-invoice-with-other-tip.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=8bc91483ab3d497b0bd8dd5c04508eb9)

![Continuing with nothing picked lands on the invoice](https://mintcdn.com/lawnstarter/0FfgmRW-cGn8lwj0/images/proflow/optional-rating/06-continued-with-nothing.png?fit=max&auto=format&n=0FfgmRW-cGn8lwj0&q=85&s=3bdfe5d71cb7863a4ab7bace1506b0ad)

**The stars are only asked for once.** If any visit this invoice covers has already been rated — on its [service report](/help/customers/service-reports), or on this invoice before service reports existed — the rating step is dropped and the page shows the tip question alone. With nothing left to ask, they go straight to the invoice.

![The review page with the rating already left](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-rated-report/01-tip-alone.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=46e116b7fb66731bed58364d353fe74b)

![Choosing a tip without rating again](https://mintcdn.com/lawnstarter/QqgUcEykBHx7u2tQ/images/proflow/review-invoice-rated-report/02-tip-selected.png?fit=max&auto=format&n=QqgUcEykBHx7u2tQ&q=85&s=50dd778200155cd2dcf24320d57bf0d7)

If an invoice is not eligible for review (for example, if the customer has already been through the review page for it, or already paid), they go directly to the invoice payment page.

![Non-reviewable invoice goes directly to payment](https://mintcdn.com/lawnstarter/Hty4YEpVjRO2ao2Q/images/proflow/review-invoice/06-non-reviewable-invoice.png?fit=max&auto=format&n=Hty4YEpVjRO2ao2Q&q=85&s=88fea56b58cf8578da1ea707a0d9ff90)

### Invoice detail and payment

When a customer opens an individual invoice, the page is laid out top-to-bottom as:

* Your business information (name, address, phone, email, and website — whatever you've configured in Business Profile settings). Your logo sits once in the page header above it, and always shows your current logo
* The invoice itself: the invoice number, the **Issued** date (plus the **Due** date, if you've opted into [showing overdue status](/help/billing/payment-terms#showing-overdue-status-to-customers)), and **Current services** — one line per charge, each with its date. When the invoice covers two or more visits, the charges are grouped under each visit. A visit with a single charge and no discount or tax shows its price just once, on the charge — there's no **Subtotal** or **Visit total** repeating the same amount
* On some older invoices, charges carried over from an earlier invoice, in their own **Carried over from earlier invoices** section
* **Service notes** — one card per visit that has something to show: the service name, the property address and the date, the description of what was done, **What we recorded** from your checklists, and the photos. These come *before* the price, so the customer reads what was done before what it cost. A visit with no notes, checklist answers or photos gets no card, and when no visit has anything to show, the **Service notes** heading is left off too
* The totals — subtotal, any discount, tax, total, payments applied, any **Credit applied** (or, on an older invoice whose carried-over charge a later invoice's credit paid, *Credit applied on #00042*), and **You owe**. If the customer has other unpaid invoices, each is listed beneath — for example *Also unpaid: #00006 · \$50.00*
* The payment area (only when you take cards or a payment app), then a **Print or save a copy** link

![The customer's invoice page with the pinned pay bar](https://mintcdn.com/lawnstarter/43w4EC3EpNggOapV/images/proflow/portal-invoice/01-cards-pay-bar-430.png?fit=max&auto=format&n=43w4EC3EpNggOapV&q=85&s=f33f6fb4bc01315905d0d9d4ecc2ad2b)

![An invoice covering two visits, each with one charge — every price shows once](https://mintcdn.com/lawnstarter/Lc0tA2E0YUqFWt7T/images/proflow/invoice-one-line-visits/01-invoice-430.png?fit=max&auto=format&n=Lc0tA2E0YUqFWt7T&q=85&s=f355c266fbee204740365edb7dd55ccc)

An invoice covering a month of visits shows one card per visit, in the order they happened, so a customer can tell them apart. Photos render as a 3-column grid of thumbnails under their **Before** or **After** heading; customers can tap any thumbnail to open the full-size image in a new tab.

![Each visit's summary on the invoice](https://mintcdn.com/lawnstarter/wQov38Sgh9ovp0gp/images/proflow/invoice-visit-summaries/01-invoice-430.png?fit=max&auto=format&n=wQov38Sgh9ovp0gp&q=85&s=1d3e4eacbfb9826e15a3c1a2a91cf1a6)

![The same invoice on a computer](https://mintcdn.com/lawnstarter/wQov38Sgh9ovp0gp/images/proflow/invoice-visit-summaries/02-invoice-desktop.png?fit=max&auto=format&n=wQov38Sgh9ovp0gp&q=85&s=85e7949682f52c7c58ceb95cdfc5c514)

When a line has a quantity greater than 1, it shows the quantity and the price of each (for example *QTY 2 · \$12.00 each*). A subscription charge is named after the plan with the day it was billed — for example *Weekly Pool Service · Billed Nov 18* — and lists the visits it pays for underneath, without prices. On some older invoices a covered visit appears as its own line with an **Included** tag instead of a price, and may read, for example, *Covered by invoice #00011* when an earlier invoice paid for it.

When you take cards or a payment app, the payment area is headed **Pay invoice**, and stays that way even when the due date has passed. By default the due date isn't shown on the customer's page at all, and nothing calls out that they're late. If you'd rather they see it, turn on **Show overdue status to customers** in [Payment terms and due dates](/help/billing/payment-terms): the **Due** date then appears, and past-due invoices read **Pay past due invoice**.

![Customer invoice with the neutral heading and no due date](https://mintcdn.com/lawnstarter/F32m1C_eWqN5iyHY/images/proflow/settings/show-overdue/01-portal-neutral-heading.png?fit=max&auto=format&n=F32m1C_eWqN5iyHY&q=85&s=d73dda6727c39120e6bef82559c3b03e)

![The same invoice once past-due wording is turned on](https://mintcdn.com/lawnstarter/F32m1C_eWqN5iyHY/images/proflow/settings/show-overdue/04-portal-past-due-heading.png?fit=max&auto=format&n=F32m1C_eWqN5iyHY&q=85&s=0cd61b13d85a85e3c411a3875ed36a3c)

### How customers pay

What the payment area shows depends on how you take payments.

**You take cards (Stripe connected).** If tipping is on, a customer opening the invoice page first sees **Add a tip** — your three percentages, each with the dollar amount it works out to, an **Other** button for their own amount, and **No tip** — with a **You'll pay** total that updates as they choose. A picked tip also shows on the invoice below as its own **Tip** line, with **You owe** raised to match **You'll pay** — nothing is charged until they pay. They tap **Continue to payment** to move on. (The tip question is skipped when a tip is already on the invoice, when [tipping is off](/help/billing/tips), when you don't take cards, or right after the customer chose no tip on the review page.)

![The tip step on the customer's invoice](https://mintcdn.com/lawnstarter/wQov38Sgh9ovp0gp/images/proflow/invoice-tip/01-no-tip-selected.png?fit=max&auto=format&n=wQov38Sgh9ovp0gp&q=85&s=a4c96990477677d17204006b3e70cba1)

Then the card form appears, and a **Pay this invoice** bar with the amount — for example *Pay this invoice · \$212.25* — stays pinned to the bottom of the screen, with **Secured by Stripe** beneath it, so it's always within reach.

![The card form with the pinned Pay this invoice bar](https://mintcdn.com/lawnstarter/L8gnOae5emq6YdEd/images/proflow/invoice-tip/05-pay-step-card-form.png?fit=max&auto=format&n=L8gnOae5emq6YdEd&q=85&s=96d850b33b628a2d2b877608830f687f)

**You take cards and one or more apps.** After the tip step, the customer sees **How would you like to pay?** with a **Card** row and a row for each app you take — **Venmo**, **Cash App**, **PayPal**, in that order, each with its logo. The one they used last time (or the one you set under **Pays by** on their customer page) opens first and is tagged **Usual**; otherwise **Card** opens.

![How would you like to pay, with Cash App marked Usual](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/14-four-way-cashapp-usual-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=296beb700e71f3d3451b771134f7ee1f)

**You take apps only.** With one app, its block shows on its own, with the amount due, a QR code, the note to include (tap it to copy) and a **Pay on Venmo**, **Pay on Cash App** or **Pay on PayPal** button. With two or more apps, the customer chooses under **How would you like to pay?** as above, with the usual app — or the first one — open. **Pay on Cash App** and **Pay on PayPal** open in a new browser tab, so the invoice stays open behind them. There's no pinned pay bar and no tip step. See [Venmo, Cash App and PayPal](/help/billing/payment-apps).

![An invoice that takes Venmo only](https://mintcdn.com/lawnstarter/F32m1C_eWqN5iyHY/images/proflow/venmo/invoice-venmo-only-mobile.png?fit=max&auto=format&n=F32m1C_eWqN5iyHY&q=85&s=5e0cc7e4caa24e0bd917e03cbd584d75)

![An invoice that takes two apps and no card](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/17-apps-only-two-apps-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=91e3057a867126d88a2e1c8b8eb7ff26)

**You don't take payments online.** Above the bill, the customer sees *\[Your business] will let you know how to pay.* with two full-width buttons stacked one above the other — **Call** and **Text**, each with your first name (for example **Call Callie** and **Text Callie**; if no name is on file, the first word of your business name is used instead) — and an **Or email** line beneath. They're built from the business phone and email in your [Business Profile](/help/getting-started/settings). If you haven't saved a business phone yet, Jobsflow uses the phone number you gave when you signed up, so your customers always have a number to call. An email you haven't filled in is left out. With neither filled in, they see *Contact your service provider to find out how to pay.* instead.

![An invoice with no online payment, showing Call and Text](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/04-neither-how-to-pay-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=695df0cfca7936061f1c451754718f60)

If you've told Jobsflow you only get paid by hand — **This is how I get paid** on the **Cash, Check, Zelle, or Bank Transfer** card in the **Getting paid** guide (see [Only taking payments by hand?](/help/getting-started/homebase#only-taking-payments-by-hand)) — the line above the buttons reads *Pay \[your business] by cash, check, Zelle or bank transfer.* instead. The **Call** and **Text** buttons and the **Or email** line stay underneath, so the customer can still reach you. Once you switch on Stripe or a payment app, the invoice shows those ways to pay instead.

![An invoice that says Pay by cash, check, Zelle or bank transfer above Call and Text](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/04c-cash-or-check-how-to-pay-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=779ff1a0b627c7b40c519842e77bbccf)

That block above the bill is the invoice's only how-to-pay. Below the bill there's no **Pay invoice** section at all — the page ends with the totals and **Print or save a copy**, with nothing to pay on.

![The foot of an invoice from a business that doesn't take payments online — no pay section](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/04b-neither-no-pay-section-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=9e81d4ce808db3e85ca4e96ac2e29478)

> [!NOTE]
>
> If your Stripe connection has a problem and the card form can't load, the customer sees *Paying by card isn't available right now.* and Jobsflow shows whatever else you offer — your payment app blocks, or the Call and Text buttons. The pinned **Pay this invoice** bar is hidden too, so it never points them at a card form that isn't there. Check your connection under **Payments** — see [Setting up payment processing](/help/billing/stripe-setup).

> [!NOTE]
>
> A customer whose email address or phone number Stripe won't accept — a typo in the address, or a phone number that's too long — can still pay by card. Jobsflow leaves that detail off the customer's record in Stripe and keeps the card form on their invoice. What you typed in Jobsflow isn't changed, so it's still worth fixing the detail on the customer's page.

![An invoice whose card form couldn't load, with no pinned pay bar](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/04-card-form-down-no-pay-bar-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=d053dddbe940b4239b03a172c007277a)

Sometimes the card form fails to appear on the customer's own phone or browser even though your Stripe connection is fine — a weak connection or a browser hiccup, most often on iPhones. Instead of leaving the customer looking at an empty box, Jobsflow shows the same *Paying by card isn't available right now.* sentence and whatever else you offer, plus a **Try again** link right under the sentence. Tapping **Try again** loads a fresh card form, and the **Pay this invoice** bar comes back with it.

![The card form couldn't load in the customer's browser — Try again above the payment app block](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/11-card-form-failed-fallback-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=29ae14697a81ee464e14fc0ce1b2f751)

![After Try again, the card form is back](https://mintcdn.com/lawnstarter/43w4EC3EpNggOapV/images/proflow/portal-invoice/12-card-form-retried-430.png?fit=max&auto=format&n=43w4EC3EpNggOapV&q=85&s=e6ce62eb84a0de7fd80ca1af429e1caf)

#### The card form

The card form is powered by Stripe and is fully PCI-compliant. Card details are never sent to Jobsflow — they go directly to Stripe, and the line under the pay button says so: *Card details go straight to Stripe. \[Your business] never sees your card number.*

The card fields load from Stripe a moment after the rest of the page, so the pay button only works once the card fields are ready. On a slow connection that can take a second or two.

Once tapped, the button shows a spinner while Stripe checks the card. If the card is refused, the spinner stops, the **Pay** button comes back, and a short red message appears just under the card fields. It says in plain words what went wrong, that the customer wasn't charged, and what to do next. For example:

* *We couldn't reach your bank to approve this card. This is usually a short problem on the bank's side. You weren't charged. Try again in a few minutes, or use a different card.*
* *Your bank declined this card. You weren't charged. Use a different card, or call the number on the back of your card to ask why.*
* *This card has expired. You weren't charged. Use a different card.*
* *The ZIP code doesn't match this card's billing ZIP code. You weren't charged. Check it and try again.*
* *We lost the connection while sending your card. You weren't charged. Check your internet connection and try again.*

If a card field is empty or mistyped, Stripe marks that field itself. Either way the customer can fix it and try again.

After a refused card, the card fields come back empty and ready for another try — the customer can type a different card straight away and tap **Pay** again, with no need to reload the page or reopen the link. The red message stays under the card fields so they can still see why the first card didn't go through.

![The card form ready for a different card after a refused payment](https://mintcdn.com/lawnstarter/cCiAxNH8nR9u1HTU/images/proflow/portal-invoice/16-card-form-back-after-a-refused-charge-430.png?fit=max&auto=format&n=cCiAxNH8nR9u1HTU&q=85&s=d86c830fc9394539487235cbf175dd36)

![A refused card explained in plain words](https://mintcdn.com/lawnstarter/cCiAxNH8nR9u1HTU/images/proflow/portal-invoice/14-card-refused-processing-error-430.png?fit=max&auto=format&n=cCiAxNH8nR9u1HTU&q=85&s=81d0037547d9280feca4192a8008b48d)

Some cards ask the customer to confirm with their bank first, which can briefly take them away from the invoice to the bank's own screen. When they come back:

* **If the bank confirmed it,** the invoice is charged once, with any tip they picked.
* **If the bank check failed,** nothing is charged. The card form is ready again, with a red message under it: *Your bank couldn't confirm it's you. You weren't charged. Try again and finish your bank's check, or use a different card.*

![Back from a failed bank check, with the reason under the card form](https://mintcdn.com/lawnstarter/43w4EC3EpNggOapV/images/proflow/portal-invoice/16-back-from-failed-bank-check-430.png?fit=max&auto=format&n=43w4EC3EpNggOapV&q=85&s=563aba2659b8ac339a22366053344419)

> [!NOTE]
>
> **Going back and forward works too.** If a customer taps their phone's Back button and then returns to the invoice, the card fields reload themselves so the form is live again. They don't need to reload the page or reopen the link.

Customers may also be asked to consent to receive text messages about their account and services. This box is optional and isn't required to pay.

### After the invoice is paid

A paid invoice leads with a green receipt — for example \*Paid $96.00 on Sep 18*, with *$80.00 invoice + $16.00 tip* beneath it when they tipped. The invoice shows **You owe** $0.00, and the one button is **Print or save a copy**. There's nothing left to pay and no tip question. A customer who comes back to the link later lands here.

![A paid invoice with the receipt at the top](https://mintcdn.com/lawnstarter/OKCqevtpxZiwklHC/images/proflow/portal-invoice/06-paid-with-tip-430.png?fit=max&auto=format&n=OKCqevtpxZiwklHC&q=85&s=73bbcc9c9e4c67708f9b6c6f1e59cc15)

#### Customers can print their invoice

**Print or save a copy** opens the customer's own print dialog, so they can print a copy for their records or save it as a PDF — without asking you for one. On an unpaid invoice it's a link under the payment area; on a paid one it's the main button.

![The printed invoice with each visit's summary](https://mintcdn.com/lawnstarter/L8gnOae5emq6YdEd/images/proflow/invoice-visit-summaries/03-invoice-print.png?fit=max&auto=format&n=L8gnOae5emq6YdEd&q=85&s=c35dced6b2bb16e84a7b363ba3b37bcf)

What prints is a clean invoice rather than a copy of the screen: your business letterhead, a **Bill to** block, the line items and totals, each visit's summary with its photos, and a **How to pay** section when a balance is still owed — a **Pay online** QR code if you take cards and a row for each payment app you take. The payment form, tip selector, payment app blocks, and portal header are left off. See [Printing invoices](/help/billing/printing-invoices).

## Quote links

In addition to payment links, you can also share **quote links** with customers. A quote link lets customers view the full quote details and approve or decline it on their own — no login required.

Tap **Send Quote** (or **Send again** on a quote you've already sent) to share the link — text it, email it with the **Send as** switch, or **Copy** it to share however you like. See [Sending a quote](/help/customers/managing-quotes#sending-a-quote). Customers can:

* Review the quote details and full pricing breakdown — base service, any additional line items, subtotal, tax, and total
* Tap **Approve** to accept the quote (the confirmation shows the full total including line items and tax)
* Tap **Decline** and select a reason (Too expensive, Found another provider, etc.)

![A quote as the customer sees it, with its line items priced out](https://mintcdn.com/lawnstarter/43w4EC3EpNggOapV/images/proflow/proposal-accept/10-proposal-with-items.png?fit=max&auto=format&n=43w4EC3EpNggOapV&q=85&s=fafa00f7466914c427c11af0268c4b9d)

Once they approve, the page confirms it on the spot — no login, no reply to wait on.

![The same quote after the customer approved it](https://mintcdn.com/lawnstarter/43w4EC3EpNggOapV/images/proflow/proposal-accept/11-accepted-with-items.png?fit=max&auto=format&n=43w4EC3EpNggOapV&q=85&s=01d3fc7c20ff568af99675cd10317dc0)

The line items travel with the yes: everything priced on the quote becomes a standing charge on the job it creates, so the work is billed for what was agreed without you re-entering any of it.

If the quote has a valid-until date that has passed, customers see an expiration notice and are prompted to contact you for an updated quote.

See [Managing quotes](/help/customers/managing-quotes) for full details including screenshots of the customer quote experience.

## Best practices

* **Send after completing work** — The [send report step](/help/routes/sending-service-reports) opens as soon as you complete a visit; turn the invoice switch on and the customer gets what you did and what they owe in one message
* **Follow up on overdue invoices** — Use **Send a reminder** on the invoice when following up on outstanding balances
* **Let customers bookmark it** — The link never expires, so customers can return anytime to check their balance
