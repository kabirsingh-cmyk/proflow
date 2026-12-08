# Tips and gratuity

> Choose how customers are asked for a tip — suggested percentages, a custom amount, or not at all

## Overview

When a customer pays by card online, Jobsflow can offer them the chance to add a tip on top of the invoice. You decide how that ask looks: three suggested percentages of your choosing, a plain "type any amount" box, or nothing at all.

Tipping is a business-wide setting — one choice that applies to every customer and every invoice.

> [!NOTE]
>
> Tipping is part of paying by card online — customers only meet it on the invoice link you [send them](/help/billing/sending-payment-links), and only when you've [connected Stripe](/help/billing/stripe-setup). A customer who can only pay you with Venmo, Cash App or PayPal, or who pays you in person, is never asked. If someone hands you more than they owe and the extra is a tip, choose **Record as tip** when you [record the payment](/help/billing/tracking-payments#when-they-pay-more-than-they-owe).

## Where to find the setting

Click **Business** in the sidebar, then **Payments**. Tipping lives in the **Invoice Settings** card at the bottom of the page, under the **Tips** dropdown.

![The Tips dropdown and tip percentages in Invoice Settings](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/tip-presets/01-invoice-settings.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=fcd7b3f210803abda609c5b27b4d045d)

> [!NOTE]
>
> **Payments** only appears on the **Business** page for the **Admin** role and the business Owner. See [Roles and permissions](/help/team/roles-and-permissions).

## The three tipping options

| Option | What the customer sees |
| - | - |
| **Suggested percentages** (default) | Three percentage buttons you choose, each showing the dollar amount it works out to, plus an **Other** button for typing a different amount |
| **Custom amount only** | A single dollar box — no suggestions, the customer types whatever they like |
| **Don't ask for tips** | Nothing. The tip section is hidden everywhere in the customer portal |

Pick an option and click **Save**. An *Invoice settings updated.* toast confirms the change.

> [!NOTE]
>
> Nothing is ever pre-filled as a tip — a customer who doesn't want to tip just leaves the section alone (or taps **No tip**) and carries on to payment.

## Choosing your suggested percentages

With **Suggested percentages** selected, a **Tip percentages** row of three boxes appears underneath.

**1. Type your three percentages**

Enter three whole numbers between **1 and 100** — one per box. They have to be three *different* numbers.

**2. Save**

Click **Save**. The *Invoice settings updated.* toast appears and your percentages are stored, always ordered lowest to highest.

![The saved percentages with the confirmation toast](https://mintcdn.com/lawnstarter/-4ukxGXPcFcgkTUK/images/proflow/tip-presets/02-custom-percentages-saved.png?fit=max&auto=format&n=-4ukxGXPcFcgkTUK&q=85&s=759411519edfbc7493a907e4e5a2f3a3)

**3. Customers see your numbers straight away**

The next customer to open a payment link sees exactly the percentages you set, with the dollar amount each one works out to printed underneath.

![Customer review screen showing the pro's custom percentages](https://mintcdn.com/lawnstarter/7pEUnfOWZC3SLZvm/images/proflow/tip-presets/03-customer-sees-custom-percentages.png?fit=max&auto=format&n=7pEUnfOWZC3SLZvm&q=85&s=39d36599e0bcb4a77d6792ca933705f1)

> [!NOTE]
>
> Until you save a set of your own, customers see **15%**, **20%**, and **25%**. Saving once puts your exact three on every customer-facing screen.

> [!WARNING]
>
> Leave a box blank, use a number outside 1–100, or repeat the same number twice and Jobsflow shows an error under the field instead of saving.

> [!NOTE]
>
> Switching to **Custom amount only** or **Don't ask for tips** doesn't erase your percentages. Switch back to **Suggested percentages** later and your saved numbers are still there.

## Where customers meet the tip question

* **On the "How was your service?" screen** — the first time a customer opens an invoice for a completed job, the tip question sits right under the stars from the start. They don't need to rate to tip. See [Service ratings](/help/billing/service-ratings).

![The tip question under the stars on the rating screen](https://mintcdn.com/lawnstarter/qIP5tJ7hpBG9I_jK/images/proflow/optional-rating/01-page-on-open.png?fit=max&auto=format&n=qIP5tJ7hpBG9I_jK&q=85&s=eb51abd5b85091c3ac2aa493712c2282)

* **On the invoice page** — when the customer opens the invoice later (or skipped the rating screen's question), the invoice opens on an **Add a tip** step: your three percentages, an **Other** button (*You choose*), and **No tip**, with a **You'll pay** total that updates as the customer chooses. **Continue to payment** takes them on to pay.

![The Add a tip step on the customer's invoice](https://mintcdn.com/lawnstarter/W30KiJlw2IdpdmR6/images/proflow/invoice-tip/02-tip-20-selected.png?fit=max&auto=format&n=W30KiJlw2IdpdmR6&q=85&s=182efdee9da9848d2d6898e589f21cf1)

A customer who chooses no tip on the rating screen goes straight to the card form that time; the **Add a tip** step comes back the next time they open the invoice.

In **Custom amount only** mode, each of those screens shows a plain dollar box instead of the buttons.

As soon as the customer picks a tip on either screen, the invoice preview below shows it as its own **Tip** line, and the **Subtotal**, **Total** and **You owe** figures go up by the same amount — so **You owe** always matches **You'll pay**, and the pinned pay bar at the bottom of the invoice shows the same total. Picking a tip on the invoice page doesn't charge anything; the tip is only taken when the customer pays. A printed or saved copy shows the invoice as it stands, without a tip that hasn't been paid yet.

The percentages work out against what's still owed on the invoice. A customer is only ever asked once — if a tip is already on the invoice, the question doesn't appear again.

## After the tip is paid

A tip becomes its own **Tip** line on the invoice and its own **Tip** entry in the customer's billing history once the payment goes through, so it never gets confused with the service charge. When the customer opens the paid invoice again, it leads with a receipt that splits the two — for example *Paid $96.00 on Sep 18*, with *$80.00 invoice + \$16.00 tip* underneath.

![A paid invoice with the tip split out in the receipt](https://mintcdn.com/lawnstarter/Ub0t_kd59Ps1TloZ/images/proflow/portal-invoice/06-paid-with-tip-430.png?fit=max&auto=format&n=Ub0t_kd59Ps1TloZ&q=85&s=a512e949e4f794782252837dd631dc9a)

## Related

* [Service ratings](/help/billing/service-ratings) — the screen where the tip is first asked
* [Payment terms and due dates](/help/billing/payment-terms) — due dates and past-due wording, in the same card
* [Customer payment portal](/help/customers/customer-portal) — the full customer-side walkthrough
* [Recording payments](/help/billing/tracking-payments) — logging tips paid in cash or by check
