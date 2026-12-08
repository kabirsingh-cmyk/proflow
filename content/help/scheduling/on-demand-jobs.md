# On-demand jobs

> Set up jobs with no fixed schedule, like snow removal or callbacks, and add visits only when the work is needed

# On-demand jobs

Some work doesn't happen on a calendar. You plow after it snows, or you go out when a customer calls. An **On demand** job is made for this kind of work. It has a Start Date and an optional End Date, but Jobsflow doesn't book any visits by itself. You add a visit when the job needs one, either one at a time or many at once with [Dispatch](/help/scheduling/dispatch).

> [!NOTE]
>
> On-demand jobs and Dispatch are rolling out gradually. If you don't see **On demand** in the Service Frequency list yet, it hasn't reached your account.

## Creating an on-demand job

**1. Start a new job**

Tap the **+** button and choose **New Job**, then pick the customer, property and service as usual. See [Creating jobs](/help/getting-started/creating-jobs).

**2. Pick On demand**

On the **When should this job be scheduled?** step, open **Service Frequency** and choose **On demand**. The helper reads *"No set schedule. Visits are created on demand when requested or dispatched."*

The step now asks only for a **Start Date**, an optional **End Date** and the crew. There's no visit day, start time or length, because no visit is booked yet. With no End Date, the job stays open until you cancel it.

The **Start Date** is filled in with tomorrow. A line under the field says which day you've picked, in words: **Starts today.**, **Starts tomorrow.** or a date such as **Starts Mon, Nov 9.** Check it before you go on, because a billing plan starts on that day.

