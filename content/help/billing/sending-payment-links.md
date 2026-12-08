# Sending invoices and reminders

> Send an invoice by text, email, or print, follow up with a reminder, and see whether it arrived

## Overview

Every invoice you send gives the customer a link to a page where they can see what they owe and pay. You can send it by text or email, or print it. Once it's out, you can follow up with a reminder, resend it, and see whether the message reached the customer.

> [!NOTE]
>
> To let customers pay by card on that page, [connect Stripe](/help/billing/stripe-setup). Without it, the page still shows the invoice and tells the customer how to pay you — by [Venmo, Cash App or PayPal](/help/billing/payment-apps) if you've turned them on, or by contacting you.

## Send an invoice

**1. Open the draft invoice**

From **Money**, tap **Draft Invoices** on the Money card or **All invoices**, then open the draft. You can also open it from the customer's billing history, or from the **Charged** row on a completed visit.

![A draft invoice](https://mintcdn.com/lawnstarter/wQov38Sgh9ovp0gp/images/proflow/invoice-record/20-draft-ticks-430.png?fit=max&auto=format&n=wQov38Sgh9ovp0gp&q=85&s=f452d87831622abb1e43ff79341c3333)

**2. Tap the send button**

Tap **Send all N charges — \$185.00** at the bottom (or **⋯ More → Send invoice**). If you've unchecked any charges, only the checked ones go — see [Send only some charges](/help/billing/invoices#send-only-some-charges).

**3. Choose how to send it**

The **Send invoice** screen opens. Under **Send as**, pick:

* **Text** — to the customer's phone number
* **Email** — to the customer's email (only shown when [Jobsflow sends your emails](/help/getting-started/settings#proflow-sends-emails-on-my-behalf) and the customer has a working email address on file)
* **Print / PDF** — numbers the invoice and makes a PDF you can save, share or print (see [Invoice PDFs and printing](/help/billing/printing-invoices))

  ![The Send invoice screen](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/send-invoice-screen-text-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=eaceaa324875d77efec7e821e94779cd)

The screen opens on **Text**, unless the customer's [Invoices & reports](/help/customers/customer-history#how-invoices-and-reports-reach-the-customer) setting is **By email** and they have a working email address. Then it opens on **Email**, with a line under **Send as** saying why — *Opened on Email because Sunbelt is set to email.* You can still switch to another way for this send; doing so doesn't change the customer's setting.

If the customer is set to email but has no email on file, or the one on file isn't a real address, the screen stays on **Text** and says so — *Sunbelt is set to get invoices by email, but has no email on file. Sending by text instead.* Tap **Add email** (or **Fix email**) on that line to type the address. Once you save a working address, the screen moves to **Email**.

**4. Check the details**

* **The recipient** — the number or email it goes to. Tap it to type another or add one. See [Send to a different address](#send-to-a-different-address) below.
* **Preview as customer** — see exactly what the customer will see.
* **Message** — when Jobsflow sends texts for you and **Text** is selected, the invoice text appears here, ready to edit. Jobsflow writes it from your [Invoice message template](/help/customers/message-templates); whatever you change goes out to this customer only, unless you turn on **Save as the default Invoice text** underneath.

If the visits on the invoice have service notes for the customer, Jobsflow adds them to the message as their own paragraph, before the link. With two or more visits, each note starts with the visit's date, for example *Nov 3: …*. If the notes are very long, Jobsflow shortens them and ends them with "..." so the whole text stays within the [length limit for texts](/help/customers/texting-customers#texts-that-are-too-long). The notes are never saved into your template.

![The Message box on the Send invoice screen](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/send-invoice-screen-message-block-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=b7e0dadf53a4cebbcb4c38b65407cb68)

* **No phone or email on your invoices — add yours** — shows when your business has no contact details. Tap it to add a business phone or email so customers know how to reach you.

* **No billing address on file — using the service address** — tap **Use a different address** at the end of the line to enter a billing address. (If your role can't edit customers, the line is shown without the link.)

  ![The billing address sheet, opened from Use a different address](https://mintcdn.com/lawnstarter/oVF9Q2ywyvCNAsOy/images/proflow/invoicing/send-invoice-screen-address-sheet-from-verb-430.png?fit=max&auto=format&n=oVF9Q2ywyvCNAsOy&q=85&s=e4fb22d2cf00e5cca3bd8f0680045aa8)

* **What sending locks** — opens to explain what happens: sending assigns the invoice number (it names the number, for example *assigns Invoice #00042* — you can [choose where numbering continues from](/help/billing/payment-terms#next-invoice-number)) and freezes your business and customer details onto it, and shows the payment terms and due date it will use. You can still change the charges until it's paid in full. Spotted something to fix first? Tap **Edit invoice** at the bottom of the box — the Send invoice screen closes and you're back on the draft, with nothing sent.

  ![What sending locks, opened, with Edit invoice](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/send-invoice-screen-locks-expanded-edit-invoice-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=e88d77d359ed6d335f889b58e82868b9)

**5. Send**

Tap **Send by text** (or **Send by email**, or **Generate PDF**). The invoice is numbered, gets its issued and due dates, and moves to **Unpaid**.

### When your phone does the texting

Depending on your account, Jobsflow either sends the text for you from its own number, or hands it to your phone. When it's your phone, tapping **Send by text** opens a ready-made message with the customer's link:

* **Send SMS** — opens your messaging app with the message filled in (shown when a phone number is on file)
* **Copy Message** — copies the message, when there's no phone number on file
* **Copy** — copies the message so you can paste it anywhere

The invoice is only marked sent once you tap one of these. If you close the window instead, nothing goes out and the invoice stays a draft — *"Nothing has gone out yet — the invoice is sent when you text David."*

![The text composer](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/send-invoice-composer-flag-off-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=40a6d41f40644fc9bebe42e44d7adcc7)

Because this message goes from your own phone, it's just the message itself — customers can reply to you directly.

> [!NOTE]
>
> **When Jobsflow sends the text for you**, it starts the message with your business name and ends it with *Replies aren't monitored. Call or text \[your business phone]. Reply STOP to opt out.* An emailed invoice ends with your business name, plus your phone and email when you've added them. See [Texting your customers](/help/customers/texting-customers#when-proflow-sends-the-text).

### Sending by email

An emailed invoice comes from Jobsflow but carries your business name, and replies go to your business email. It shows the invoice's charges and totals and a **View and pay invoice** button.

![Email selected on the Send invoice screen](https://mintcdn.com/lawnstarter/CQATGbww7SGZc_up/images/proflow/invoicing/send-invoice-screen-email-430.png?fit=max&auto=format&n=CQATGbww7SGZc_up&q=85&s=7e573c8fd4bb798858d4138530c850cf)

## Sending the invoice for a completed visit

There are two ways to bill a visit you just finished:

* **With the service report** — the [send report step](/help/routes/sending-service-reports) has a switch to include the invoice, so the customer gets one message with what you did and what they owe. When the draft holds charges from several visits, you can check which charges go with the report.
* **On its own** — tap the **Charged** row under **What happened** on the completed visit. It opens the invoice, where you send it as above.

![The Charged row on a completed visit](https://mintcdn.com/lawnstarter/2bdHOrgFY3yVHSrr/images/proflow/send-invoice/01-completed-visit-charged-row.png?fit=max&auto=format&n=2bdHOrgFY3yVHSrr&q=85&s=3bbd5d9895e2fb7c9fc0a3b564e2816a)

> [!NOTE]
>
> A visit that billed nothing — a subscription visit, or a \$0 job — has no **Charged** row. The service report is what the customer gets. See [One-time vs subscription billing](/help/billing/one-time-vs-subscription).

## Send to a different address

Sometimes an invoice needs to go somewhere other than the contact on file — a property manager, a spouse, or an office's accounts inbox. Tap the recipient row on the Send invoice screen to open the recipient sheet. It shows what's **On record**, and a box to type where this send should go.

* **For this send only.** Whatever you type is used for this send. The customer's record doesn't change, and the recipient row reads *Not the email on file — tap to change* (or *Not the number on file*) so you can see at a glance.
* **Save to customer.** Check this box (it starts unchecked) if you also want the new address or number saved on the customer's record.
* **More than one email.** To email several people at once, type the addresses separated by commas — for example `office@sunbelt.com, ap@sunbelt.com`. Everyone gets the same email. **Save to customer** hides when you type more than one address, because a customer keeps one email on file.

![The recipient sheet — for this send only, with Save to customer](https://mintcdn.com/lawnstarter/oVF9Q2ywyvCNAsOy/images/proflow/invoicing/send-invoice-recipient-sheet-this-send-only-430.png?fit=max&auto=format&n=oVF9Q2ywyvCNAsOy&q=85&s=a0c821feb50a2dec7b1f25d8b9b375ac)

![Two email addresses typed for one send](https://mintcdn.com/lawnstarter/oVF9Q2ywyvCNAsOy/images/proflow/invoicing/send-invoice-recipient-sheet-two-addresses-430.png?fit=max&auto=format&n=oVF9Q2ywyvCNAsOy&q=85&s=43c0c3465d9240eb020f0a7c493e58cf)

![The Send invoice screen sending to two addresses](https://mintcdn.com/lawnstarter/xRve3p0VTpC3vjWu/images/proflow/invoicing/send-invoice-screen-two-addresses-430.png?fit=max&auto=format&n=xRve3p0VTpC3vjWu&q=85&s=d81e62209bde3e7d0797045fdf4affad)

If an address isn't valid, the sheet says so — *Enter a valid email address. Separate two or more with commas.*

Later reminders and resends of the same invoice go to the address you typed for it. If you correct the customer's own phone number or email on file afterwards, follow-ups go to that corrected contact again. The invoice's [History](/help/billing/invoices#history) names who each send and reminder went to — for example *Sent by email to [office@sunbelt.com](mailto:office@sunbelt.com), [ap@sunbelt.com](mailto:ap@sunbelt.com)*.

![History naming both addresses an invoice was sent to](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/invoice-history-names-both-addresses-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=5d307eba790aca2395d3c325cae9970e)

## Send a reminder

When an invoice is unpaid, overdue, or partly paid, tap **Send a reminder** at the bottom of the invoice (or in **⋯ More**, or **Text David** on its Invoices list card).

The reminder screen works like the Send invoice screen: pick **Text** or **Email**, check the recipient, and edit the message if you like. Jobsflow writes a polite first draft for you — for example *"Hi David, just a reminder that invoice #00041 for \$80.00 was due Sep 25. You can pay here: …"* Tap **Send reminder by text** (or email).

The draft comes from your [Payment reminder template](/help/customers/message-templates). To make the wording you've just written the new starting point for every reminder, turn on **Save as the default Payment reminder text** before sending.

![Sending a reminder](https://mintcdn.com/lawnstarter/dSGyQ569-7-qKJN1/images/proflow/invoicing/send-reminder-screen-430.png?fit=max&auto=format&n=dSGyQ569-7-qKJN1&q=85&s=b33d643d8c419f15f595bc8fe39024cc)

> [!NOTE]
>
> If you've already contacted the customer about this invoice recently, the screen says so — *"You texted David about this on Sep 18, two days ago."* — so you don't nag by accident. Within the hour, the button reads **Send it again**.

## Resend an invoice

Need to send it again — because the customer lost it, or you changed a charge after sending? Tap **⋯ More → Resend**. The invoice number, dates, and details stay the same.

## Delivery status

Once an invoice is sent, its page shows how it went out — *Sent Oct 1 by text*, or *Sent 2 times · last Oct 3 by text*. When Jobsflow sends the text for you, it also shows what the carrier reported:

* **Delivered** — the text reached the customer's phone
* **Delivery failed** — it didn't

![Delivered](https://mintcdn.com/lawnstarter/JPTFdQ95-Ku6ccI9/images/proflow/customer-message-status/delivered-pill.png?fit=max&auto=format&n=JPTFdQ95-Ku6ccI9&q=85&s=1ab2e2df5baa95ea0720b68eba9276c9)

The carrier's answer usually arrives about a minute after the text goes out. If you're still on the invoice page, **Delivered** or **Delivery failed** shows up by itself — you don't need to refresh.

When a message doesn't arrive, the invoice is flagged **Couldn't be delivered**, Money's attention card shows a **couldn't be delivered** row, and the invoice page explains what went wrong — for example *"Text didn't reach David — undelivered Oct 1. They have not seen this invoice."* Tap **Resend this invoice** or **Try another way** to fix the number or send it by email instead.

![An invoice that couldn't be delivered](https://mintcdn.com/lawnstarter/3UFXDccvv6G_SMFQ/images/proflow/invoice-record/05-overdue-undelivered-430.png?fit=max&auto=format&n=3UFXDccvv6G_SMFQ&q=85&s=b3bef756639c7a5b361dcc8004fd49c5)

Emails work a little differently. An email shows as **Sent** — Jobsflow never gets a "delivered" confirmation for email. But if the email **bounces** (the address doesn't exist or the customer's mail server refuses it), Jobsflow hears about it: the invoice is flagged **Couldn't be delivered** just like a failed text, and the invoice page reads, for example, *"Email didn't reach David — bounced Oct 1. They have not seen this invoice."* The same applies when an earlier bounce means the address can't be emailed at all. Tap **Try another way** to fix the address or send it by text instead.

> [!NOTE]
>
> A bounce can take a little while to come back from the customer's email provider, so an emailed invoice may read **Sent** at first and switch to **Couldn't be delivered** later.

## What customers see

The customer opens a page with your business details, the invoice, and the ways they can pay — by card, by Venmo, Cash App or PayPal, or how to reach you if you don't take payments online. See [Customer payment portal](/help/customers/customer-portal).

Before they open it, most phones and email apps show the link as a preview card titled **Invoice from** (your business name). See [How your links look when shared](/help/customers/customer-portal#how-your-links-look-when-shared).

![The customer's invoice page with the pay bar](https://mintcdn.com/lawnstarter/YaN_babO394cKP8K/images/proflow/portal-invoice/01-cards-pay-bar-430.png?fit=max&auto=format&n=YaN_babO394cKP8K&q=85&s=e792d80b1ed23d7d9c4e2775f0aa16b7)

> [!NOTE]
>
> **On paper, the same link travels as a QR code.** When you make a PDF of an invoice that still has money owed and you take payments online, the PDF carries a QR code the customer can scan to land on this same page. See [Printing invoices](/help/billing/printing-invoices).
