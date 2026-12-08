# Texting your customers

> How the Send text button works — Jobsflow sends the text from its own number, led by your business name

## Overview

Many places in Jobsflow offer to text a customer for you — telling them you're on your way, confirming a booked visit, sending a quote, the service report, a link to their customer portal, and more. Jobsflow always writes the message for you, and you can edit it before it goes.

The starting wording of each text comes from your [message templates](/help/customers/message-templates), where you can change it once for every future text of that kind.

How the text actually leaves depends on your account:

* **Jobsflow sends it for you.** The sheet shows a solid **Send text** button. Tap it and Jobsflow sends the message from its own number — your phone isn't involved.
* **Your phone sends it.** The sheet shows **Send SMS** instead, which opens your phone's messaging app with the number and message filled in. You press send there.

Which one you get is your team's choice: a team member whose role lets them change billing settings turns it on or off with the **Jobsflow sends texts on my behalf** switch on the [Customer messages](/help/getting-started/settings#customer-messages) card in Business settings. While both Jobsflow texts and Jobsflow emails are off, Home shows a [banner](/help/getting-started/homebase#let-proflow-handle-your-customer-updates) inviting you to turn them on. The same card has a separate switch for emails — see [Customer messages](/help/getting-started/settings#customer-messages).

> [!NOTE]
>
> The Customer messages card only appears to team members whose role lets them change billing settings. If you don't see it, ask your account owner.

## When Jobsflow sends the text

![The On my way sheet with Send text](https://mintcdn.com/lawnstarter/2bdHOrgFY3yVHSrr/images/proflow/service-appointment-detail/17-on-my-way-sheet-proflow-sends.png?fit=max&auto=format&n=2bdHOrgFY3yVHSrr&q=85&s=deaba188d40743c0b943df26677a939c)

The sheet looks the same as before, with three changes:

* The solid button reads **Send text**.
* A short line under the message explains: *Jobsflow sends this from its number, signed with your business name and contact details.*
* **Copy** (or **Copy link**) is still there if you'd rather paste the message somewhere else yourself.

Every text Jobsflow sends starts with your business name and ends with a line telling the customer how to reach you, because replies to Jobsflow's number aren't monitored. The same line tells them how to stop getting texts. A text reads like this:

> Green Acres Lawn: Hi Sarah, here's your invoice. View and pay online: …
>
> Replies aren't monitored. Call or text (512) 555-0142. Reply STOP to opt out.

The number in that last line is your business phone from [Business profile settings](/help/getting-started/settings). If you haven't added one, Jobsflow uses the account owner's phone number instead; with neither on file, the line simply reads *Replies aren't monitored. Reply STOP to opt out.* Your email address is never added to a text.

You don't need to type your business name into the message yourself — Jobsflow adds it when the text goes out, so the message you see and edit in the sheet doesn't show it.

> [!NOTE]
>
> When your phone does the texting (**Send SMS**), the message goes from your own number, so Jobsflow doesn't add your business name or the closing line — customers can reply to you directly.

When the text goes out, a green toast confirms it — for example *Text sent to Sarah.* — and the sheet closes.

### Where you'll see Send text

| Where | What it sends | More detail |
| - | - | - |
| **Text on my way** on a stop card or visit | *Hi Sarah, on my way.* (or your saved wording, or your [On my way template](/help/customers/message-templates)) | [Texting the customer you're on your way](/help/routes/daily-crew-schedules#texting-the-customer-youre-on-your-way) |
| The send report step after completing a visit | The service report link (and the invoice, if you include it) | [Sending the service report](/help/routes/sending-service-reports) |
| Confirming a booked visit — after creating a job or booking an assessment visit | The booked date and time | [Creating jobs](/help/getting-started/creating-jobs), [Assessments](/help/customers/assessments) |
| Sending a quote | The customer's quote link — or email it instead with the **Send as** switch | [Managing quotes](/help/customers/managing-quotes#emailing-the-quote-instead) |
| **Ask for photos** on an assessment | Your question and the photo link | [Assessments](/help/customers/assessments#asking-for-photos) |
| **Share customer portal access** on a customer's page | The link to their customer portal | [Customer portal](/help/customers/customer-portal#share-the-portal-link-from-the-customers-page) |

![The customer portal sheet with Send text](https://mintcdn.com/lawnstarter/iBa_UQXSvYVR5COO/images/proflow/customer-portal/share-sheet-proflow-sends.png?fit=max&auto=format&n=iBa_UQXSvYVR5COO&q=85&s=267dc11faa93f868887c2e21299904a3)

![Confirming a booked assessment visit with Send text](https://mintcdn.com/lawnstarter/ua_XCxcZLpdOimUq/images/proflow/assessments/visit-confirm-step-proflow-sends.png?fit=max&auto=format&n=ua_XCxcZLpdOimUq&q=85&s=cc5f3c763d668d9a9bc9355c13f69cfb)

Invoices, reminders and payment receipts are sent the same way, from their own screens — see [Sending invoices](/help/billing/sending-payment-links) and [Recording payments](/help/billing/tracking-payments).

## If a text doesn't go out

If Jobsflow can't send the text, a red message says why and the sheet stays open so you can try again or use **Copy** instead:

* *Sarah has no phone number on file, so the text can't go out.* — add a phone number to the customer's profile first
* *The text to Sarah couldn't be delivered. Try again in a moment.* — the carrier refused it
* *This text is too long to send. Shorten it — an emoji or a curly quote halves the room — and try again.* — see below
* *Jobsflow isn't set up to send texts for your team right now.*
* *Something went wrong sending the text. Try again in a moment.*

### Texts that are too long

A text can only be so long before phones and carriers refuse it. Jobsflow measures your message the way it will actually go out — including your business name and contact line added at the end — and stops a message that's over the limit before it's sent, with the *too long to send* message above. Shorten the message and send again.

How much room you have depends on the characters you use. A plain message has room for roughly 1,500 characters. A single emoji, or a "curly" quote or apostrophe (the kind some phones type automatically), switches the whole text to a different format that holds less than half as much — roughly 650 characters. If a long message is refused, removing emoji and curly quotes is often enough.

The same limit applies to invoices, payment reminders, receipts and service reports sent by text. If one of those is too long, Jobsflow tells you so, for example *Invoice #1042 is saved, but the text was too long to send. Shorten the message and resend it from the invoice.* For receipts, shorten the **Receipt** message in [Message templates](/help/customers/message-templates).

> [!NOTE]
>
> Jobsflow texts the phone number saved on the customer's profile. If the number is wrong, fix it on the customer's page and send again.

## Related pages

* [Message templates](/help/customers/message-templates) — change the default wording of each text

* [Sending the service report](/help/routes/sending-service-reports)

* [Sending invoices](/help/billing/sending-payment-links)

* [Text message notifications](/help/getting-started/text-message-notifications) — texts Jobsflow sends to **you**, not your customers
