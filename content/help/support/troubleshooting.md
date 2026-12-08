# Troubleshooting

> Solve common issues

## Scheduling issues

**Appointments not appearing on calendar**

**Possible causes:**

* Appointment doesn't have a date set
* Page needs to be refreshed

**Solutions:**

1. Click on the appointment and verify date is set
2. Refresh the page
3. Check that the service is active (not cancelled)

**Can't create an appointment**

**Possible causes:**

* Customer doesn't have a service set up
* Service is cancelled

**Solutions:**

1. Go to the customer's page and navigate to their property
2. Verify they have an active service
3. If service is cancelled, you can still complete existing appointments but cannot add new ones
4. Create a new service if needed

**A schedule change didn't save**

When you save the **Change Schedule** window on a service, Jobsflow shows a green confirmation naming how many visits changed. If it shows a **red message** instead, the change was *not* applied and your visit chain is untouched.

**Possible causes and what the message says:**

* *"This job is finished. To start it again, open its last visit and tap Schedule another visit, then change how often it repeats."* — the job is completed. The window stays open with this line under **Service Frequency**.
* *"This job ended on its End Date. Set a later End Date to start it again."* — the job closed at its End Date; pick a later one.
* *"This job is cancelled, so its schedule can't be changed."* — the job was cancelled, perhaps in another tab or by a teammate while you had the window open.
* *"The end date can't be before the start date."* — the End Date you entered lands earlier than the Start Date.
* *"A start date is required."* — the Start Date field was left empty.
* *"Enter a real date."* — a date field holds something that isn't a real calendar day, such as a year typed with five digits (20226 instead of 2026).
* *"Pick a date on or before Jan 17, 2038."* — the date is later than January 17, 2038, the furthest ahead Jobsflow can schedule. A date already saved on the job that's later than that is left as it is when you change other fields.
* *"Schedule could not be updated."* — something else went wrong on the way through.

**Solutions:**

1. Reload the service page so you're looking at its current state, then reopen **Change Schedule**.
2. If the service is cancelled, its schedule can't be edited. You can still work its remaining visits — set up a new service if the customer wants the work to continue.
3. For date problems, correct the dates and save again. If you typed the year, check it has four digits.
4. If a plain "Schedule could not be updated." keeps coming back, [contact support](/help/support/contact-support).

