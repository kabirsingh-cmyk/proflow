# Creating jobs

> Create confirmed work with a multi-step wizard for customers, properties, and services

## What is a job?

A "job" in Jobsflow is confirmed work that's ready to schedule and perform. Jobs are created through a guided multi-step wizard that asks one question per screen:

* Who is it for? (customer)
* Where is it? (property)
* What are you doing? (service)
* What does it cost? (price, extra charges, discount)
* When should it be scheduled? (frequency, start date, crew, time of day)
* When should it be billed? (per visit or subscription)

The last screen shows everything back to you as a receipt so you can check it — and fix any line — before the job is created.

**Jobs vs Quotes and Assessments:** Jobs are for confirmed work where you're ready to start immediately. If you need customer approval first, create a Quote. If you need to visit the property to evaluate needs first, create an Assessment. See [Creating quotes and assessments](/help/customers/creating-quotes).

## When to use job creation

Use the job creation wizard when:

* **Confirmed work** - Customer has already agreed to the service and pricing
* **Quick setup** - You want to go from "new customer" to "scheduled appointment" in one flow
* **No approval needed** - Work doesn't require a formal quote or on-site assessment first
* **Standard services** - You know the pricing and scope upfront without needing a site visit

## How to create a job

**1. Step 1: Open the job creation wizard**

Tap **New Job** from the Quick Actions menu (the floating **+** button), or start from the customer you're scheduling for: open their page and tap the **+** button in the **Services** section header.

Starting from a customer or property pre-fills what Jobsflow already knows and skips those questions, making the process even faster.

The wizard opens over whatever page you were on, as a full-screen window titled **New Job**. Closing it with the **✕** leaves you exactly where you were and throws the answers away — nothing is saved until the last screen.

**2. Step 2: Choose what you're doing**

The first screen asks **What would you like to do?** — *Schedule work you've priced, visit the property first, or send a quote.*

![Intent step](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/01-intent-step.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=58102453d7ecc9f54a06dd4d7069493c)

* **Schedule a Job** — *I have a price and just need to schedule the work.* Continues in this wizard.
* **Visit the Property First** — *I need to see the property — or get photos from the customer — before pricing.* Opens the assessment flow instead.
* **Send a Quote** — *I'm ready to send the customer a quote for them to approve the work.* Opens the quote flow instead.

The two cards that leave this wizard carry a small "opens elsewhere" arrow, so you can tell at a glance which choice keeps you here. Tap **Schedule a Job** to carry on.

> [!NOTE]
>
> The last two cards only appear if your role can create assessments and quotes. See [Roles and permissions](/help/team/roles-and-permissions).

![Switching to a quote from the job wizard](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/16-quote-modal-over-intent.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=4b44e36b227b22c2740646526e80e7a4)

From here on, every screen shows a **Step N of M** label and a progress bar under the title, counting only the questions this run actually asks — so a job started from a property page reads *Step 1 of 5* rather than *Step 3 of 7*.

Every move between steps — tapping a row, **Next**, or **Back** — lands you at the top of the new screen, so you never arrive part-way down a long list after scrolling on the previous step.

**3. Step 3: Select or create customer**

Choose an existing customer or create a new one (skipped if you came from a customer page).

The customer step shows your full customer list in alphabetical order. The header is sticky as you scroll, so the **Back** button, **New customer** button, and search bar stay reachable.