![Choosing On demand on the Schedule step](https://mintcdn.com/lawnstarter/8CceGF1FfXBvl1AQ/images/proflow/on-demand/01-schedule-step-on-demand-430.png?fit=max&auto=format&n=8CceGF1FfXBvl1AQ&q=85&s=f516a24a03bc4912eac6783f584eab2b)

**3. Choose how to bill it**

On-demand jobs skip the usual Pricing step and go straight to billing. See [Billing an on-demand job](#billing-an-on-demand-job) below.

**4. Confirm and create**

Review the summary and tap **Create**. The job is saved with no visits, and its page reads **On demand**.

![An on-demand job created](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand/02-created-on-demand-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=60686b044a998514cfec1ad0d0ee763c)

![The job page reads On demand](https://mintcdn.com/lawnstarter/TRymZNiEwAH4c4Qh/images/proflow/on-demand/03-job-page-on-demand-430.png?fit=max&auto=format&n=TRymZNiEwAH4c4Qh&q=85&s=2e13c009ccb18da2b0ded1e44ed572a0)

You can also switch an existing job to On demand from **Change Schedule** on the job page. Its existing visits are kept.

### Using a custom service

If you pick **Custom service** instead of a service from your catalog, Jobsflow still needs a name for the job. When the job is already set to On demand (for example, when you start it from the [Dispatch](/help/scheduling/dispatch) explainer), the step after the service reads **Describe this job**. It asks for:

* **Service Name** (required), such as "Roof raking"
* **Description** (optional)
* **Industry**, if you work in more than one trade
* **Checklists**, if you want every visit of this job to carry one

There's no price on this step. You set what the customer pays on the billing steps that follow.

![Describe this job for a custom on-demand service](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/on-demand/04-custom-on-demand-describe-this-job-430.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=f8b5814f289f25b2ebabcbc4518ab01c)

Tap **Next** to go on to the Schedule step, where **Service Frequency** is already **On demand**, then choose how to bill the job. The confirmation shows the name and description you typed on its **Service** row.

![The confirmation for a custom on-demand job](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand/05-custom-on-demand-confirm-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=6b94f18f928d5eb530cbddd5d63a744a)

Tap **Confirm and create job** to save it.

![The custom on-demand job created](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand/06-custom-on-demand-created-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=5e32405c091993b139e05c6dc009cf1d)

A job made from a catalog service skips **Describe this job**, because its name comes from the service.

#### Changing a custom on-demand job before you create it

You can also start a custom job the usual way — fill in **What does it cost?** with a name and price — and then set **Service Frequency** to **On demand** on the Schedule step. Either way, once a custom job is On demand, the confirmation sends you back to **Describe this job** to change it:

* Tap **Edit** on the **Service** row to change the name or description.
* Tap **Edit** on the **Pricing** row — it opens **Describe this job** too, because an on-demand job's price lives on its billing.
* Tap **Edit** on the **Checklists** row to add or remove a checklist.

Everything you typed is still there. Make your change and tap **Next** to go straight back to the confirmation.

![Editing the Service row opens Describe this job](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/on-demand/09-custom-on-demand-edit-service-describe-this-job-430.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=0a000ea44ce1e4a820e009f77876e1be)

![The confirmation shows the new name](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand/10-custom-on-demand-edited-service-confirm-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=b92c6e5e8e4ccbe1b43b1c4ff12fb01c)

![Editing the Pricing row opens Describe this job](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/on-demand/07-custom-on-demand-edit-pricing-describe-this-job-430.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=39ef8e756189a60a0edb05cc406fbd5b)

![Editing the Checklists row opens Describe this job](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand/11-custom-on-demand-edit-checklists-describe-this-job-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=c4ab1f167fbc942fc85ca140dad8af5c)

To change what the customer pays, tap **Edit** on the **Billing** row. A job made from a catalog service works differently: its **Service** row lets you pick a different service, and its **Pricing** row opens the billing summary.

## Billing an on-demand job

The first billing question is **How do you want to bill this job?**

* **By the visit** — bill the customer after each completed visit. Best for per-push snow removal, callbacks or as-needed jobs.
* **Fixed rate or recurring plan** — bill a set amount on a regular schedule, such as monthly or seasonally. Best for seasonal contracts and maintenance plans. You then pick how often it bills.

Where season contracts have reached your account, a plan then asks **How is this plan structured?**: **Ongoing recurring** for a plan with no fixed end, or **Fixed term total** for one price over a set timeframe. See [Season contracts](/help/scheduling/contracts).

![How do you want to bill this job?](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-billing/01-how-to-bill-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=49b7a89c501d71b3eb7ad4602a5f8a69)

Next comes **What does this customer pay?** Fill in the price and tax rate. You can also add a charge or a discount. The **Total (with tax)** updates as you type.

![What does this customer pay?](https://mintcdn.com/lawnstarter/qaBpNsTeTuoNuSuf/images/proflow/on-demand-billing/02-summary-by-the-visit-430.png?fit=max&auto=format&n=qaBpNsTeTuoNuSuf&q=85&s=3e72b509f58e9476c12198fbae585654)

If the service already has its billing set up in your [service catalog](/help/getting-started/service-catalog#setting-up-billing-for-an-on-demand-service), this summary opens filled in. Tap **Edit billing** to change it for this job only.

A few things to know:

* **The price can be left blank.** The job shows **No price yet**. A visit on an unpriced by-the-visit job doesn't add a charge, but any other charges on the job still bill.
* **A discount applies once**, to the first invoice, and can't be more than that invoice.
* **Fix anything marked.** If you tap Next with a problem, the field is marked and the footer tells you how many fields need fixing.

![Fields that need fixing](https://mintcdn.com/lawnstarter/ud1M8JrC8B3P_D7g/images/proflow/on-demand-billing/03-summary-next-check-430.png?fit=max&auto=format&n=ud1M8JrC8B3P_D7g&q=85&s=fde49311f8d1ffcf010af8b3895f77f0)

### Per-visit charge on a plan

A recurring plan can also add a fixed amount for each completed visit, for example "$125.00/month + $60.00 per visit". The field's note reads *Added to the invoice each time a visit is completed. For example, $125/month plus $60 per visit.* — the same note on the job's billing, the job's **Edit pricing** page and a quote line. The per-visit charge must be more than \$0. The job's total then reads **Total (subscription only)**, because per-visit charges are added and taxed on each invoice.

### When a plan bills

An on-demand plan bills from its first charge day through its End Date, and only while the job is open:

* If the Start Date is later than today, the first charge is on the Start Date. Otherwise it's the day you create the job.
* Later charges repeat from that first day, for example on the 1st of each month.
* The last charge is on or before the End Date.

For example, a plan sold on Oct 20 with a Start Date of Nov 1 and an End Date of Mar 15 bills on Nov 1, then on the 1st of each month, and last on Mar 1.

The **How this plan bills** note on the confirmation and the **Job created** screen says when the first charge is added. When the Start Date is later than today, it names that day, for example *"The first charge (\$125.00) is added on Nov 15."* Otherwise it says the charge is added now.

### Saving the billing to the service

If the service has no billing setup yet, the confirmation offers **Save this as \[service]'s billing for new jobs**. It starts checked. Leave it on and the next on-demand job for that service starts with the same billing. You need permission to edit services to see this box.

![Save the billing to the service](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-billing/04-confirm-save-to-service-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=b31d41115946a5c317e6b699b2d21a92)

## Snow Removal details

When an on-demand job uses a **Snow Removal** service, it carries two extra details:

* **Trigger depth** — how many inches of snow it takes before you go out. It fills in from the service's default, and you can change it on the confirmation (where it reads, for example, *2 in*) or later through **Change Schedule**. [Dispatch](/help/scheduling/dispatch) uses it to leave out jobs that aren't due yet.
* **Area treated** — the size of the area in square feet, under **Visit defaults** on the job page.
* **Default materials** — where the [material library](/help/getting-started/material-library#default-materials-on-a-snow-removal-job-or-service) has reached your account, **Visit defaults** also lists the materials and amounts the job normally takes, such as *Rock salt (50 lb bag), 2 bags*. A new job starts with its service's default materials; tap **Edit** on the card to change them.

![Snow fields not set yet](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-job-page/04-snow-fields-not-set-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=02468f6a9aca87f72b7d5871b8c24973)

![Snow fields set](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-job-page/05-snow-fields-set-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=6954bf2004485972439e02588e95f425)

## The job page

An on-demand job's page shows its price in words, such as "$75.00 per visit", "$125.00/month" or "$125.00/month + $60.00 per visit".

![The two-part price on the job page](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-job-page/03-two-part-price-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=9007a3ff8b56867de198babc76e2b399)

Wherever Jobsflow names how an on-demand job is billed, it uses the same words you picked when you set it up: **By the visit**, or **Ongoing recurring** followed by how often it bills, such as *Ongoing recurring · Monthly*. You see these words on the job's **Service plan** section, on the visit's **Details** tab, on the visit cards in your schedule and on the **Edit pricing** page.

On a plan with no per-visit charge, Service details offers **Add a per-visit charge**. It opens Change Pricing with the charge field ready. Use **Remove charge** to take it off again.

![Add a per-visit charge](https://mintcdn.com/lawnstarter/KI_-zNoSjZYjqLap/images/proflow/on-demand-job-page/01-subscription-offers-a-charge-430.png?fit=max&auto=format&n=KI_-zNoSjZYjqLap&q=85&s=a11f6dba9314214dccf90fc63a4c3a9e)

![A \$0 charge is refused](https://mintcdn.com/lawnstarter/ZYCkBOBPA8xSjJqG/images/proflow/on-demand-job-page/02-zero-charge-refused-430.png?fit=max&auto=format&n=ZYCkBOBPA8xSjJqG&q=85&s=dc0fceba7a4e867509598c7d6d83af18)

A later price or charge only applies to visits completed after you change it.

## Adding visits

An on-demand job never books visits by itself. To add one:

* Use **Schedule a visit** on the job page for a single visit, or
* Use [Dispatch](/help/scheduling/dispatch) to add a visit to many jobs at once.

Visits added through Dispatch have no set time. They read **Anytime** on the visit page, the day view and the week view, and they sit at the top of the day. If you set a time on one, it stops being Anytime.

## When the End Date passes

An on-demand job closes by itself after its End Date ends in your business's time zone. When it closes:

* It reads **Completed** and stops billing.
* Visits booked after the End Date that nobody has started are cancelled.
* Visits on or before the End Date, and any visit someone already worked on, are kept.

![An ended job](https://mintcdn.com/lawnstarter/bKQBaBqTYpXJT8vI/images/proflow/gw3409-reopen-at-end-date/01-ended-job.png?fit=max&auto=format&n=bKQBaBqTYpXJT8vI&q=85&s=70d5237f58788802ccb6b9b350f77b34)

### Reopening an ended job

You can reopen a job that closed at its End Date. It continues the same plan: no new first charge, and the Start Date and billing day stay the same. Billing days that passed while the job was closed aren't charged.

* **Set a later End Date** through Change Schedule. Pick today or a later date, or clear it.

  ![Setting a later End Date](https://mintcdn.com/lawnstarter/vExG7oSl87fO-bCr/images/proflow/gw3409-reopen-at-end-date/02-later-end-date.png?fit=max&auto=format&n=vExG7oSl87fO-bCr&q=85&s=3929c1164fcf97a51748c20296670588)

  ![The job reopened](https://mintcdn.com/lawnstarter/bKQBaBqTYpXJT8vI/images/proflow/gw3409-reopen-at-end-date/03-reopened.png?fit=max&auto=format&n=bKQBaBqTYpXJT8vI&q=85&s=7df540f3c8e4d8560a1832d702f33507)

* **Schedule a visit.** The sheet tells you *"Scheduling this visit reopens the job until \[day]"* and what it will cost. The visit's day becomes the new End Date when it's later.

  ![The reopen sheet](https://mintcdn.com/lawnstarter/TrB9JU0RSaaR0S6K/images/proflow/closed-jobs/06-reopen-sheet.png?fit=max&auto=format&n=TrB9JU0RSaaR0S6K&q=85&s=d1180d1d9bdc813d94a25e3e7515f734)

* **Extend the season** for many ended jobs at once from Dispatch. See [Ended jobs](/help/scheduling/dispatch#ended-jobs-and-extend-the-season).

## Duplicating a job for next season

A job that closed at its End Date leads with **Duplicate job**, with **Schedule a visit** below it. **Duplicate job** is also in the job's **⋯** menu, next to **Cancel job**.

![A closed job leads with Duplicate job](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/01-closed-job-leads-with-duplicate.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=6bee86ab4cc1f6740f9c971d979213a0)

![The closed job's More menu](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/02-closed-job-more.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=dc0bf822af4c9c61de2ce0d0e64843a3)

Duplicate job opens the New Job confirmation filled in from the old job: customer, property, service, billing, price, per-visit charge, tax, frequency, trigger depth, area treated, crew and visit time. Both dates move one year forward, and the **Schedule** row reads *"Dates moved forward one year from the earlier job."* Charges, discounts and visits are never copied.

* If the Start Date a year on has already passed, the copy starts **today** instead and keeps the moved End Date. The **Schedule** row adds *"Start Date set to today."*

  ![A duplicate starting today](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/06-duplicate-start-date-set-to-today.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=4d3b8898c715f749c41c1b0050957151)
* If the End Date a year on has already passed too, or the earlier job had no End Date, neither date is filled in and you pick the Start Date yourself.

![The duplicate confirmation](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/03-duplicate-confirmation.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=ed2330d70ad5a7cafe61da6cb61feea4)

Once the copy is created, the old job's button reads **View the new job**.

![View the new job](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/05-closed-job-view-the-new-job.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=127de95f8c1339dcbb6d37c635bb73ea)

### If another job overlaps

If the same customer already has an active job for the same service at that property, and the dates overlap, the confirmation asks what to do before you create the new one:

* **End the earlier job** the day before the new one starts (the default), or
* **Keep both running**.

![Choosing what to do with an overlapping job](https://mintcdn.com/lawnstarter/Sx0bUpnMUURm8pf8/images/proflow/closed-jobs/04-duplicate-overlap-block.png?fit=max&auto=format&n=Sx0bUpnMUURm8pf8&q=85&s=ae330d1812ff16416f9d825bb2f49bfb)

This check also appears in New Job when you create an overlapping job.

## Related pages

* [Dispatch](/help/scheduling/dispatch)
* [Season contracts](/help/scheduling/contracts)
* [Creating jobs](/help/getting-started/creating-jobs)
* [Service catalog](/help/getting-started/service-catalog)
* [One-time vs subscription billing](/help/billing/one-time-vs-subscription)