See [Change Schedule](/help/customers/managing-services#change-schedule) for what each field does.

**A job link takes me somewhere else instead of the job**

If you open a job from a bookmark, the browser back button, or an older link — and that job has since been removed (for example its service was cancelled, or the job was rescheduled or deleted) — Jobsflow no longer shows a "Not Found" error. Instead it returns you to the surrounding page you came from and shows a brief notice: **"That job is no longer available."**

Jobsflow picks the most useful place to land based on where the link pointed: a job opened from your schedule sends you back to that schedule, one opened from the dashboard or overdue-jobs list returns you there, and a job opened from a customer's service sends you to the parent service page.

![Redirected to the parent service when a job no longer exists](https://mintcdn.com/lawnstarter/1bZd-tyoAMt5lI5R/images/proflow/gw-1680-deleted-job/01-redirected-to-service.png?fit=max&auto=format&n=1bZd-tyoAMt5lI5R&q=85&s=6473afa585a016ce2920bc1e4ca90fea)

Wherever you land, you can review the appointment history, schedule a new appointment, or open whichever visit you actually need. This is expected behavior, not an error — there's nothing to fix.

**Route optimization not working**

If **Optimize drive** doesn't appear in the **Reorder stops** panel at all, the crew has no start address or the day has fewer than 2 stops. If the button is there but the preview comes back with **"Couldn't work out a better order right now."** — *Your day is unchanged.* — one of the addresses involved is usually the problem. If the crew has no start address, the preview says so directly — a yellow notice names the crew and links to **Open Crews**. **Try again** re-asks once you've fixed it.

**Possible causes:**

* Properties don't have valid geocoded addresses
* A property address is in another country — Jobsflow saves and maps addresses anywhere in the world, but a crew's route can't include a stop overseas from its start location
* Crew doesn't have a start location configured
* Too few appointments to optimize (need at least 2)

**Solutions:**

1. Verify all property addresses are complete and correct (system automatically geocodes addresses)
   * If a pin on the day's map sits far away from the rest — in another country, say — correct that property's address, or move that visit off this crew's day
2. Go to **Business → Team Roster → Crews** and tap **Add a start address** on the crew's card — **Edit crew** opens right on **Start location**
3. Ensure there are at least 2 appointments assigned to the crew for that date
4. Check that all appointments have valid property addresses

> [!NOTE]
>
> A crew with **no ending address** is fine — that's a supported setup, and the route just finishes at the last job. If leaving the ending address empty ever stopped optimization from working for you, that's fixed; nothing needs changing on the crew.

**Drive path line missing from the map view**

The Day view's map draws a line along the crew's driving route. If Jobsflow can't work out a path between two of the day's stops, the line is left off and a notice appears along the bottom of the map: **"Route could not be computed between some of these stops, so the drive path isn't shown."** In the **Reorder stops** panel, the same stops show a grey dash (**—**) instead of a drive time.

![Notice on the map when the drive path can't be computed](https://mintcdn.com/lawnstarter/S2Fgvx6DszCXRvPs/images/proflow/schedule-today/21-route-unavailable-notice.png?fit=max&auto=format&n=S2Fgvx6DszCXRvPs&q=85&s=8c3d6c176637003a889b2eaef95676ad)

**Possible causes:**

* A property address is mis-typed and was matched to a spot that isn't reachable by road
* A stop is on an island or somewhere only a ferry can reach
* An address was matched to the wrong country or continent — usually a typo in the street or city, or a missing state — putting an impossibly long drive between two of the day's stops
* A crew start or end address is wrong

**Solutions:**

1. Look at the pin positions on the map — a pin that landed far from where the job actually is, or in the middle of open water, is the usual culprit. If the map zooms out to fit a whole country or continent, the stop that's off on its own is the address to correct
2. Open that customer's property and correct the address
3. Check the crew's start and end addresses on the crew detail page (**Team Roster → Crews**, click the crew name, then **Edit**)
4. Reload the Day view — the line redraws once the stops can be connected by road

Your appointments, times, and crew assignments are not affected by this — only the drive line and the drive-time estimates for the affected legs.

## Billing issues

**Billing line item not created**

**For per-service billing:**

* Ensure the appointment was marked **Complete**
* Check that the service has a price set

**For subscription billing:**

* Verify the service status is **Active** (not cancelled)
* Check that the billing interval is set
* The recurring billing day is set automatically from when the job was created — weekly, monthly and annual subscriptions charge on that day, and quarterly and semi-annual ones on the 1st of the cycle month. See [One-time vs. subscription billing](/help/billing/one-time-vs-subscription)

**Solutions:**

1. Open the job and check the **Invoice** row on its plan card for how often it bills
2. If per-service, mark the visit complete — that's what creates the charge
3. If subscription, remember that completing a visit doesn't create a charge; the charge lands on the billing day

**Customer says they didn't receive their invoice**

**Solutions:**

1. Open the invoice and read the line under its number — it says when and how it was sent, for example *Sent Sep 18 by text*. If Jobsflow sent it for you and the text couldn't be delivered — or the email bounced — the invoice says so, and it's listed under **Couldn't be delivered** on your Invoices list
2. Check the customer's phone number and email — on the **Send invoice** screen you can tap who it's going to and correct it
3. Send it again with **Resend** (or **Resend this invoice** at the bottom, when it couldn't be delivered), or try another way, such as email instead of text. See [Sending invoices and reminders](/help/billing/sending-payment-links#delivery-status)
4. The link always shows the invoice's current balance when opened

**"That amount is too large. The most it can be is \$1,000,000.00."**

Any price or money amount you type — a charge, a credit, a payment, a refund, a quote line or a service's price — can be at most \$1,000,000.00. This catches a typo such as an extra few zeros before it's saved. The field shows the message and nothing is saved until you fix the amount.

**Solution:** Check the amount for extra digits and save again. If an amount you saved before this limit was added is already larger, you can still save the screen without changing it.

## Customer payment portal issues

**Customer says payment link doesn't work**

**Solutions:**

1. Verify the link was copied correctly (check for any cut-off characters)
2. Send it again: open the invoice (**Money → All invoices**) and tap **⋯ More → Resend**, or **Send a reminder** — the customer gets a fresh message with their current link. See [Sending invoices and reminders](/help/billing/sending-payment-links)
3. Make sure the invoice has been sent (draft invoices are not visible to customers — tap **Send invoice** on the draft to send it)

**Customer says they can't pay online**

If they see *Paying by card isn't available right now.* with a **Try again** link under it, the card form didn't load in their browser — ask them to tap **Try again**, which loads a fresh card form. If it keeps failing, they can use any other way you take payment shown on the page.

If they see *Paying by card isn't available right now.* with no **Try again** link, or only **Call** and **Text** buttons where the card form should be, your card payments aren't live.

A mistyped email address or phone number on the customer doesn't cause this — Jobsflow still offers them the card form, leaving that detail off on Stripe's side.

**Possible causes:**

* Stripe account not connected
* Stripe account status is restricted or pending

**Solutions:**

1. Go to **Business** in the sidebar, then **Payments** and check your Stripe connection status
2. If not connected, click **Connect with Stripe** to set up payment processing
3. If status is "Pending" or "Restricted", read the reason and the **Stripe still needs:** list on the card, then click **Continue Setup** or **Update Information** to supply those items
4. If the card says Stripe rejected the account, use **Contact Stripe Support** — setup can't be reopened from Jobsflow
5. Once Stripe status is "Active", customers will be able to complete payments
6. Until then, arrange payment via cash, check, or another method and record it against the invoice

See [Setting up payment processing](/help/billing/stripe-setup) for details.

**Customer says the Pay button is greyed out**

The **Pay** button stays disabled until the card fields have finished loading from Stripe, so a customer who taps the instant the page opens — or who is on a slow connection — can find it unresponsive for a second or two.

**Solution:** Ask them to wait until the card number, expiration, and security code boxes have appeared, then tap **Pay**. If the card fields never appear, the page switches to *Paying by card isn't available right now.* with a **Try again** link — ask them to tap it. See [The card form](/help/customers/customer-portal#the-card-form).

**Customer says the payment didn't go through and the button just spun**

**Solutions:**

1. Ask them to read the short red message that appears just under the card fields. It says what went wrong (for example a declined card, an expired card, a wrong ZIP code, or the bank couldn't be reached) and what to do next
2. Every one of these messages says *You weren't charged.* — tapping **Pay** again is safe and won't double-charge
3. To use a different card, they can type it straight into the card fields that come back under the message and tap **Pay** — no need to reload the page
4. If they had navigated away and come back, the card fields reload themselves; they can enter the card again and pay without reopening the link
5. Check the invoice in Jobsflow before asking them to retry — a payment that succeeded shows the invoice as **Paid**

## Marketplace connection issues

These apply if you've [connected a marketplace account](/help/marketplace/connecting-accounts) like LawnStarter, Lawn Love, or Home Gnome.

**Marketplace jobs or customers aren't showing up**

**Possible causes:**

* The connection has expired, so nothing new is coming across
* The change is newer than the last sync (Jobsflow re-reads each account about every 15 minutes; a brand-new customer is usually caught sooner, by the head-count check that runs every few minutes)

**Solutions:**

1. Open **Business** in the sidebar, then **Integrations** and check the badge on the card. An **Expired** badge stops syncing entirely — tap **Reconnect** and sign in to the marketplace again. You'll also see an amber banner at the top of Home when this happens
2. On the customer, property, service, or job that looks stale, tap **Refresh** next to **Last synced**
3. Still off? Tap **Full re-sync** on the account's card to pull the whole book again. It works in the background and takes a few minutes — the card shows a progress bar counting your customers through, and updates itself when it's done, so there's no need to reload
4. If the card reads *The last full re-sync didn't finish*, the run stopped early — tap **Try again** to start a fresh one
5. If the card is still reading **Syncing…** long after you tapped it, the run never got going. Jobsflow releases the card on its own after about half an hour and puts **Full re-sync** back, so you can start a clean run — nothing is stuck permanently. See [If the card seems stuck on Syncing](/help/marketplace/connecting-accounts#if-the-card-seems-stuck-on-syncing)
6. Use **Test** on the card to confirm Jobsflow can still reach the marketplace and is looking at the right account

> [!NOTE]
>
> A card that reads **Syncing…** when nobody tapped anything isn't a fault. Jobsflow starts a pull for you whenever its few-minute check finds your marketplace book and your Jobsflow book out of step — usually because you just claimed a job. Let it finish rather than starting another run on top of it.

See [How marketplace syncing works](/help/marketplace/how-syncing-works).

**A marketplace deposit or earning is missing from the ledger**

The money side refreshes on a slower rhythm than your schedule — the 15-minute background check doesn't pull it.

**Solutions:**

1. Open the customer record named after the marketplace, then **Billing History**, and tap **Refresh** next to **Last synced**
2. Or run **Full re-sync** on the account's card, which forces the money feeds along with everything else
3. If the entry is there but has no property, service, or visit attached, that's normal — bonuses, general adjustments, and earnings from work that was never on your Jobsflow schedule are full ledger entries, they just have no job to link to
4. If an older entry is in the ledger but doesn't seem to be reflected in the balance, that's expected: the balance only counts what came after your most recent deposit. See [Reading the balance](/help/marketplace/payouts#reading-the-balance)

See [Marketplace earnings & payouts](/help/marketplace/payouts).

**The marketplace balance looks wrong**

First, check what the number is meant to be: the balance on the marketplace's own customer record is **what you've earned since your last deposit**, not a lifetime total of everything the marketplace has ever paid you. A deposit settles everything above it, so the balance drops back toward \$0.00 each time one lands and then builds up again from the next jobs you finish. That's how the marketplace's own pro app works it out too, so the two should agree.

If it still doesn't match, check whether a sync is running — your marketplace history comes across in chunks, and the total is added up properly once the last chunk lands.

**Solutions:**

1. Wait for the run to finish. On **Integrations**, a **Syncing…** spinner or a progress bar means it's still working
2. Reload the **Billing History** page once the run is done — the total corrects itself
3. Still off? Tap **Refresh** next to **Last synced** on that page, which re-pulls the money feeds and re-adds the balance
4. A refresh also re-checks how each entry already in your ledger is filed. If a deposit had been sorted as something else it wouldn't have settled the earnings above it, which throws the total off — the refresh puts it right and works the balance out again. Amounts and dates are never changed, so it's safe to run

See [If the balance doesn't look right](/help/marketplace/payouts#if-the-balance-doesnt-look-right) and [Reading the balance](/help/marketplace/payouts#reading-the-balance).

**The amount on a marketplace service isn't what the customer was charged**

That's the right amount — it's just not the customer's bill. On a marketplace service the row reads **Payout**: what the marketplace pays *you* for one visit. What the marketplace charges the homeowner stays on the marketplace and never comes into Jobsflow, and completing the visit doesn't create a charge or invoice on your side. See [the service page](/help/marketplace/marketplace-customers#the-service-page) and [Marketplace earnings & payouts](/help/marketplace/payouts).

**A marketplace service page has no schedule or invoice details**

Also expected. A marketplace service has no **Service plan** section — the marketplace owns the recurrence and bills the customer, so there's no frequency, invoice row, or schedule to edit. The page shows the service, its **Payout**, and the appointment history. The day each visit falls on comes from the marketplace; the start time and length are yours to set from the **Schedule** section on the job. See [Marketplace customers](/help/marketplace/marketplace-customers#the-service-page).

**"Just refreshed — give it a moment before trying again."**

Refreshing the same marketplace job repeatedly is throttled on purpose. Wait about a minute and tap **Refresh** again. This isn't an error.

**The marketplace app doesn't open when I tap a button — I get the website instead**

That's expected, and you're still in the right place. Buttons like **Open in App** on the visit and **Open Customer Profile on LawnStarter** in the contact sheet are links to the marketplace's pro site, opened in a new tab. A phone with the marketplace app installed hands the link to the app; without the app — or on a computer — the same link opens the marketplace's pro website in your browser and takes you to the same screen once you sign in.

If you'd rather work in the app, install it from your phone's app store and tap the button again. See [If you don't have the app installed](/help/marketplace/marketplace-jobs#if-you-dont-have-the-app-installed).

**I can't complete, reschedule, or cancel a marketplace job in Jobsflow**

This is expected. The marketplace owns that work: Jobsflow's own **Complete visit**, **Reschedule**, **Cancel**, **Send service report**, and **Send Confirmation** actions don't appear on a marketplace job, and adding charges isn't offered either. Tap **Open in App** to work the visit in the marketplace app instead, and the result syncs back to Jobsflow.

What you *can* do in Jobsflow is plan and time the visit: assign a crew, change the start time to fit your day, and run your own clock with **Start visit**, **Pause** and **Resume**. See [Marketplace jobs](/help/marketplace/marketplace-jobs).

There are no per-action shortcuts like **Reschedule in LawnStarter** — the marketplace app has one screen for the job and everything happens there, so Jobsflow offers the single **Open in App** button. It flips to **Complete in App** once the marketplace itself shows the job as started.

**A finished marketplace job doesn't open the job screen any more**

Expected. Once a marketplace visit is completed, rescheduled, or cancelled, the marketplace app no longer has a job screen for it — so instead of a button that would land nowhere, Jobsflow shows a line naming the status, such as *Viewing a completed job is not currently possible in the LawnStarter app.*, and an **Open in App** button that takes you to that customer's profile in the marketplace app instead. Anything still to sort out on that visit is handled from there. See [Once the visit is finished](/help/marketplace/marketplace-jobs#once-the-visit-is-finished).

**A marketplace job has no Checklists section, and I can't add a service record**

Expected too. Both belong to Jobsflow's own completion step, which never runs on a marketplace visit — you finish those in the marketplace app. Checklists still work normally on your own jobs. Notes from the marketplace, and any you added to the customer or property, show on the visit's **Notes** tab. See [Tabs: Details, and Notes when there are notes](/help/marketplace/marketplace-jobs#tabs-details-and-notes-when-there-are-notes).

**A job I have in the marketplace never showed up in Jobsflow**

This is the opposite of a job that vanished: it was never there in the first place. A marketplace visit reaches your Jobsflow schedule only when the marketplace has the job **down to you as the pro**, the visit **assigned to you**, and a **day** on it. A visit missing any one of those stays out rather than landing on your schedule as work Jobsflow can't place.

**Solutions:**

1. Open the job in the marketplace app and confirm all three — you're the pro on it, the visit is assigned to you, and it has a day on it. That screen is the truth; Jobsflow can only show what the marketplace hands over
2. An offer you haven't accepted yet is not your job, so it never syncs, and neither do its visits. Claim it first — see [Available to claim](/help/marketplace/claiming-jobs). Work the marketplace has on another pro doesn't sync either
3. Run **Full re-sync** on the account's card under **Integrations** to pull your whole book again
4. Check the synced counts on that card. If the marketplace's count and Jobsflow's agree, the marketplace isn't handing that visit over yet
5. Still missing with all three conditions met? [Contact support](/help/support/contact-support) with the customer's name, the address, and the date the visit should be on — support can check what the marketplace is actually sending for that customer and which condition isn't met

See [Why a marketplace job might not appear at all](/help/marketplace/how-syncing-works#why-a-marketplace-job-might-not-appear-at-all).

**A marketplace job vanished from my schedule**

If a visit you'd seen before is gone from your calendar and daily route, the most likely reason is that the marketplace no longer has it assigned to you — it was taken back, handed to a different pro, or returned to the pool to be picked up by someone else. Jobsflow removes those on the next sync instead of leaving work on your schedule that isn't yours any more. A visit the customer or marketplace **cancelled** behaves differently: it stays put, marked **Cancelled**.

Check the job in the marketplace app to confirm. If it's assigned back to you later, it syncs in again as a new job. See [If a job goes back to the marketplace](/help/marketplace/marketplace-jobs#if-a-job-goes-back-to-the-marketplace).

**The "Available to claim" count doesn't match the marketplace app**

The count on Home is the offers the marketplace currently has open for you — the same list **View jobs in LawnStarter** opens. Jobsflow checks it every few minutes and reuses that answer in between, so it can trail the app by a little, and an offer can be claimed by another pro right after Jobsflow counted it.

**Solutions:**

1. Tap **View jobs in LawnStarter** and work from the list in the app — that list is always the truth
2. If the card has disappeared entirely, there's nothing open to claim right now (or Jobsflow couldn't reach the marketplace when it last checked — it hides the card rather than showing a wrong number)
3. Work already on your schedule never appears here; check your [calendar](/help/scheduling/weekly-schedule) for jobs you've already claimed

See [Available to claim](/help/marketplace/claiming-jobs).

**A marketplace customer is dimmed and can't be picked in New Job or New Quote**

Also expected — the marketplace sets the price and schedule for its own customers, so the row reads *Managed by LawnStarter — not schedulable here*. New marketplace work reaches your schedule by claiming it in the marketplace app. See [Available to claim](/help/marketplace/claiming-jobs).

## Crew and team issues

**Crew not showing scheduled appointments**

**Solutions:**

1. Check that appointments are assigned to that crew
2. Verify the date range you're viewing
3. Refresh the page

## Data issues

**Balance doesn't look right**

**Solutions:**

1. Review all billing line items on the customer's page
2. Remember: charges are negative (customer owes), payments and credits are positive (they reduce what's owed)
3. Balance = charges + tax, offset by payments and credits — a negative balance means the customer owes money
4. When a customer pays more than they owe, the extra is applied as a credit by default, so their balance shows a credit. If you chose **Record as tip** instead, the tip is deliberately left out of the balance and the account settles at **\$0.00** — see [Recording payments](/help/billing/tracking-payments#when-they-pay-more-than-they-owe)
5. [Archived customers](/help/customers/archiving-customers) keep recalculating too, so a charge, credit, or payment you add to an archived customer updates their balance the same way it would for an active one

## Saving and form issues

**I pressed Save and nothing happened**

On a long form — the role builder, a new customer, a quote, a job — the **Save** button sits at the bottom of the screen while the field that needs your attention can be far above it, out of sight. When a save can't go through, Jobsflow takes you straight to the problem: the page scrolls the first field that needs fixing into the middle of the screen, puts your cursor in it, and shows the reason in red underneath.

![The first field needing attention scrolled into view with its message](https://mintcdn.com/lawnstarter/4BFaehWj5q4_Z83G/images/proflow/scroll-to-first-error/01-first-error-scrolled-into-view.png?fit=max&auto=format&n=4BFaehWj5q4_Z83G&q=85&s=66761b7aee45c9995294c5fb1365db0c)

Correct that field and press **Save** again. If several fields need attention they all show their own message at once, and Jobsflow takes you to the topmost one.

> [!NOTE]
>
> This applies to Jobsflow's forms throughout the app — on phone and desktop, and on forms inside pop-up windows. If the field was already on screen nothing moves; your cursor simply lands in it. If your device has "reduce motion" turned on, the page jumps to the field instead of scrolling smoothly.
>
> Jobsflow doesn't jump around while you're still typing — it only happens when you press a Save or Continue button.

**I tapped Save more than once — did I create two of everything?**

No. Most saves finish by taking you to the page for what you just created — the new job, the new customer, the new template. On a slow connection the form you were filling in can stay on screen for a second or two while that next page loads, which makes it look like nothing happened.

**Jobsflow ignores taps during that gap.** Taps, form submissions, and the Enter key are all set aside from the moment the save goes through until the next page appears, everywhere in the app — on your phone and on a computer, on full pages and inside pop-up windows. So a double tap on **Save Customer**, **Done** at the end of the job wizard, or a crew, role, checklist, or service template save creates one record, not two.

![The new record's page after Save was tapped twice — one record, one confirmation](https://mintcdn.com/lawnstarter/WdHovUW6ev63Zqsi/images/proflow/navigate-lock/01-catalog-show-after-double-tap.png?fit=max&auto=format&n=WdHovUW6ev63Zqsi&q=85&s=bb19222ed8652c76fa40fdd6b463b93e)

Forms that open in a pop-up window are covered the same way. Adding a property from a customer's page and double-tapping **Save** lands you on the one new property, not two:

![The new property's page after Save was tapped twice inside a pop-up window](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/navigate-lock/02-property-show-after-double-tap-in-flyout.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=ebb202c3e8724015a98d79bb58cee08a)

**What to expect:**

1. Tap **Save** once. The button shows its spinner.
2. The old form may sit there for a moment. Nothing you tap on it will register — that's deliberate.
3. The new page appears and everything is live again.

If the page never arrives — you dropped off Wi-Fi mid-save, for example — the form you were on becomes usable again so you can tap **Save** again once you're back online. Before you retry, it's worth checking the list you were adding to (Customers, Schedule, Services): if the first save did go through, the record is already there.

> [!NOTE]
>
> This covers saves inside Jobsflow once you're signed in. Creating your account is a separate sign-up form, where a double tap can still bring back **"You already have a Jobsflow account with this email."** — that means the account was created on the first tap, so just log in. See [Account access issues](/help/support/troubleshooting#account-access-issues).

**I tapped a button twice and its pop-up sheet opened — is that a problem?**

No. Buttons that open a sheet — such as **More** on a quote — open it once, however quickly you tap. A second tap that arrives while the sheet is already open is simply ignored: the sheet stays open and the page keeps working normally.

**I completed a visit twice — was the customer charged twice?**

No. A visit can only be completed once. If a second **Complete** goes through — a double tap, or a teammate finishing the same visit on another phone — Jobsflow writes nothing and shows *This visit is already completed.* There's no second charge, no extra next visit, and your notes aren't overwritten. See [A visit is only ever completed once](/help/routes/completing-jobs#a-visit-is-only-ever-completed-once).

**The day's schedule still showed Complete on a visit I'd just finished**

Going **Back** now refreshes the page you return to, so a visit you completed shows as done on the day's schedule. If you ever see an out-of-date screen anyway, pull down to refresh (or reload the page). Tapping **Complete** on a visit that's already done just shows *This visit is already completed.* and updates the list. Nothing is charged again.

## Address issues

**Address suggestions aren't appearing**

Address fields suggest real addresses once you've typed two characters (see [Address suggestions as you type](/help/customers/properties-and-addresses#address-suggestions-as-you-type)). If no list drops down:

* **Type a little more.** One character is too short to search on, and a very generic street name in a big city may need the house number before anything useful comes back.
* **Check your connection.** The lookup happens as you type, so a dropped signal in the field means no suggestions. A brief hiccup is retried automatically; a longer outage isn't.
* **Expect gaps in coverage.** Brand-new builds, rural routes, and private roads often aren't in the address database yet. Only US addresses are suggested.

**Solution:** Type the address in by hand. The field never blocks you — whatever you type is saved exactly as entered, and you can fill in the city, state, postcode, and country yourself. Save the form as normal, and the address is geocoded for mapping and routing the same way.

> [!NOTE]
>
> If the street filled in but the **City**, **State**, and **Postcode** stayed blank, the address details lookup didn't come back. Fill those fields in yourself — nothing you've entered is lost.

## Copying links and messages

**"Copy failed. Try again."**

Jobsflow has **Copy** buttons in a few places — **Copy** and **Copy Message** in the pre-filled text-message window (for invoices, quotes, and balance reminders), and **Copy customer link** in a paid invoice's **⋯ More** menu.

Occasionally your device refuses the copy — most often on a phone, when the tap lands while another app, a browser prompt, or a notification still has hold of the screen. When that happens Jobsflow tells you with a red **"Copy failed. Try again."** message rather than pretending it worked.

**Solution:** Tap the button again. Bring Jobsflow back to the front first if something else is on top of it, and the second attempt almost always goes through.

> [!NOTE]
>
> The **Copied!** confirmation only appears when the text really did land on your clipboard. If you see it, the link or message is ready to paste.

## Mobile issues

**How to refresh the page on mobile**

On mobile devices and tablets, you can refresh the page by pulling down from the top:

1. Make sure you're scrolled to the top of the page
2. Pull down with your finger
3. You'll see a circular indicator with an arrow appear
4. Keep pulling — the arrow flips direction once you've pulled far enough
5. Release to refresh

The page will reload with updated information — once per pull, no matter how many pages you've moved through since you opened Jobsflow.

![Pull to refresh indicator](https://mintcdn.com/lawnstarter/hr8sWwisdMjLL9Vd/images/proflow/pull-to-refresh/01-pulling-indicator.png?fit=max&auto=format&n=hr8sWwisdMjLL9Vd&q=85&s=783d6eb40a55ff4a7d3eac23b7bedf39)

> [!NOTE]
>
> Pull-to-refresh only works when you're at the top of the page. If you're scrolled down, scroll to the top first.

**I can't install Jobsflow — I opened it from Facebook or Instagram**

Facebook's and Instagram's built-in browsers can't add apps to your home screen. Jobsflow notices when you're inside one and shows an **Open Jobsflow in Safari first** (or **Chrome first**) screen instead of the usual install steps.

**Solutions:**

1. On iPhone, tap **Copy link**, then open Safari and paste it into the address bar. On Android, tap **Open in Chrome** — if nothing happens, tap **Copy link** and paste it into Chrome
2. Or tap the menu button in the corner of the Facebook or Instagram screen and choose **Open in Safari**, **Open in Chrome**, or **Open in browser**
3. Sign in with the same email and password — your account comes with you — and install from there

See [Add the app to your home screen](/help/getting-started/onboarding#if-you-signed-up-from-facebook-or-instagram) for the full walkthrough.

**Mobile display issues**

**Solutions:**

1. Check internet connection
2. Try rotating your device (some views work better in landscape)
3. Clear browser cache
4. Try a different browser
5. Restart the device

**A photo or answer says "Not sent yet"**

Photos on a visit's checklists go up one at a time, and the upload area tells you where it stands — **Uploading 1 of 2 · 45%**. A photo the signal drops on is retried for you, twice. If it still doesn't land — or you had no signal at all — the photo is **kept on your phone** as a **Waiting** tile, with a line such as *"1 photo not sent yet — kept on this phone."* Checklist answers work the same way: a question Jobsflow hasn't received says *Not sent yet — kept on this phone*.

**Possible causes:**

* Weak or no cellular signal out in the field
* A brief dropped connection, even with full bars — Jobsflow tries again by itself
* The pick was very large — a dozen shots in one go on a poor signal

**Solutions:**

1. Nothing is lost — you don't need to take the photo or type the answer again
2. Keep the visit open — what's kept is sent again on its own (the **Not sent yet** box at the top of the checklists says when, for example *We'll try again in a minute*), or tap **Retry now** to send it straight away. If you left the visit, open it again once you have signal
3. Kept work is only sent from the visit's own page — open it before you finish for the day
4. Don't want a waiting photo? Tap the red **✕** on its tile and it won't be sent
5. Stay on the visit page until an upload finishes — a photo still in flight when you navigate away may not be saved

See [Working without signal](/help/checklists/completing-checklists#working-without-signal).

**Photos not uploading to a note**

**Possible causes:**

* No internet connection, or no cellular data available
* A very slow connection — a file takes a moment to send

**Solutions:**

1. Check your internet connection
2. Attach one file at a time
3. Wait for the attachment to appear before tapping **Save**

**A photo shows as a blank or broken tile**

iPhones save pictures in Apple's **HEIC** format, which Android phones, browsers and printers often can't display. Jobsflow converts those to an ordinary JPEG as it saves them, so this shouldn't happen on photos taken now.

**Possible causes:**

* The photo was added before that conversion existed and hasn't been viewed since
* The photo hadn't finished uploading when the page was loaded

**Solutions:**

1. Open the visit's photo row, give it a moment, then reload the page — older iPhone photos are converted in the background the first time that row is opened, and there's nothing for you to do
2. Reload the page (or pull down to refresh on a phone) to pick up a photo that was still uploading
3. You do **not** need to change your iPhone to **Most Compatible** in **Settings → Camera → Formats**; Jobsflow handles the format for you

See [Photos from an iPhone](/help/checklists/completing-checklists#photos-from-an-iphone).

**My profile picture won't save**

The round photo on **My Profile** takes any ordinary photo — JPG, PNG, WebP, AVIF, or an iPhone HEIC photo — at any size. Jobsflow squares it and shrinks it for you when you tap **Save**.

**Possible causes:**

* The file isn't a photo — **Save** shows "We could not read that file as a photo" under the circle
* You picked an iPhone **HEIC** photo and the circle showed no preview, so it looked like nothing happened — it hasn't been saved yet

**Solutions:**

1. Pick a photo from your camera roll or photo library rather than a document or other file
2. For a HEIC photo, tap **Save** even though there's no preview — the photo appears in the circle once it's saved
3. Nothing is lost when a save is refused — your previous picture stays exactly as it was

See [My Profile](/help/getting-started/settings#profile-information).

**Not getting notifications on my phone**

**Possible causes:**

* The alerts themselves are still being switched on — if you've never received one, this is the most likely reason, and nothing is wrong with your phone
* Jobsflow isn't installed on your home screen — on an iPhone, notifications aren't available in a plain browser tab
* You haven't tapped **Enable notifications** yet on this particular phone
* The **Push notifications** toggle in **Notification Preferences** on your profile is switched off for this device
* Notifications are blocked for Jobsflow in your phone's settings
* Focus or Do Not Disturb is holding notifications back

**Solutions:**

1. Open Jobsflow from the icon on your home screen, not a browser tab
2. Look for **Enable notifications** under **Boost my productivity** in the **Make it yours** section of Home and tap it, then tap **Allow** (or switch on **Push notifications** under **My Profile → Notification Preferences**)
3. If you see *"Notifications are blocked"*, open your phone's **Settings** app, find Jobsflow, switch notifications back on, then reopen Jobsflow
4. Check Focus / Do Not Disturb is off
5. Remember permission is per device — a second phone or tablet needs its own **Enable notifications** tap
6. Open **My Profile → Notification Preferences** and check the **Push notifications** toggle is on for this device

See [Push notifications](/help/getting-started/push-notifications) for the full walkthrough.

> [!NOTE]
>
> Nothing is lost while notifications aren't reaching you. Everything Jobsflow would have sent is still waiting behind the bell — see [Updates](/help/getting-started/updates).

> [!NOTE]
>
> Text messages are a separate setting. If it's texts you're missing, check the **SMS notifications** toggle on your profile — see [Text message notifications](/help/getting-started/text-message-notifications).

## Performance issues

**Jobsflow is slow**

**Solutions:**

1. Check your internet connection speed
2. Close other browser tabs
3. Clear browser cache and cookies
4. Try a different browser
5. Restart your device

**Photos on a visit take a while to load**

Jobsflow shows photo tiles as small previews and only fetches the full picture when you tap a tile, so a **Before photos** or **After photos** row should open in a moment. A closed row loads nothing at all.

**Possible causes:**

* The photos were taken before previews were introduced, so the first view of that row still pulls the full-size pictures
* The photos are older iPhone **HEIC** pictures, whose preview is made the first time the row is opened
* Slow or patchy signal out in the field

**Solutions:**

1. Open the row, let it finish, then open it again — Jobsflow makes previews for older photos in the background while you look, so the second visit is quick and there's nothing for you to do
2. Leave rows you don't need closed — a closed row downloads none of its pictures
3. On a weak signal, wait for the tiles rather than tapping them to open full size; the full pictures are much bigger files

**Page won't load**

**Solutions:**

1. Refresh the page
2. Clear browser cache
3. Try a different browser
4. Wait a few minutes and try again

**On my iPhone, the bottom menu bar sat in the middle of the screen after I finished typing**

Some recent iPhone software versions can leave the screen slightly out of place after the on-screen keyboard closes. This can happen when you type checklist readings on the number pad, for example. When it does, the bars pinned to the edges of the screen can drift away from those edges: the bottom menu bar, the **+** button, a form's bottom button bar, and the top bar. A drifted bottom bar can also sit on top of a field and block taps on it. This is an Apple issue, and it affects Safari and the home-screen app alike.

Jobsflow now corrects this for you. Once the keyboard has finished closing and the screen has settled, it moves those bars back to the top and bottom edges of the screen. It waits that brief moment on purpose, so a bar doesn't jump around while the keyboard is still sliding away — for example when you type in the day view's search and then tap the map. While you're still typing in a field, the keyboard covers the bottom of the screen as usual.

**Solution:** Nothing to do. If a bar ever looks out of place, tap or scroll the page — Jobsflow checks the bars again on your next tap, scroll, or page change. If it still looks wrong, close and reopen Jobsflow (or the Safari tab).

**The page reloaded itself while I was working**

If Jobsflow has been left open for a long stretch — a tab you never close, or the app sitting on your home screen between jobs — a new version of Jobsflow can be released while your page is still running the old one. The first time you do something after that release, Jobsflow reloads the page so the screen and the app are back on the same version.

This is expected, and it's deliberately safe:

* **What you just saved is saved.** The reload happens *after* Jobsflow has processed and stored your change — a note you typed, a checklist answer, a charge you added.
* **It happens once**, not on every tap.
* **It waits while you're in a sheet.** If the new version arrives while you have a sheet open — **New Job**, **Add customer**, **Record payment** and the like — the sheet stays open and keeps working, and the reload waits until you save or close it.

![The New Job sheet still open after a new release, the reload waiting](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/stale-shell-holds-reload/01-sheet-kept-after-new-release.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=5db3e1aaba841dc8d75a04551876a3bd)

* Anything you'd typed but hadn't saved yet — text half-entered in a field — isn't kept, so finish what you're typing before you step away if you can.

**Solution:** Nothing to do. If a page instead starts behaving oddly — a button that does nothing, a section that won't open — reload it yourself (or pull down to refresh on a phone) and it will come back on the current version.

**"Jobsflow was updated" with a Reload now button**

A reload right after an update can take a few seconds — especially on a slow connection — and Jobsflow waits for it rather than interrupting you. The page simply lands on the new version with no message:

![A visit page after a slow reload landed on the new version, no prompt shown](https://mintcdn.com/lawnstarter/zWCw41ipgoZPBb6C/images/proflow/stale-shell/slow-reload-lands-without-a-prompt.png?fit=max&auto=format&n=zWCw41ipgoZPBb6C&q=85&s=c1e73e3490c85499635db106a0057aa4)

A few more things it handles for you:

* **Tapping Back mid-reload** cancels that reload, so Jobsflow asks for it again straight away — you still end up on the current version.
* **Time in the background doesn't count.** If you switch apps or lock your phone while the reload is pending, Jobsflow only judges it once you're looking at the page again.

Occasionally the reload still doesn't take effect — a browser that ignored it, or one that never finished loading the new version while you were looking at it. Rather than leave you on a page that quietly stops updating (a section stuck on its grey placeholder lines is the usual sign), Jobsflow puts the choice in front of you:

> **Jobsflow was updated** — A newer version of Jobsflow is ready. Reload to keep everything in sync — nothing you saved is lost.

**Solution:** Tap **Reload now**. As with the automatic reload, anything you'd already saved is saved; only text you'd typed and not yet saved is lost. Until you tap it, the page keeps working as best it can rather than going silent.

## Account access issues

**"Your session expired" prompt with a Reload button**

If you leave Jobsflow open in the background for a while — especially on a phone where the browser or app has been backgrounded — your login session can time out for security. The next time something on the page tries to save or refresh, Jobsflow shows a clear in-app message:

![The friendly session-expired prompt with a Reload page button](https://mintcdn.com/lawnstarter/1bZd-tyoAMt5lI5R/images/proflow/gw-1728-session-expired/01-session-expired-prompt.png?fit=max&auto=format&n=1bZd-tyoAMt5lI5R&q=85&s=eb32e45e3f6698d17d86128ca1030ffe)

> **Your session expired** — For your security you were signed out after a period of inactivity. Reload the page to pick up where you left off.

**Solution:** Tap **Reload page**. Reloading signs you back in fresh and picks up where you left off. This is expected behavior, not an error — you don't need to log out manually or clear anything. If the prompt keeps reappearing, close the tab completely and open Jobsflow again.

> [!NOTE]
>
> This pop-up is the one you get while you're **signed in and working**. If you see a similar message on the login or sign-up screen instead, see *"Your session expired — please try again." on the login or sign-up page* below.

**"Your session expired — please try again." on the login or sign-up page**

This one appears while you're *signed out*, on the sign-in screens themselves. If a login, sign-up, or password-reset page sits open for a long stretch — a tab left open overnight, or an iPhone that put the tab to sleep and then woke it back up — the page goes stale. When you fill it in and tap the button, Jobsflow brings you straight back to the same page with an amber notice across the top:

> **Your session expired — please try again.**

Nothing is wrong with your account, and nothing was submitted. What you typed is still in the fields — your email address is right where you left it — so you only have to fill the password boxes in again.

**Solution:** Re-enter your password and tap **Log in** (or **Create my free account**) again. The second attempt goes through.

> [!NOTE]
>
> Password boxes are deliberately cleared when this happens — they're never carried across for security. Everything else you'd typed is kept so you don't start over.

> [!NOTE]
>
> This replaces the bare **419 | PAGE EXPIRED** browser error some people used to hit on a long-open login tab. If you still see that plain error page, refresh the page once and sign in again.

**"You no longer have access" prompt on a job page**

If you belong to more than one business and switch which one you're working in, a job you still have open from the previous business is no longer yours to view. The next time that page tries to load or save, Jobsflow shows a clear in-app message instead of a confusing error:

![The friendly "You no longer have access" prompt with a Go to dashboard button](https://mintcdn.com/lawnstarter/1bZd-tyoAMt5lI5R/images/proflow/gw-1808-forbidden/01-forbidden-prompt.png?fit=max&auto=format&n=1bZd-tyoAMt5lI5R&q=85&s=f6b009cc5b2762d561674453b2ba4913)

> **You no longer have access** — Your access to this job changed — you may have switched teams. Head back to your dashboard to continue.

**Solution:** Tap **Go to dashboard**. Unlike the session-expired prompt, reloading won't help here — the job belongs to a different business, so Jobsflow sends you back to your current business's dashboard where everything works normally. This is expected behavior, not an error.

**Stuck on a redirect loop, blank page, or "session expired" after an update**

This is almost always a stale browser session — your device is holding on to an old login token that the server no longer recognises.

**Solution:** Visit `/logout` directly in your address bar (for example `https://manage.proflow.app/logout`). This signs you out cleanly and drops you on the login page so you can sign back in. If support sends you a "recovery link" by email or text, this is the same thing — clicking it is safe and just clears your session.

**"You already have a Jobsflow account with this email." when creating an account**

An account already exists for that email address. It's also what you'll see if the **Create my free account** button gets tapped twice — some in-app browsers (opening Jobsflow from a link inside Facebook, for example) submit the form twice on a slow connection, and the second attempt lands after the account was already created on the first.

![The You already have a Jobsflow account notice on the signup page](https://mintcdn.com/lawnstarter/vYtALz8SfVnIgtYH/images/proflow/sign-up-returning-pro/02-existing-account-notice.png?fit=max&auto=format&n=vYtALz8SfVnIgtYH&q=85&s=4806d5bf46bb87c5c97d7d146acf1e9f)

**Solution:** Tap **Log in** in the notice — the login page opens with your email already filled in, so just enter your password. If you can't remember the password, tap **Forgot your password?** in the notice instead; the reset page opens with your email filled in, ready to send you a reset link. See [Already have an account?](/help/getting-started/creating-your-account#already-have-an-account).

**"Your sign-in session expired. Please try again." after Sign in with Google**

This appears on the login page when the Google sign-in handshake couldn't be completed — usually because you took too long on the Google account screen, opened the Google sign-in link in a different browser than where you started, or your browser cleared cookies in the middle of the flow.

**Solution:** Tap **Sign up with Google** or **Log in with Google** again from the same browser you're currently signed in to Google on, and complete the Google screen promptly. If you still get the message, try logging in with your email and password instead.

**"Your account isn't linked to a business" after logging in**

If your user account still exists but no longer belongs to any business — your only business was deleted, or somebody removed you from it — you land on a short **Create your business** screen instead of the dashboard. This happens automatically no matter how you sign back in, with your email and password or with **Log in with Google**, and it will keep happening on every login until the account belongs to a business again.

![The Create your business recovery screen explaining why an account has no business](https://mintcdn.com/lawnstarter/NWlycWXuLZlBHLe5/images/proflow/create-team/01-teamless-recovery-context.png?fit=max&auto=format&n=NWlycWXuLZlBHLe5&q=85&s=989c62f64a313360218b3f554f651505)

The blue panel on that screen spells out what's going on:

> **Your account isn't linked to a business** — You're signed in as *[your@email.com](mailto:your@email.com)* and your login is working. This account just isn't connected to a business anymore — usually because the business was deleted or you were removed from it. If that's unexpected, contact Jobsflow support before creating a new business here.

> [!NOTE]
>
> **Your password is fine.** This screen is not a sign-up form and it isn't telling you to make a new account. You are already signed in — the email address shown in the panel is proof of it. Resetting your password won't change what you see here, because the password was never the problem.

**Solution — pick whichever fits:**

* **You expected this** (you deleted your old business on purpose, or you're starting over). Enter a **Business name**, tap **Create my team now**, and you land on the dashboard of a fresh, empty business.
* **You didn't expect this.** [Contact support](/help/support/contact-support) *before* creating a new business — your old data may be recoverable, and creating a new business here does not bring it back. A new business starts empty; it isn't a copy of the old one.
* **That's not your email in the panel.** Tap **Log out** under the button (next to *Not you?*) to return to the login page and sign in with the right account.

> [!NOTE]
>
> If somebody invited you to their business in the meantime, signing back in drops you straight onto that team's dashboard and you never see this screen. So if you're waiting on an invitation, ask the business owner to send it and then log in again rather than creating a business of your own — see [Inviting team members](/help/team/inviting-members).

## Demo account issues

**Something doesn't work while I'm in the demo**

Check the top of the screen first: if an orange bar reads *"You are currently viewing a demo — experiment here without making changes to your own account"* (or just **Viewing a demo** on a phone), you're in the sample account, not your own. Parts of Jobsflow are deliberately switched off there:

* Tapping **Connect** on an [Integrations](/help/marketplace/connecting-accounts) card leads to a "page not found"
* Customer payment screens show the [payment app](/help/billing/payment-apps) options instead of card entry, and no card payment can be taken
* No email or automated text message is sent to anyone
* The business and user-account delete options are hidden
* The **Email** field on **My Profile** is read-only — that address is what links the sample account back to your real Jobsflow
* **Schedule a call**, the **Talk to Us** card, and every demo invitation (the **Explore a demo account** row on Home, the **Tour a demo** menu item, the empty-screen **Tour demo** cards) are hidden — those all belong to your real account

**Solution:** Tap **Return to my account** in the orange bar to go back to your real Jobsflow, where all of these work normally. See [Exploring a demo account](/help/getting-started/exploring-a-demo).

**The demo won't open — "The demo is temporarily unavailable"**

You tapped one of the demo invitations and instead of the sample business you got a short page reading *"The demo is temporarily unavailable — We couldn't open the demo right now. Please try again in a few minutes."*

The usual cause is timing: the demo rebuilds itself from scratch every night, and for the few minutes that takes it can't let anyone in. The other cause is opening a saved demo address directly — each trip into the demo uses a fresh, short-lived handoff, so a bookmarked demo link stops working soon after it was created.

**Solution:** Tap **Back to Jobsflow** to return to your own account, wait a couple of minutes, then open the demo again from the **Explore a demo account** row on Home or **Tour a demo** in the navigation menu. Enter it that way each time rather than from a bookmark. Nothing is wrong with your own account when this happens. If it still won't open after a few tries, [contact support](/help/support/contact-support). See [If the demo doesn't open](/help/getting-started/exploring-a-demo#if-the-demo-doesnt-open).

**Something I created in the demo is gone**

The demo is wiped and rebuilt from scratch every night, so customers, jobs, and notes you add there only last until the next refresh. This is expected — nothing you make in the demo is meant to be kept, and it never appears in your real account.

## General troubleshooting steps

**When something isn't working:**

1. **Refresh the page** - Many issues are resolved by refreshing (on mobile, pull down from the top to refresh)
2. **Check your internet** - Slow or unstable connection causes issues
3. **Try a different browser** - Browser-specific issues are common
4. **Log out and back in** - Resets your session
5. **Clear cache and cookies** - Removes corrupted data
6. **Check for updates** - Ensure your browser is up to date

**Still having issues?**

If these solutions don't help, see [Contact support](/help/support/contact-support) for assistance. When contacting support, include:

* What you were trying to do
* What happened instead
* Any error messages you saw
* Your browser and device type
* Screenshots if possible