![Customer step](https://mintcdn.com/lawnstarter/bDicRKIX2kJ6BLIw/images/proflow/gw1156/01-customer-list-mobile.png?fit=max&auto=format&n=bDicRKIX2kJ6BLIw&q=85&s=ae6efd277d76e6c7c07bed15d9d10948)

**To select an existing customer:**

1. Scroll through the **All Customers** list — more customers load automatically as you reach the bottom
2. Or type into the search box to filter by name, email, phone, or address
3. Tap the customer to select them

> [!NOTE]
>
> **Marketplace customers can't be picked here.** If you've [connected a marketplace account](/help/marketplace/connecting-accounts), those customers still appear in the list so you can see your whole book — but they're dimmed, show the marketplace's logo in place of the usual person icon, carry a lock icon on the right, and read *Managed by LawnStarter — not schedulable here* instead of their address. Tapping one shows *This customer is managed by LawnStarter and can't be scheduled here.* and the wizard stays put. Marketplace work reaches your schedule by claiming it in the marketplace app instead — see [Marketplace customers](/help/marketplace/marketplace-customers).

![The notice shown when you tap a marketplace-managed customer](https://mintcdn.com/lawnstarter/Nb13-X8Arr9tFKNI/images/proflow/gw2572/01-job-customer-step-managed-notice.png?fit=max&auto=format&n=Nb13-X8Arr9tFKNI&q=85&s=b1fd5227f8d57ab5fe9c8b12c16abb39)

**To create a new customer:**

1. Tap **+ New customer** in the top-right of the header
2. Fill in their information:
   * First Name (required)
   * Last Name (required)
   * Email (optional, but helpful for payment links)
   * Phone (optional, but helpful for notifications)
3. Tap **Add Customer**

   ![New customer form](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/10-new-customer-form.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=bfe14df93de9759cb3588fc9377cd6af)

   ![New customer filled](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-create/11-new-customer-filled.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=6c6d65d30c0bca10017851b7c041dcb5)

The wizard automatically moves to the next question after you select or create a customer. While the next question loads, the row you tapped stays shaded and a small spinner replaces its arrow, so you can see your tap registered — there's no need to tap again.

![Property step after selecting customer](https://mintcdn.com/lawnstarter/bDicRKIX2kJ6BLIw/images/proflow/gw1156/02-property-step-after-select.png?fit=max&auto=format&n=bDicRKIX2kJ6BLIw&q=85&s=f2308628575452c8eb1082d46bb578f4)

**4. Step 4: Select or create property**

Choose which property address the work is for, or create a new one (skipped if you came from a property page).

![Property step](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/04-property-step.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=325832d554ae2e400dd7022588d11981)

**To select an existing property:**

* Tap any of the customer's properties shown in the list — the row stays shaded with a small spinner while the next step loads

**To create a new property:**

1. Tap **New Property**
2. Fill in the address:
   * **Address Line 1** (required) — Start typing and address suggestions will appear. Pick one and the rest of the address fills itself in — see [Address suggestions as you type](/help/customers/properties-and-addresses#address-suggestions-as-you-type).
   * **Address Line 2** (optional) — Apartment, suite, or unit number
   * **City**, **State**, **Postcode**, **Country** — Filled in automatically when you select an address suggestion, or enter manually
3. Tap **Add Property**

   ![New property form](https://mintcdn.com/lawnstarter/oVF9Q2ywyvCNAsOy/images/proflow/job-create/08-new-property-form.png?fit=max&auto=format&n=oVF9Q2ywyvCNAsOy&q=85&s=8961ff4daee6a89360ee50e098408616)

   ![New property filled](https://mintcdn.com/lawnstarter/lVdBbt01RKfkTN4f/images/proflow/job-create/09-new-property-filled.png?fit=max&auto=format&n=lVdBbt01RKfkTN4f&q=85&s=1bffa926ae948cdf0d04f71876960096)

The property address is automatically geocoded for accurate mapping and route optimization.

**5. Step 5: Pick the service**

The wizard asks **What are you doing?** — *Pick one of your saved services or create a custom one.* Choosing here fills in the whole job for you, so the next screens are mostly confirmation.

![What are you doing? step on a phone](https://mintcdn.com/lawnstarter/IsB29PYbjYia5fzs/images/proflow/gw2549/01-service-step-430.png?fit=max&auto=format&n=IsB29PYbjYia5fzs&q=85&s=196b580c53275ebdc78e1277763baffd)

Each row from your [service catalog](/help/getting-started/service-catalog) shows:

* The service name
* How often the work happens and how it's billed — for example *Weekly · subscription billed monthly* or *One-time · per service*
* Pricing guidance where Jobsflow has a reference range for that kind of work — for example *Most pros charge $45–$55 per visit for a small lot.*

The service you've used most in the last 30 days sits at the top with a **Most used** badge, so the common case is one tap. Use **Search services...** at the top to find one by name or description.

Haven't booked anything yet? The list leads with your trade's main starter service instead — **Lawn Mowing - Weekly** for lawn care, **Pool Cleaning** for pool service, **Residential Cleaning - Biweekly** for residential cleaning, and so on.

![A residential cleaning account's first New Job, leading with Residential Cleaning - Biweekly](https://mintcdn.com/lawnstarter/rBj2ma0VcDztgJez/images/proflow/industry-templates/int-02-new-job-leads-with-residential-cleaning-biweekly.png?fit=max&auto=format&n=rBj2ma0VcDztgJez&q=85&s=ae840d707e1cc24e95fc615b5d5d1740)

If the service you pick has [set days of the week](/help/getting-started/service-catalog#set-days-of-the-week) — like **Office Cleaning - 2x per Week**, every Monday and Thursday — its card names them (*Every week on Mon & Thu*) and the job's schedule opens on those days.

Prefer to type this one out? Tap the **Custom service** row at the bottom — *Type the details yourself — nothing saved to your catalog.* Nothing is committed until you tap a row, so you can go **Back** without changing anything.

> [!NOTE]
>
> If your catalog is empty, the step shows **No service templates yet** — *You'll type this job's details yourself. Add services to your catalog to schedule faster next time.* — with an **Add services** link, and **Custom service** is the only way forward. Building a catalog first makes every future job faster — see [Managing your service catalog](/help/getting-started/service-catalog).

**6. Step 6: Set the price**

The next screen asks **What does it cost?** When you picked a saved service it adds *Prefilled from your saved service — confirm the price for this job.*

![What does it cost? step, prefilled from a saved service](https://mintcdn.com/lawnstarter/QmK6ecoJX42ODrsX/images/proflow/gw2550/pricing-prefilled-430.png?fit=max&auto=format&n=QmK6ecoJX42ODrsX&q=85&s=f03c5458c451543e5a0d461a3ea6d23a)

* **Service Name** (required) — What you're doing (e.g. "Weekly Pool Cleaning"), filled in from the service you picked
* **Description** (optional) — Details about what's included, also carried over
* **Price** (required) — What the customer pays per visit or per billing period. Pre-filled from the template's starting price as an editable starting point (blank on a custom service), with the *Most pros charge …* guidance underneath where Jobsflow has a reference range
* **Tax rate** (optional) — The tax percentage for this job, entered as a number (e.g. `8.25` for 8.25%). It **defaults to 0%** — leave it alone if you don't charge tax. *Jobsflow doesn't set or verify tax rates for you*, so confirm the correct rate for the service and the customer's location. Three decimal places are supported for precise local rates.
* **Industry** — Only asked for a custom service, and only if you've set up more than one trade. If you only do one trade, Jobsflow fills it in for you. See [Industries (trades)](/help/getting-started/industries).

If the name matches a job that already exists at this property, Jobsflow warns you — **Same name as a job already here** — *You already have a … here — give this one its own name.* It's a nudge, not a block: you can carry on with the same name if you mean to.

![The same-name nudge on the pricing step](https://mintcdn.com/lawnstarter/bDicRKIX2kJ6BLIw/images/proflow/gw2550/pricing-name-collision-nudge-430.png?fit=max&auto=format&n=bDicRKIX2kJ6BLIw&q=85&s=8db672449bb3f1920faa903b724784ea)

**Charges.** Under the price, **Add a charge** lets you add named extras that ride along with this job — a dump fee, a fuel surcharge, materials. Each charge is a name and a price; the trash button removes one.

![A charge added on the pricing step](https://mintcdn.com/lawnstarter/mVS7HnKAzoPiHkGR/images/proflow/gw2550/pricing-charge-added-430.png?fit=max&auto=format&n=mVS7HnKAzoPiHkGR&q=85&s=b17f7dee4dd4a6850476be6a28f1d251)

**Discount.** **Add discount** opens an amount field with a \**$/ %** toggle beside it, and shows what it works out to underneath — *Comes off this job:$10.00.* On a recurring job Jobsflow then asks *Apply this discount every time … is billed, or just once?* — choose **Every time** or **Just once**. The trash button removes the discount again.

![A charge and a discount on the pricing step](https://mintcdn.com/lawnstarter/0xCqlVaT7214d6n-/images/proflow/gw2550/pricing-charge-discount-question-430.png?fit=max&auto=format&n=0xCqlVaT7214d6n-&q=85&s=c99249bf442840cf125b4fa3f747fb7d)

**Checklists (custom service only).** A job made from a saved service gets that service's checklists automatically. A custom service has none, so its pricing step ends with a **Checklists** section — *A custom service starts with no checklist. Add one and every visit of this job carries it.*

![The Checklists section on a custom service](https://mintcdn.com/lawnstarter/0tc9JmM-v4stJvvt/images/proflow/job-create/ad-hoc-checklist-01-section-empty.png?fit=max&auto=format&n=0tc9JmM-v4stJvvt&q=85&s=6b60dd16b2a6fcbe9f84f2dd74927435)

Tap **Add a checklist** to open a picker of your own checklists and the Jobsflow checklists for the job's trade. Check the ones you want and tap **Done**.

![Picking a checklist for a custom service](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/ad-hoc-checklist-02-picker.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=c7a5e0d3d6f12364a6e60c30974fa534)

Each one you chose is listed with its question count; the trash button removes it.

![A checklist chosen on the pricing step](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/ad-hoc-checklist-03-chosen.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=8b36171aa25db48997659d9904d701f7)

The **Confirm** step lists them on a **Checklists** row, with an edit button that brings you back here. You can also add or remove checklists on the job later, from any of its visits — see [Adding a checklist to one job](/help/checklists/completing-checklists#adding-a-checklist-to-one-job).

![The Checklists row on the confirm step](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/ad-hoc-checklist-04-receipt.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=4531642150efb0a1c1d9475049d149e4)

> [!NOTE]
>
> The Checklists section is shown to Crew Chiefs and above. If you go back and pick a saved service instead of **Custom service**, the checklists you chose are dropped — the job uses the service's checklists.

Tap **Next** to carry on, or **Back** to change the service.

On an [on-demand job](/help/scheduling/on-demand-jobs), this step works differently: a catalog service skips it, and a custom service sees it as **Describe this job**, with no price. See [Using a custom service](/help/scheduling/on-demand-jobs#using-a-custom-service).

> [!NOTE]
>
> Every charge needs both a name and a price. Leave one half-filled and **Next** stops on the charge with *Give this charge a price* — fill it in, or remove the row with the trash button.

![A charge missing its price, flagged when tapping Next](https://mintcdn.com/lawnstarter/6OwRqtg29aP6vtie/images/proflow/gw2570/pricing-half-filled-charge-blocked-430.png?fit=max&auto=format&n=6OwRqtg29aP6vtie&q=85&s=84f186b581d89f26230488c6c58ce809)

**7. Step 7: Set the schedule**

**When should this job be scheduled?** — *Set the service frequency, start date, and crew assignment.*

![When should this job be scheduled? step](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-create/06b-schedule-step.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=33fd12b0d4066bce69b94306ccd7954d)

* **Service Frequency** — One-time, Weekly (every 7 days), Bi-weekly (every 14 days), Monthly (every 28 days), Every 2 months (every 56 days), Quarterly (every 90 days), Every 6 months (every 182 days), or **Custom**. Choosing **Custom** reveals a **Days between visits** box — type any number from 1 to 365 and a line underneath confirms the cadence, for example *Every 10 days*. Once on-demand jobs reach your account, the list also offers **On demand** for work with no fixed schedule, such as snow removal — see [On-demand jobs](/help/scheduling/on-demand-jobs)
  * If your account has chosen days, picking **Weekly** or **Bi-weekly** shows a row of day buttons labelled **On**, so you can book, say, every Monday and Thursday. **Custom** then offers **Repeat every** a number of **Days**, **Weeks** or **Months**, including monthly patterns like the 1st and 3rd Friday. See [Repeating on chosen days](/help/scheduling/repeating-on-chosen-days)
* **Start Date** — When the first visit happens
* **End Date** (recurring only) — When the recurring schedule should stop. *Leave blank for ongoing recurring service.* With chosen days, this becomes an **Ends** choice instead — **Never**, **On a date**, or **After** a number of visits

Tap the **Start Date** field to open a calendar:

* **On a phone**, the calendar slides up from the bottom. Tap a day, then tap **Confirm Date**, or **Cancel** to keep the date you had.
* **On a computer**, the calendar opens under the field. Tap a day and it fills in the field straight away and the calendar closes. There's no button to confirm.

  ![The calendar open on a phone, with Confirm Date](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/job-schedule-step/09-calendar-open-430.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=12c5019928b2015f9b6d08f08542c98f)

Dates always read month, day, year (for example *12 / 03 / 2026*), and times use AM and PM. This doesn't change with your browser's language.

The start date can't be earlier than today. If you pick a past day, Jobsflow explains: *Pick today or a later day — a job schedules work from today on. To bill work you've already done, open the customer's Billing History and tap Create invoice.* See [Ready to Invoice](/help/billing/customer-balances#ready-to-invoice) for billing work you've already done. The date is checked as soon as you change it: pick today or a later day and the red message goes away straight away, without tapping **Next**.

![A past start date explained under the field](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-schedule-step/t8-01-past-start-date-error-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=f6eecf178b122eb7d0480deebf44b991)

![The message gone once the date is fixed](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-schedule-step/t8-02-fixed-start-date-clears-error-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=c5444b60cf428d8413d5c3415fed18c4)

Dates can be up to January 17, 2038 — a later date shows *Pick a date on or before Jan 17, 2038.* under the field. A date that isn't a real day — for example a year typed with five digits — shows *Enter a real date.* until you fix it.

* **Crew** — Only asked if you have more than one crew. Tap the crew row and a sheet opens listing every crew with what its day would look like with this job on it; **Decide later** is the first choice. With a single crew, Jobsflow assigns it for you. See [Picking the crew](#picking-the-crew) below.

Under a dividing line, the same day timeline the rest of the app uses shows the chosen crew's other stops for that day, with a pulsing block for this job at the **Start Time** and **Duration (min)** you set. Jobsflow also suggests a start time under the fields — for example **Recommended: 8:50 AM**, *Fits around your other stops that day, drive time included.* Tap the suggestion to use it — or tap an empty half-hour on the timeline (or an hour label) to set **Start Time** to that time. See [Seeing the rest of the day while you pick a time](/help/scheduling/creating-appointments#seeing-the-rest-of-the-day-while-you-pick-a-time) for the full explanation.

![The crew's day and the recommended start time on the schedule step](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-schedule-step/01-single-crew-ready-430.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=7a4954bab77ce706a6cdab012d12e9dc)

![The pulsing block showing where this job lands in the day](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-schedule-step/02-single-crew-ready-timeblock-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=69a0e61cb0c2759ce361637e02877e4c)

![Start Time set by tapping the crew's day](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-schedule-step/08-start-time-from-grid-tap-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=8c340757ab12c1dab7b0ab28252b5d10)

If you choose **Decide later** instead of a crew, the timeline shows every crew's day side by side under the heading **Crew schedules for this day**, so you can still see where the work would fit. There's no recommendation without a crew — the line reads *Assign a crew to get a recommended start time.* and you pick the time yourself.

![Decide later showing every crew's day](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-schedule-step/03-decide-later-lanes-430.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=8635368cf477891c215db1e0340be6b8)

A crew with no recommendation shows *Not enough location data to recommend a time.* — usually because the property's address hasn't been placed on the map yet, or the crew has no starting or ending address saved. Set the time yourself; nothing else changes.

![No recommendation available for this crew](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-schedule-step/08-no-location-430.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=813fdfffe54faa46d3f16bb5210a15b3)

Every visit needs a start time. **Next** is always tappable, so if you haven't set one yet, tap it and Jobsflow tells you where the gap is: *The start time field is required.* appears under the **Start Time** field and the screen scrolls that field into view. Pick a time — or tap the recommendation — and the message clears; **Next** carries on.

![The start time flagged after tapping Next without one](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/job-schedule-step/09-next-without-time-inline-error-430.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=6194cb7546d3a3ffd9d77ee16afc4221)

**8. Step 8: Choose how it bills**

**When should this job be billed?** — *Decide if charges are tied to individual visits or a set recurring schedule.*

![When should this job be billed? step](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/06c-billing-step.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=67428b041d8a8f788e89e4855d2c0695)

* **Per visit** — *Invoice after each visit is completed.*
* **Subscription** — *Bill a flat rate on a regular schedule (e.g., monthly).* Choosing it reveals a **Billing interval**: Weekly, Monthly, Quarterly, Semi-annual, Annual, or **Custom**.

  ![Subscription billing with an interval chosen](https://mintcdn.com/lawnstarter/4oKjdpHBIzVK9b60/images/proflow/job-create/billing-step-subscription.png?fit=max&auto=format&n=4oKjdpHBIzVK9b60&q=85&s=fc21f1fb882d1fad4a096c6baff71bf5)

Pick **Custom** to bill every so many weeks or months. An **Every** row opens: type the number and tap **Weeks** or **Months** — for example *Every 4 weeks*. Weeks go from 1 to 52 and months from 1 to 12; any other number is refused with a note under the row.

![Custom billing set to every 4 weeks](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/billing-step-custom-every-4-weeks-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=460456f86bc8bce721b76e07130c46dd)

**A one-time job is always billed per visit.** If you chose **One-time** as the service frequency, this step offers **Per visit** only — even when the service you picked is normally a subscription. A subscription needs repeating visits to bill against. Go back and pick a repeating frequency, and the service's own subscription billing comes back.

There's no billing day to fill in. Jobsflow uses the day you create the job: a monthly subscription created on the 7th charges on the 7th of each month, a weekly one repeats on that weekday, an annual one on the same day each year, and a custom one every 4 weeks (or however many you chose) from the day you create it. Quarterly charges land on the 1st of each calendar quarter (January, April, July, October) and semi-annual charges on the 1st of January and July. Whatever the interval, the first charge is added as soon as the job is created.

See [Understanding billing types](/help/billing/one-time-vs-subscription) for the full comparison.

**9. Step 9: Check the receipt and create the job**

The last screen is **Confirm and create job** — everything you answered, on five rows:

![The confirm receipt](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/confirm/01-cold-receipt.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=05daf1e0193028b890984ade9f845305)

* **For** — the customer and the property address
* **Service** — the name and description
* **Pricing** — the price, tax rate, any charges and any discount
* **Schedule** — the cadence and first visit, plus the crew (or *No crew assigned yet*)
* **Billing** — per visit or subscription, and what the customer is billed

**A subscription job explains how it bills.** Under the receipt, a **How this plan bills** note spells out the amount and the billing day, that the first charge is added as soon as you create the job, and that nothing reaches the customer until you send it — for example *$1,100.00 every month, on the 29th (or the last day of a shorter month). **The first charge ($1,100.00) is added now.*\* Nothing goes to the customer until you send it.\* A taxed plan reads *plus tax* after the amount.

![How this plan bills on the confirm step](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-create/confirm-step-how-this-plan-bills.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=f6f0ed19ac8e536f1d16fe949c8ae88f)

**A one-time job drops the schedule from a stock service's name.** Some ready-made services carry how often they repeat in their name — **Lawn Mowing - Weekly**, **Monthly Bin Cleaning**. Make a **One-time** job from one and the receipt, the job and the customer's invoice read just **Lawn Mowing** or **Bin Cleaning**, with the "every week" words taken out of the description too. Your saved service keeps its name, a repeating job keeps the full name, and a service you've renamed yourself always keeps your words.

![A one-time job made from Lawn Mowing - Weekly reads Lawn Mowing on the receipt](https://mintcdn.com/lawnstarter/bDicRKIX2kJ6BLIw/images/proflow/gw3993/01-one-time-confirm-step-430.png?fit=max&auto=format&n=bDicRKIX2kJ6BLIw&q=85&s=7daa0325e9057e3cda4757a4ac626b6b)

A recurring job's **Schedule** row spells the whole cadence out — *Every Thursday · first visit Sep 10 at 9:15 AM.* A job on chosen days reads them, for example *Every week on Mon & Thu · first visit Nov 2 at 8:00 AM.*, and a per-visit job adds a rough count to the **Billing** row — *about 9 visits a month*.

![The receipt for a recurring job](https://mintcdn.com/lawnstarter/bDicRKIX2kJ6BLIw/images/proflow/gw1497/02-confirm-step-recurring-430.png?fit=max&auto=format&n=bDicRKIX2kJ6BLIw&q=85&s=ee3f67fcf4308153554e80938a8bb5ce)

Each row has a pencil button. Tap it and the wizard reopens that question with your answers intact — its **Next** button reads **Done** and brings you straight back to the receipt, so a correction never means walking the whole wizard again.

![Editing pricing from the receipt — Next reads Done](https://mintcdn.com/lawnstarter/4PTmMZr_HauUvIDT/images/proflow/job-create/confirm/02-edit-pricing-reads-done.png?fit=max&auto=format&n=4PTmMZr_HauUvIDT&q=85&s=5d5285277366a745f2f3117fed9b2a1f)

Tap **Confirm and create job** to save everything. If an answer is still missing, Jobsflow lists what needs another look at the top of the screen instead of creating the job.

**One tap is enough.** While the job is being written the button shows a spinner and stops accepting taps, so a double tap on a slow connection can't create the same job twice. Tapping **Done** on the next screen behaves the same way while the job's page loads.

**10. Step 10: Job created**

The **Job created** screen confirms what was written — the service name, the customer and address, the schedule sentence for the first booked visit, and what the customer is billed.

![Job created, with the booked text offer](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-create/created/01-created-with-booked-sheet.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=ac6e64793ec727ca4f5de9d97bdb6eb3)

On a subscription job the same **How this plan bills** note appears here too, so you can see the first charge was just added. It waits in the customer's **Ready to Invoice** until you put it on an invoice.

![How this plan bills on the Job created screen](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-create/created-how-this-plan-bills.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=3ae6afc6145855119c904388759942fe)

If the customer has a phone number, Jobsflow offers to tell them: **Tell \[name] it's booked?** — *We drafted this. Send when you're ready.* The message is written for you (*"Hi David, you're booked for Thu, Sep 10. See you then."*) and you choose **Send text** (or **Send SMS**), **Copy**, or **Not now**. Nothing is sent unless you tap send. See [Texting your customers](/help/customers/texting-customers).

From here:

* **Add another service for this visit** — see below
* **Done** — takes you to the job's page, where you can see its visits, notes and billing

> [!WARNING]
>
> Occasionally Jobsflow creates the job but can't book a visit for it yet. You'll see **Job created without a visit** — *The job was created, but no visit could be scheduled yet — you can schedule one from the job's page.* The job is safe; open it and schedule a visit by hand.

## Picking the crew

The **Crew** question only appears when you have more than one crew — with a single crew Jobsflow assigns it for you and doesn't ask.

It's a row you tap rather than a dropdown, because each crew comes with a line about its day.

![The crew row on the schedule step](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-schedule-step/07-crew-row-button-430.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=502c978356f6fc32a5f554651a8361df)

Tapping it opens a sheet listing **Decide later** and then every crew you're allowed to schedule for. Each crew row shows its colour dot, its name, and what its day looks like **with this job added** — for example *"6 jobs · finishes 4:40 PM"*, or *"9 jobs · finishes 5:20 PM — 20 min over working hours"* when it would push the crew past its [end time](/help/getting-started/adding-crews#working-hours). The lines take a moment to work out; a small spinner sits at the top of the sheet until they land, and you can tap a crew before they do.

![The crew sheet with each crew's load line](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/job-schedule-step/09-crew-sheet-load-lines-430.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=514a049e2e79042fe46e3cb68d95aa91)

Tap a crew and the sheet closes — the row now names that crew and keeps its load line, so you can see what you just committed the day to.

![The crew row after picking a crew](https://mintcdn.com/lawnstarter/8Gfql_B5oOoClvMu/images/proflow/job-schedule-step/10-crew-picked-with-line-430.png?fit=max&auto=format&n=8Gfql_B5oOoClvMu&q=85&s=5e5384f4abe497a2e026a52809106792)

Choose **Decide later** if you'd rather staff the job afterwards. The visits are created without a crew and show up in [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew).

> [!NOTE]
>
> If the crew you picked doesn't work the day you picked, Jobsflow asks once before booking — *"Tuesday isn't a working day for this crew. Schedule it anyway?"* See [Scheduling on a day the crew doesn't work](/help/getting-started/adding-crews#scheduling-on-a-day-the-crew-doesnt-work).
>
> ![The off-day question on the schedule step](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-schedule-step/10-off-day-ask-430.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=db3f7c4b917292f3b6d4b5970cfc3f7d)

## Adding a second service to the same visit

Doing two things at one stop — a mow and a hedge trim — is one visit with two services. On the **Job created** screen, tap **Add another service for this visit** and the wizard reopens at **What are you doing?** with a banner: *Adding another service to **David's visit on Sep 19** — the date and crew carry over.*

![Adding another service to the same visit](https://mintcdn.com/lawnstarter/mVS7HnKAzoPiHkGR/images/proflow/gw2549/02-service-step-add-another-430.png?fit=max&auto=format&n=mVS7HnKAzoPiHkGR&q=85&s=727ebc298435928c0b2bd9ba4b7ac2f0)

The customer, property, date and crew stay as they are. Everything that describes the *service* starts fresh — the template, name, price, tax, charges, discount, billing, frequency, visit length and start time — so the second service gets its own answers instead of inheriting the first one's money.

![The schedule step when adding a service after the first visit](https://mintcdn.com/lawnstarter/QgZp-sesM3lbjkRz/images/proflow/job-create/created/04-add-another-schedule-after-first-visit.png?fit=max&auto=format&n=QgZp-sesM3lbjkRz&q=85&s=c383826c1ee8a1941baa06697569c32a)

## Moving between questions

* **Next** saves the current screen's answers and moves on; **Back** returns to the previous question with everything intact.
* **Next** is never greyed out. If something on the screen is missing or doesn't add up, tapping **Next** tells you which field needs attention — a short message appears under it and the screen scrolls to it — and **Next** stays ready for another try once you've fixed it.
* Each screen opens **at the top**, whether you came forward, tapped **Back**, or jumped in from the receipt's pencil button — so you never land part-way down a long list left over from the previous screen.
* The **✕** in the top corner closes the wizard and discards the answers, until the job is created. On the **Job created** screen the job already exists, so **✕** goes where **Done** goes: the job's page.

Say you scroll a long service list to reach the one you want:

![Scrolled to the bottom of a long service list](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-wizard-scroll-to-top/01-service-step-scrolled.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=6d7cb4113bfba880980e6ac512cba72e)

Tapping it opens **What does it cost?** at the top of the screen, with the service name in view — not part-way down where you left the list:

![The pricing question opening at the top](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-wizard-scroll-to-top/02-pricing-step-at-top.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=c3143ab2cefc42fb421f6c95da4d3165)

**Back** works the same way. Scroll the pricing screen down to reach **Back**:

![The pricing question scrolled down to the Back button](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-wizard-scroll-to-top/03-pricing-step-scrolled.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=a56388017c0881a48b3ae53b2ea7cf01)

…and the service list comes back at its top, rather than at the depth the pricing screen was left at:

![Back reopening the service question at the top](https://mintcdn.com/lawnstarter/sQprR_DM-aAXX1xl/images/proflow/job-wizard-scroll-to-top/04-service-step-back-at-top.png?fit=max&auto=format&n=sQprR_DM-aAXX1xl&q=85&s=c0c9a839bc7d9e66c9defbdabb385014)

## Quick job creation shortcuts

The wizard skips questions automatically when you already have context:

**From a customer page:**
Tap the **+** button in the **Services** section header on a customer's page and the wizard opens with that customer already filled in — the customer question is skipped and you go straight to picking the property.

![The + button beside the Services section on the customer page](https://mintcdn.com/lawnstarter/ADUdjomoT8L8-zwL/images/proflow/customer-detail-schedule/01-schedule-button.png?fit=max&auto=format&n=ADUdjomoT8L8-zwL&q=85&s=886af16a03b0e68fc14b6db37757e5bb)

![The job wizard opening with the customer pre-filled](https://mintcdn.com/lawnstarter/-OZsCyP1-bqsc6jw/images/proflow/customer-detail-schedule/02-job-modal-service-step.png?fit=max&auto=format&n=-OZsCyP1-bqsc6jw&q=85&s=3ff6dbd6e7ce4872ef92aa0fde302c36)

Starting **New Job** from the Quick Actions **+** button instead opens the wizard with nothing pre-filled, so you pick the customer and property yourself.

> [!NOTE]
>
> The **+** doesn't appear on [marketplace](/help/marketplace/marketplace-customers) or [archived](/help/customers/archiving-customers) customers — their work isn't scheduled in Jobsflow.

## Billing type options

When creating a job, you'll choose how the customer is billed:

### Per visit billing

* Customer is charged each time a visit is completed
* Best for one-time jobs or pay-per-visit arrangements
* Billing line items are created automatically after a visit is completed

### Subscription billing

* Customer pays a flat rate on a schedule (weekly, monthly, quarterly, semi-annual, annual, or every so many weeks or months)
* Best for recurring flat-rate plans
* Choose the billing interval — the billing day is set automatically from the date you create the job
* The first charge is added as soon as you create the job and waits in the customer's **Ready to Invoice**; after that, charges are created **automatically** on each billing day — the job's page shows the next and last charge

See [Per-Service vs Subscription billing](/help/billing/one-time-vs-subscription) for a detailed comparison.

## What happens after creating a job

After you tap **Confirm and create job**, Jobsflow automatically:

1. **Creates the customer** (if new) - Adds them to your customer list with all contact information
2. **Creates the property** (if new) - Links it to the customer with the full address
3. **Geocodes the property** - Places it on the map for accurate route planning and directions
4. **Creates the job** - Sets it up as active work with all pricing and billing details
5. **Syncs with Stripe** (if connected) - Creates the customer in Stripe for payment processing
6. **Schedules the visits** - Creates the visit on your start date and, for recurring services, pre-schedules the whole future chain through the end date (or one year out if you left it blank)
7. **Optimizes routes** (if enabled and a crew is assigned) - Automatically reorders the crew's visits for efficiency

Visits take their time of day, length and crew from the job, so the whole chain matches what you set on the schedule question. See [How recurring visits are scheduled](/help/scheduling/future-visits) to learn how the visit chain works.

If you chose **Decide later** for the crew, the new visits have no crew yet. Assign crews from the visit's page, the [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew) list, or the calendar — and you can apply a crew to every future visit at once.

Tapping **Done** takes you to the job's page, where you can:

* View all job details and visits
* Assign crews and adjust the schedule
* Add notes or photos
* Complete visits and add service records
* Send the customer their invoice

## Choosing between Jobs, Quotes, and Assessments

**Create a Job when:**

* Work is confirmed and doesn't need approval
* You know the pricing and scope
* Customer has already agreed to the service
* You're ready to schedule and start immediately

**Create a Quote when:**

* You can quote without visiting the property first
* Work needs customer approval before starting
* You want a formal acceptance workflow
* See [Creating quotes and assessments](/help/customers/creating-quotes)

**Create an Assessment when:**

* You need to visit the property before providing accurate pricing
* The scope is uncertain and needs evaluation
* You'll create a quote after the site visit
* See [Creating quotes and assessments](/help/customers/creating-quotes)

> [!NOTE]
>
> The workflow: Assessment → Quote → Job. But if work is already confirmed, skip straight to Job creation.

## Next steps

After creating jobs:

* [View your schedule](/help/scheduling/weekly-schedule) to see all appointments
* [Optimize routes](/help/routes/optimizing-routes) for efficient daily schedules
* [Complete appointments](/help/routes/completing-jobs) and track service records
* [Send invoices](/help/billing/sending-payment-links) to collect payment
