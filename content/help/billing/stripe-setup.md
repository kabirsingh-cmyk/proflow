# Setting up payment processing

> Connect Stripe to accept credit card payments online

## Overview

Proflow uses Stripe to process credit card payments from your customers. Once connected, customers can pay their balance online through secure payment links. You set this up in the **Credit Card Processing via Stripe** card on the Payments page.

## Connect your Stripe account

**1. Access settings**

Click **Business** in the sidebar, then **Payments**. The page is headed **Billing settings**, and the **Credit Card Processing via Stripe** card sits in the **Payment settings** group, just under the **See all the ways you can get paid** row.

![The payment settings page](https://mintcdn.com/lawnstarter/-H5Z6-7qiHJGJa0N/images/proflow/billing-settings/01-two-groups.png?fit=max&auto=format&n=-H5Z6-7qiHJGJa0N&q=85&s=7d9239a32f680c53efd8b238283af753)

> [!TIP]
>
> **See all the ways you can get paid** opens the **Getting paid** guide — cards, Venmo, Cash App, PayPal and cash, each with where it stands and what to do next. Its **Set Up Card Payments** button (or **Complete Card Setup**, once you've started) takes you into the same Stripe setup as the steps below. You can also reach the guide from the **Choose how customers pay you** setup under [Make it yours](/help/getting-started/homebase#choose-how-customers-pay-you) on Home, and onboarding's Step 3 offers a shorter version — see [onboarding](/help/getting-started/onboarding#step-3-let-customers-pay-from-their-phone-step-3-of-3-optional); if you start Stripe from there, you're returned to that onboarding step when you finish. If you only take payments by hand, the guide's **This is how I get paid** button on the cash card checks off Home's **Choose how customers pay you** setup — see [Only taking payments by hand?](/help/getting-started/homebase#only-taking-payments-by-hand).
>
> ![The Getting paid guide with card setup in progress](https://mintcdn.com/lawnstarter/8lWnMZc5gC0tZ3-g/images/proflow/payment-guide/01-stripe-in-progress.png?fit=max&auto=format&n=8lWnMZc5gC0tZ3-g&q=85&s=d5cd1fd6cb8776cbb58f110e1972d49b)

**2. Click Connect with Stripe**

Before you've connected, the card lists what Stripe gives you — accept credit and debit cards, save customer payment methods securely, and get paid directly to your bank account.

![The Credit Card Processing via Stripe card before connecting](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/stripe-connect/01-not-connected.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=0b91c19d74da3f9ebde884dbb8444ad9)

Click the **Connect with Stripe** button. This opens Stripe's secure onboarding flow where you'll provide your business information and bank account details.

**3. Complete the Stripe onboarding**

Follow Stripe's prompts to:

* Verify your business information
* Provide tax details
* Connect your bank account for payouts
* Verify your identity

**4. Return to Proflow**

Once complete, you'll be redirected back to Proflow with Stripe connected.

## Account status

Your Stripe connection status appears in the **Credit Card Processing via Stripe** section:

### Pending setup

Your account is created but needs additional information from Stripe. The card reads **Complete Your Stripe Setup** — *"Your Stripe account setup is incomplete. Please finish the setup to start accepting payments."*

![Complete Your Stripe Setup card](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/stripe-connect/02-pending-state.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=5183cbcb0574cfdefb177bd8201b8c20)

When Stripe has told us exactly what's outstanding, the card lists it under **Stripe still needs:** — for example *Bank account for payouts*, *Identity verification document*, or *Stripe terms-of-service acceptance*. That way you know what to have ready before you start.

Click **Continue Setup** to provide the listed items to Stripe.

### Restricted

Stripe needs additional information or verification, so payments are temporarily disabled.

![Action Required card when Stripe has restricted the account](https://mintcdn.com/lawnstarter/TH53kunA12HuWA7X/images/proflow/stripe-connect/03-restricted-state.png?fit=max&auto=format&n=TH53kunA12HuWA7X&q=85&s=2eb0fce6d903cde3c10f1934a707813f)

The **Action Required** card explains the specific reason Stripe gave, such as:

* *Stripe is missing required verification information — the items below are past due.*
* *Stripe is reviewing the information you submitted. No action is needed unless new items appear below.*
* *Stripe is reviewing this account. No action is needed right now.*

Any outstanding items appear underneath, under **Stripe still needs:**. Click **Update Information** to provide them, or **View Stripe Dashboard** to work directly in Stripe.

> [!NOTE]
>
> Some restricted reasons are simply Stripe reviewing what you already submitted. If the card says no action is needed, there's nothing to do but wait — check back later and click **Refresh Status**.

If Proflow doesn't yet have the detail from Stripe, the card falls back to the general message *"Stripe needs additional information to verify your account."* Click **Refresh Status** to pull the latest detail, or open your Stripe Dashboard to see the full requirement list.

### Under review

Stripe has everything it asked for and is checking it. The card reads **Under review** — *"Stripe is reviewing your account. Nothing to do until they finish."* — with **View Stripe Dashboard** and **Refresh Status**, but no setup button, because there's nothing for you to send. In the **Getting paid** guide the card shows **Under Review**.

![The Under review card](https://mintcdn.com/lawnstarter/-H5Z6-7qiHJGJa0N/images/proflow/billing-settings/stripe-under-review-card.png?fit=max&auto=format&n=-H5Z6-7qiHJGJa0N&q=85&s=42d5c2adb1692412dc3ce432e09e4908)

### Accounts Stripe has rejected

In rare cases Stripe closes an account outright — for suspected fraud, a terms-of-service issue, a prohibited-business match, or verification that couldn't be completed in time. These accounts still show as **Action Required**, but the card names the rejection reason and replaces the setup button with **Contact Stripe Support**.

> [!WARNING]
>
> Once Stripe rejects an account, Proflow can't reopen its setup — Stripe blocks new onboarding for rejected accounts, so retrying the setup button won't help. Only Stripe can review the decision, which is why the card sends you straight to [Stripe Support](https://support.stripe.com/contact).

### Active

Your account is fully connected and can accept payments. The card turns green and reads **Connected to Stripe**.

* **Charges: Enabled** - You can accept payments from customers
* **Payouts: Enabled** - Stripe can send money to your bank account

![Connected to Stripe card showing Active status](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/stripe-connect/04-connected-active.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=2203a26b3f21ccf818b10a9efa6729b0)

### Limited

Charges are enabled but payouts are on hold pending additional verification.

You can still accept payments, but funds won't be sent to your bank until Stripe completes verification — the card says so directly: *"You can accept payments, but payouts to your bank are on hold until verification is complete."*

![Connected to Stripe card showing Limited status with payouts pending](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/stripe-connect/05-connected-limited.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=d2474a787585d517ff927da063272048)

### Disconnected

Your Stripe account is no longer linked to Proflow, so customers can't pay online.

This happens when the link between the two is cut on Stripe's side — most often because someone at your business removed Proflow's access from the **Connected apps** area of the Stripe Dashboard, or because the Stripe account itself was closed.

The **Credit Card Processing via Stripe** section goes back to the **Connect with Stripe** card, with an amber notice at the top explaining what happened:

> Your Stripe account was disconnected, so customers can't pay your invoices online right now. Reconnect below to keep accepting card payments.

Tap **Connect with Stripe** to link an account again — see [Connect your Stripe account](#connect-your-stripe-account). You can connect the same Stripe account you had before, or a different one.

> [!WARNING]
>
> **Saved customer cards don't survive a disconnect.** Card details are held by Stripe inside the account that was unlinked, not by Proflow, so when the link is cut those saved payment methods stop working and Proflow clears them. After you reconnect, customers will need to enter their card again the next time they pay — see [Customer payment portal](/help/customers/customer-portal#the-card-form).

> [!NOTE]
>
> Proflow notices the disconnect on its own. Stripe tells us the moment access is removed, and if that message doesn't get through, the next time a customer opens one of your invoices or payment links — or you tap **Refresh Status** — the Payments page catches up. You may briefly see the old **Connected to Stripe** card in the meantime.

> [!NOTE]
>
> You don't have to keep checking this page. A **Stripe disconnected** [update](/help/getting-started/updates) lands in your bell when the link is cut, so you find out on whatever screen you're already on.

## Start over with a different Stripe account

If you started Stripe setup with the wrong email address, or with an account you don't want to use, you can start over instead of finishing it. The **Reset Stripe Connection** button appears on the **Complete Your Stripe Setup** and **Action Required** cards.

> [!NOTE]
>
> Only the business owner sees **Reset Stripe Connection**. Other team members, including admins, can't reset the connection. Once your account is live, under review, or connected, the button goes away — a working connection can't be reset.

**1. Tap Reset Stripe Connection**

Open **Business** in the sidebar, then **Payments**, and scroll to the **Credit Card Processing via Stripe** card. Tap **Reset Stripe Connection**, below **Refresh Status**.

![The Reset Stripe Connection button on the Action Required card](https://mintcdn.com/lawnstarter/E89ZZ-xD0MdNhrhz/images/proflow/settings/stripe/reset-01-action-required.png?fit=max&auto=format&n=E89ZZ-xD0MdNhrhz&q=85&s=6769d27abbe7eb02a7ac5e3aa9cb992c)

**2. Confirm the reset**

A box asks **Reset your Stripe connection?** and explains what happens. Tap **Reset connection** to go ahead, or **Cancel** to keep the setup you started.

![The confirmation box for resetting the Stripe connection](https://mintcdn.com/lawnstarter/E89ZZ-xD0MdNhrhz/images/proflow/settings/stripe/reset-02-confirm.png?fit=max&auto=format&n=E89ZZ-xD0MdNhrhz&q=85&s=87eaffb232e9d036311bf4bd99d1b76a)

**3. Connect again**

The card goes back to **Connect with Stripe**, and you'll see *"Stripe connection reset. Connect again with the email you want to use."* Follow [Connect your Stripe account](#connect-your-stripe-account) to set up the account you want.

![The Connect with Stripe card after a reset](https://mintcdn.com/lawnstarter/apudDO8TTmALyTsv/images/proflow/settings/stripe/reset-03-connect-again.png?fit=max&auto=format&n=apudDO8TTmALyTsv&q=85&s=bd26f83236919dcdec85cf848c952b0b)

> [!WARNING]
>
> **Saved customer cards are removed when you reset.** They belong to the Stripe account you're leaving, so autopay stops until customers add a card again. Card payments stay off until you connect a new Stripe account.

> [!TIP]
>
> Stripe asks for your email during setup — Proflow doesn't fill in your login email for you — so you can use whatever address you want for your Stripe account.

The account you started isn't deleted at Stripe; Proflow just stops using it. A reset doesn't send a **Stripe disconnected** update, because you chose it.

## Proflow tells you when the status changes

You don't have to watch this page for changes. When your Stripe account moves from one state to another, Proflow drops an [update](/help/getting-started/updates) in the bell for everyone on your team whose [role](/help/team/roles-and-permissions) lets them see payment settings:

* **Stripe payments are live** — setup finished; charges and payouts are both on
* **Stripe needs your attention** — Stripe paused payments and wants more information
* **Payouts paused** — you can still take cards, but money isn't reaching your bank
* **Stripe disconnected** — the link was cut and customers can't pay online

Tapping the update opens this page at the card that explains what to do. You'll only hear about real changes — a healthy connection stays quiet.

## Refresh account status

If you've made changes in Stripe or completed required steps, click **Refresh Status** to pull the latest information from Stripe into Proflow. The button appears on the **Pending setup** and **Restricted** cards, and on the connected card alongside **Open Stripe Dashboard** — so you can re-check the connection from any state.

Refreshing also updates the **Stripe still needs:** list, so it's the quickest way to confirm an item you just submitted has been accepted.

If the connection has been cut on Stripe's side, refreshing is what catches it: the connected card is replaced by the [Disconnected](#disconnected) notice and a fresh **Connect with Stripe** button.

## View Stripe Dashboard

Click **Open Stripe Dashboard** (labelled **View Stripe Dashboard** on the Action Required card) to access your Stripe account where you can:

* View transaction history
* Manage payouts
* Update bank account information
* View detailed reports
* Configure Stripe settings

## What happens after connecting

Once Stripe is connected:

1. **Payment links become active** - Customers can complete payments online through the links you share
2. **Cards are saved securely** - Customers can save payment methods for future use (stored by Stripe, not Proflow)
3. **Funds go to your bank** - Stripe deposits payments directly to your connected bank account (typically within 2 business days)

> [!NOTE]
>
> Stripe charges a processing fee for each transaction — the **Getting paid** guide shows the standard rate (2.9% + 30¢ per transaction) with a link to Stripe's current rates. On a paid card invoice, your copy shows the **Card fee** and what's **Net to you** under the payments; your customer's copy never shows the fee.

## The rest of the payment settings page

Stripe isn't the only thing on this page. Reading top to bottom, the Payments page holds two groups:

1. **Payment settings** — the **See all the ways you can get paid** row (tagged **New**), then **Credit Card Processing via Stripe** (everything on this page), then **Venmo**, **Cash App** and **PayPal**, optional pay buttons for customers who'd rather not use a card
2. **Invoice settings** — everything about what an invoice looks like to your customer: when it's due after you send it (**Upon receipt**, **Net 7**, **Net 15**, **Net 30**, or a custom number of days), whether they see the due date and past-due wording, whether happy customers are asked for a Google review, and how they're asked for a tip

See [Payment terms and due dates](/help/billing/payment-terms), [Tips and gratuity](/help/billing/tips), [Service ratings](/help/billing/service-ratings), and [Venmo, Cash App and PayPal](/help/billing/payment-apps) for the full walkthroughs.

## Troubleshooting

### The "Connect with Stripe" button isn't working

Tapping **Connect with Stripe** takes you to Stripe's secure onboarding in the same window; when you finish, Stripe returns you to Proflow. If Proflow can't reach Stripe at that moment, you're returned to the Payments page with the message *"We couldn't connect to Stripe right now. Please try again."* — this is usually a temporary hiccup, so wait a moment and tap **Connect with Stripe** again. If it keeps happening, [contact support](/help/support/contact-support).

Tapping **Connect with Stripe** a second time while the first tap is still loading is safe: Proflow only ever sets up one Stripe account for your business, so both taps take you to the same account.

### "Stripe couldn't continue your account setup"

If you already have a Stripe account connected and **Continue Setup** or **Update Information** can't get you back into Stripe, you'll see *"Stripe couldn't continue your account setup. Check your payment-processing status below for what Stripe needs."*

This isn't a temporary glitch, so retrying the button won't clear it — Stripe is refusing to reopen setup because of the state your account is in. Proflow refreshes your status automatically when this happens, so scroll to the **Credit Card Processing via Stripe** card and read the reason and the **Stripe still needs:** list. From there:

* **Outstanding items are listed** — supply them in your [Stripe Dashboard](https://dashboard.stripe.com), then click **Refresh Status**.
* **The account was rejected** — use **Contact Stripe Support**; only Stripe can revisit that decision.
* **Nothing on the card explains it** — [contact support](/help/support/contact-support) and mention the message you saw.

### My status shows as "Pending" or "Restricted"

Read the **Credit Card Processing via Stripe** card first — it names the reason and lists whatever Stripe is still waiting on, so you usually don't need to leave Proflow to find out. Common requirements include:

* Additional business verification documents
* Bank account for payouts
* Tax ID confirmation
* Identity verification

Then click **Continue Setup** or **Update Information** to supply them. If you set Stripe up with the wrong email and would rather start fresh, the owner can use [Reset Stripe Connection](#start-over-with-a-different-stripe-account).

### Customers can't complete payments

Check that your account status shows "Active" with both charges and payouts enabled. When card payments aren't live, customers don't see a card form on their invoice — they see your [Venmo, Cash App or PayPal](/help/billing/payment-apps) blocks if you've turned them on, or your phone and email with **Call** and **Text** buttons so they can ask how to pay.

Customers who see *"Paying by card isn't available right now."* are telling you your connection isn't live. Open **Payments**, tap **Refresh Status**, and read the card:

* **It still says Active** — the problem is elsewhere; [contact support](/help/support/contact-support).
* **It flips to the amber disconnected notice** — Proflow's access to your Stripe account was removed. Tap **Connect with Stripe** to relink; see [Disconnected](#disconnected).
* **It says Pending or Restricted** — finish what Stripe is asking for, as above.

In the meantime you can still take payment another way — [record a payment manually](/help/billing/tracking-payments) once the customer pays you by cash, check, or a [payment app](/help/billing/payment-apps).

> [!WARNING]
>
> If you close your Stripe account or remove Proflow's access to it, customers will no longer be able to make online payments. They'll see your contact details (or your payment app blocks) instead of a card form, and your Payments page moves to the [Disconnected](#disconnected) state.
