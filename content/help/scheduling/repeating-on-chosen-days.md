# Repeating on chosen days

> Schedule a job on set days of the week or month — Mondays and Thursdays, every other week, or the 1st and 3rd Friday — and stop it after a number of visits

# Repeating on chosen days

Some customers want more than "every 7 days". A pool might need cleaning every Monday **and** Thursday. A lawn might be mowed every other week on Wednesday. A monthly inspection might fall on the 1st and 3rd Friday. Jobsflow lets you pick those exact days, and every visit is booked on them.

You can choose days in four places:

* the **New Job** wizard (the **When should this job be scheduled?** step)
* the **Change Schedule** window on an existing job
* a quote's service editor
* a service template in your catalog, so every new job from it starts on those days (see [Set days of the week](/help/getting-started/service-catalog#set-days-of-the-week))

> [!NOTE]
>
> Choosing days is rolling out to accounts a few at a time. If you don't see a row of day buttons labelled **On** under **Service Frequency**, your account doesn't have it yet. You can still use the presets and **Custom** with a number of days, as described in [Custom frequencies](/help/customers/managing-services#custom-frequencies).

## Picking days of the week

Pick **Weekly** or **Bi-weekly** under **Service Frequency**. A row of seven day buttons labelled **On** appears, Sunday to Saturday. Jobsflow checks the start date's weekday for you. Tap any other day to add it, and tap a checked day to remove it.

![Weekly on Monday and Thursday in the New Job wizard](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/01-mon-and-thu-schedule-step-430.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=aef40fca7db9de95c26b07005fd18a61)

Under the days you'll see:

* **Which days the crew works** — for example *My Crew works Mon, Tue, Wed, Fri.*
* **A summary in plain words** — for example *Every week on Mon & Thu*
* **The next four visit dates** — for example *Next: Mon Nov 2 · Thu Nov 5 · Mon Nov 9 · Thu Nov 12*

Uncheck every day and Jobsflow shows *Pick at least one day.* A schedule needs at least one day.

### Every few weeks

To repeat every 3 weeks, every 4 weeks and so on, pick **Custom**. A **Repeat every** box appears next to **Days**, **Weeks** and **Months**. Choose **Weeks**, type the number (up to 12) and check your days.

**Repeat every** goes up to 12 for **Weeks** and **Months**. **Days** takes any number from 1 to 365, so *every 45 days* still works. A number out of range shows *Pick a number from 1 to 12.* (or *1 to 365* for days) next to the box.

When you switch from a preset to **Custom**, the box starts on the gap you already had. **Weekly** and **Bi-weekly** open as 1 or 2 **Weeks**. Any other preset opens in **Days** with the same number. For example, **Monthly** opens as *28* **Days**, and the summary reads *Every 28 days*. Switch to **Months** yourself if you want visits on set days of the month.

The week holding your **Start Date** is week 1. For example, *every 2 weeks on Mon & Wed* starting Monday, Nov 16 books Nov 16 and Nov 18, skips the next week, then books Nov 30 and Dec 2.

## Picking days of the month

Pick **Custom**, then **Months** next to **Repeat every**. Type how many months apart the visits are (1 for every month, up to 12). Then choose how the days are set:

* **Day of the month** — a date, from the **1st** to the **28th**, or **Last day**. Example: the 1st and the 15th.
* **Day of the week** — a position and a weekday: **1st**, **2nd**, **3rd**, **4th** or **Last**, then Monday to Sunday. Example: the 1st and 3rd Friday.

Each day is its own row. Tap **Add another day** for a second row (up to four), and the **✕** on a row to remove it.

![Every month on the 1st and 3rd Friday](https://mintcdn.com/lawnstarter/_Kx8gAioDVVGsSRN/images/proflow/custom-recurrence/06-first-and-third-friday-430.png?fit=max&auto=format&n=_Kx8gAioDVVGsSRN&q=85&s=f32400495c23037d3f6aec970a870c27)

> [!NOTE]
>
> Dates stop at the 28th so that every month has the day you chose. Pick **Last day** if you want the end of every month.

## Choosing when it ends

In the New Job wizard, **Ends** sits under the start date:

* **Never** — the job keeps going (Jobsflow books a year ahead and keeps the calendar topped up)
* **On a date** — pick an end date
* **After** — type a **Number of visits**. Jobsflow shows the date of the final visit underneath, for example *Last visit: Thu, Dec 10*, and the summary adds the count: *Every week on Mon & Thu · 12 visits*

![Ending a job after 12 visits](https://mintcdn.com/lawnstarter/74Tg4OWAAafkvQZD/images/proflow/custom-recurrence/04-ends-after-twelve-visits-430.png?fit=max&auto=format&n=74Tg4OWAAafkvQZD&q=85&s=37289e384218bf6d6691c640a881d46b)

The receipt at the end of the wizard shows the same thing.

![The receipt for a job that ends after 12 visits](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/05-confirm-ends-after-twelve-visits-430.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=49226e1570a6f9cee76c182627cebe08)

If no visit falls between the start and end you chose, Jobsflow says *No visits fall between these dates.* Move the start or end date, or pick different days.

## When a day is the crew's day off

If one of the days you picked is a day the crew doesn't work, Jobsflow asks once before saving. For example: **Schedule on an off day?** *My Crew doesn't work Thursdays. Thursday visits will still go to My Crew.*

* **Schedule it** — keep the days. Those visits still go to that crew.
* **Pick other days** — go back to the day buttons and change them.

![The off-day question for Thursday visits](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/02-off-day-ask-thursdays-430.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=7194807909cd770e4f3fc723ce90be6f)

For days of the month (like the 1st and the 15th), Jobsflow checks the next dozen visits and asks if any of them land on the crew's day off.

## The receipt

On the **Confirm and create job** screen, the **Schedule** row reads the whole pattern and the first visit — *Every week on Mon & Thu · first visit Nov 2 at 8:00 AM.* The first visit is the first chosen day on or after your start date.

On a **per visit** job, the **Billing** row also gives a rough visit count, so you can see what a month looks like — *\$75.00 per visit, before tax · about 9 visits a month*. Subscription jobs don't show it.

![The receipt with the schedule sentence and the visit count](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/03-confirm-sentence-and-visit-rate-430.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=19ecb7829f1edbf5382bcb76bc4d575b)

![The receipt for a 1st and 3rd Friday job](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/07-confirm-first-and-third-friday-430.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=ab2b285f3357b361a3eff06d11be2d7d)

## Changing the days on an existing job

Open the job, tap the **→** next to **Service plan** to open **Change Schedule**, and change the days the same way. For example, switch a Monday job to **Bi-weekly** and check Wednesday as well.

![Change Schedule before the change — weekly on Monday](https://mintcdn.com/lawnstarter/n7dxiD9Ek7Pya8OM/images/proflow/gw3586-every-other-week/01-change-schedule-weekly-monday.png?fit=max&auto=format&n=n7dxiD9Ek7Pya8OM&q=85&s=9f1bfdf9cf251f1d0267a365e6e32554)

![Change Schedule set to every 2 weeks on Monday and Wednesday](https://mintcdn.com/lawnstarter/n7dxiD9Ek7Pya8OM/images/proflow/gw3586-every-other-week/02-change-schedule-every-2-weeks-mon-wed.png?fit=max&auto=format&n=n7dxiD9Ek7Pya8OM&q=85&s=1c41558706f74c83d424ab246ab9dd8c)

Change Schedule uses its **End Date** field instead of the **Ends** buttons. The next dates under the picker start from today. On a job that has an end date and has already started, the summary counts the whole job and how many visits are left — for example *Every week on Mon & Thu · 24 visits · 10 left*. That total matches the job page. Before you save, a notice tells you what will happen to the upcoming visits in plain words, for example:

* *8 upcoming visits will be rebuilt*
* *Your Monday visits become Mon & Thu visits (89 upcoming).* — or, for a bigger change, *From now on: Every month on the 1st & 15th (24 upcoming).*
* *Visits move to the other weeks: next Mon is Nov 9, not Nov 16.* — when a new start date moves an every-other-week job onto the other weeks
* *1 visit you moved stays where it is.* / *1 pinned visit keeps its time.* / *1 visit you added stays.* / *1 visit with work on it stays.*
* *Completed and cancelled visits don't change.*

If the new days include the crew's day off, you get the same **Schedule on an off day?** question before anything is saved.

If you tap **Save** without changing anything, Jobsflow says *No changes to save.* and leaves the visits alone. When you save a change, the job page updates straight away — the header and **Service plan** read the new pattern, for example *Every 2 weeks on Mon & Wed*.

![The job page reading every 2 weeks on Mon and Wed](https://mintcdn.com/lawnstarter/n7dxiD9Ek7Pya8OM/images/proflow/gw3586-every-other-week/03-job-reads-every-2-weeks-on-mon-and-wed.png?fit=max&auto=format&n=n7dxiD9Ek7Pya8OM&q=85&s=692aa5f7effcfb4b0f4419d13d540189)

See [How recurring visits are scheduled](/help/scheduling/future-visits#changing-the-schedule-rebuilds-the-chain) for what a rebuild keeps.

## Choosing days on a quote

In a quote's service editor, the **Service Frequency** picker in the **Confirm for this job** box works the same way. Check the days, and the summary and next dates appear underneath.

![Picking Monday and Thursday on a quote line](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/quote-01-editor-mon-thu.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=3624b9874608e01273e7e4a958670165)

Under **Proposed job start date**, Jobsflow shows when the first visit would be — for example *First visit: Thu, Nov 19 — Nov 18 is a Wednesday.*

![The first visit under the quote's start date](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/quote-02-editor-first-visit.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=19c0021c5a8076f201c43fd37c4b528d)

The quote line reads the pattern on your copy and on the customer's — for example *Every week on Mon & Thu · billed monthly*.

![The quote line on the pro's quote page](https://mintcdn.com/lawnstarter/nEtsb7A7s3zVp6Mi/images/proflow/custom-recurrence/quote-03-pro-quote-line.png?fit=max&auto=format&n=nEtsb7A7s3zVp6Mi&q=85&s=08743375f4fd63b0db50f68d60f5097b)

![The quote line the customer sees](https://mintcdn.com/lawnstarter/pB1Pt7qvy_aB2fVY/images/proflow/custom-recurrence/quote-04-customer-quote-line.png?fit=max&auto=format&n=pB1Pt7qvy_aB2fVY&q=85&s=bd1ecc8d1918eea9bec4e48ec41e6bf6)

When the customer approves, the job is created with the same days. The first visit is booked on the first chosen day on or after the proposed start date, and the rest of the visits follow.

If you mark the quote accepted yourself, the **Mark accepted** sheet names that day before you confirm — for example *Books the first visit for Nov 19 — Nov 18 is a Wednesday.* See [Mark it accepted](/help/customers/managing-quotes#mark-it-accepted).

Quotes don't have the **Ends** buttons.

## Where the pattern shows up

Once a job repeats on chosen days, Jobsflow uses the same wording everywhere — the job page, the customer's Services card, the receipt, quotes and the visit's details. Pinning uses it too: on a Mon & Thu job, the pin question reads **Pin every Mon & Thu**, and the confirmation reads *Pinned every Mon & Thu at 9:00 AM — 8 visits.* See [Pinning visit times](/help/routes/pinning-visit-times).

## Related pages

* [Creating jobs](/help/getting-started/creating-jobs)
* [How recurring visits are scheduled](/help/scheduling/future-visits)
* [Managing services](/help/customers/managing-services)
* [Creating quotes](/help/customers/creating-quotes)
