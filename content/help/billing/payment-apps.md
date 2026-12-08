# Venmo, Cash App and PayPal

> Let customers pay you on Venmo, Cash App or PayPal with a QR code and Pay button on their invoice

## Overview

Venmo, Cash App and PayPal give your customers more ways to pay their invoice — without you needing to set up card processing. Turn on any of them (one, two, or all three), enter your handle, and every unpaid invoice shows a pay block for each app you take: the amount due, a QR code the customer can scan, and a **Pay on Venmo**, **Pay on Cash App** or **Pay on PayPal** button.

> [card] Venmo
>
> ![The Venmo pay block](https://mintcdn.com/lawnstarter/-bZywAlldlgbmtqe/images/proflow/payment-apps/pay-block-venmo.png?fit=max&auto=format&n=-bZywAlldlgbmtqe&q=85&s=987e24d25f9c6ef54eab9a9cc0f8cfa3)

> [card] Cash App
>
> ![The Cash App pay block](https://mintcdn.com/lawnstarter/-bZywAlldlgbmtqe/images/proflow/payment-apps/pay-block-cash-app.png?fit=max&auto=format&n=-bZywAlldlgbmtqe&q=85&s=b3a9fa6bf24f47f11f89497b53343dbe)

> [card] PayPal
>
> ![The PayPal pay block](https://mintcdn.com/lawnstarter/-bZywAlldlgbmtqe/images/proflow/payment-apps/pay-block-paypal.png?fit=max&auto=format&n=-bZywAlldlgbmtqe&q=85&s=464a2a34d0960e2f0c7f339a75a39470)

> [!NOTE]
>
> Payments through these apps are handled entirely inside the app. Jobsflow doesn't connect to your Venmo, Cash App or PayPal account or track the money automatically — once a payment arrives, you record it in Jobsflow yourself using **Record payment** (see [Recording payments](/help/billing/tracking-payments)). This is different from [Stripe](/help/billing/stripe-setup), where card payments are recorded for you.

## Turn on a payment app

Each app has its own section on the **Payments** page, in this order: **Venmo**, **Cash App**, then **PayPal**. They sit in the **Payment settings** group, below **Credit Card Processing via Stripe** and above **Invoice settings**.

![The Venmo, Cash App and PayPal sections on the Payments page](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/payment-apps/01-three-sections.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=7977d8c097d21f971a43232338c1f2eb)

**1. Open Payment Settings**

Click **Business** in the sidebar, then **Payments** and scroll to the app you want. (The **Getting paid** guide's **Edit Venmo Settings**, **Edit Cash App Settings** and **Edit PayPal Settings** buttons bring you straight to the matching section.)

![The Cash App section before it's turned on](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/cash-app/01-empty.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=49f4e25838bc2f3ea570f6fc89eff791)

**2. Turn on the switch**

Turn on **Enable Venmo payments**, **Enable Cash App payments** or **Enable PayPal payments**.

**3. Enter your handle**

Type the name customers pay you at:

| App | Field | What to enter |
| - | - | - |
| **Venmo** | **Venmo username** | Your Venmo username. A leading `@` is optional — Jobsflow strips it for you. |
| **Cash App** | **Cash App \$cashtag** | Your $cashtag. A leading `$\` is optional. Your cashtag must be turned on in Cash App for the customer's link to work. |
| **PayPal** | **PayPal.Me handle** | Your PayPal.Me handle. You can paste your full PayPal.Me link if you like — Jobsflow keeps just the handle. |

As soon as you enter a handle, a live **Preview — what your customer sees** appears below the form, showing the exact pay block your customers will get.

![Cash App settings showing the live customer preview](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/cash-app/02-preview.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=9276ba4c673013dee08af3e1c54bd1fb)

**4. Save**

Click **Save**. A confirmation such as *"Cash App settings updated."* appears and the app is now active on your invoices.

![Cash App settings saved](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/cash-app/03-saved.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=85d8f34b0df8379eaff80af43ceb92bf)

If you turn the switch on but leave the handle blank, Jobsflow asks you to enter it (for example *"Enter your \$cashtag to enable Cash App payments."*) and nothing is saved.

> [tab] Venmo
>
> ![Venmo settings with the live preview](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/venmo/02-preview.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=06ff86e86a2dfec8c4a1d065bed33163)

> [tab] PayPal
>
> ![PayPal settings with the live preview](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/paypal/02-preview.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=4af98b392e04e06073d25c0b5b7f2976)
>
> PayPal's section also notes: *Fees are between you and PayPal.*

> [!NOTE]
>
> Switching on any of the three apps also checks off the **Choose how customers pay you** setup in [Make it yours](/help/getting-started/homebase#choose-how-customers-pay-you) on Home — you don't need Stripe as well for that setup to complete.

> [!WARNING]
>
> Double-check your handle is spelled exactly right. Jobsflow does not verify it with Venmo, Cash App or PayPal, so a typo would send customers to the wrong account.

## What customers see

For each app you take, an unpaid invoice shows a pay block with:

* **The app's logo**
* **The amount due** — matches the invoice's remaining balance
* **A QR code** — customers scan it with their phone camera to open the payment
* **Your handle** — shown after **Paying** (for example `@yourname` or `$yourcashtag`) so they can confirm who they're paying
* **The note to include** — a line like *Include PBINV#00001 in the note*. Tapping the line copies the invoice number so the customer can paste it into the app; a **Copied** message confirms it
* **A Pay button** in the app's colours — **Pay on Venmo**, **Pay on Cash App** or **Pay on PayPal**
* **An Open in browser link** — Venmo only, a fallback for customers paying from a desktop

![A customer invoice from a business that takes PayPal only](https://mintcdn.com/lawnstarter/Ub0t_kd59Ps1TloZ/images/proflow/portal-invoice/19-paypal-only-block-430.png?fit=max&auto=format&n=Ub0t_kd59Ps1TloZ&q=85&s=196326b210a49694ba849aad1403ef6a)

![Tapping the note line copies the invoice number](https://mintcdn.com/lawnstarter/Ub0t_kd59Ps1TloZ/images/proflow/portal-invoice/22-note-copied-toast-430.png?fit=max&auto=format&n=Ub0t_kd59Ps1TloZ&q=85&s=3b0220e92a581e58296b7fc0355658bd)

> [!NOTE]
>
> The amount comes pre-filled in all three apps. Venmo also fills in the invoice note for the customer; Cash App and PayPal don't carry a note, which is why the note line is there to copy. Cash App's button opens its web page first, where the customer taps **Pay** to finish in the app.
>
> **Pay on Cash App**, **Pay on PayPal** and Venmo's **Open in browser** link open in a new browser tab, so the invoice stays open behind them — handy for copying the invoice number into the app. **Pay on Venmo** opens the Venmo app directly.

### When you offer more than one way to pay

If you take more than one method — cards plus any app, or two or more apps — customers see **How would you like to pay?** with a row for each one, in a fixed order: **Card** first, then **Venmo**, **Cash App** and **PayPal**. Each app row shows its logo. The method they used last time — or the one you set under **Pays by** on their customer page — opens first and is tagged **Usual**. If neither applies, the first row opens: **Card** when you take cards, otherwise the first app.

![How would you like to pay, with Cash App marked Usual](https://mintcdn.com/lawnstarter/Ub0t_kd59Ps1TloZ/images/proflow/portal-invoice/14-four-way-cashapp-usual-430.png?fit=max&auto=format&n=Ub0t_kd59Ps1TloZ&q=85&s=e7263e8887e065fe399714e5f41e703b)

![Two apps and no card: Cash App opened](https://mintcdn.com/lawnstarter/Ub0t_kd59Ps1TloZ/images/proflow/portal-invoice/18-apps-only-cashapp-opened-430.png?fit=max&auto=format&n=Ub0t_kd59Ps1TloZ&q=85&s=d7d9656b79d5974c0f9162a1debf5105)

With a single app and no cards, that app's block shows on its own. Customers are only asked for a tip when they pay by card — see [Tips and gratuity](/help/billing/tips).

## Recording an app payment

Because these apps run outside Jobsflow, marking an invoice paid is a manual step:

**1. Confirm the payment in the app**

Check your Venmo, Cash App or PayPal account for the incoming payment. The note on the payment (for example `PBINV#00001`) tells you which invoice it's for — when the customer included it.

**2. Record it in Jobsflow**

Open the matching invoice and tap **Record payment** (or use **Record payment** on the **Money** page and pick the customer and invoice). Enter the amount, choose **Venmo**, **Cash App** or **PayPal** as the method, and tap **Record payment**. The invoice and the customer's balance update immediately.

See [Recording payments](/help/billing/tracking-payments) for the full walkthrough.

## Printed invoices

When you make a PDF of an unpaid invoice, or your customer prints one, the **How to pay** section includes a **Pay with Venmo**, **Pay with Cash App** or **Pay with PayPal** row for each app you take — each with the app's logo, a QR code, your handle, the amount and the note to use. See [Printing invoices](/help/billing/printing-invoices#how-to-pay).

## Turning an app off

To stop offering an app, return to its section in Payment Settings, turn off its switch, and click **Save**. Its pay block disappears from customer invoices right away; any other apps you take stay on.
