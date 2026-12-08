# Snow visits

> Record snow depth and the materials you used on each snow removal visit, and show them to the customer on their service report

## Overview

When your business does **Snow Removal**, every snow visit comes with a **Snow Depth & Materials** checklist. Your crew records how much snow there was and what they put down — salt, ice melt, grit — and the customer sees it on their service report.

Most of the checklist is filled in before the crew arrives. The depth comes from the [Dispatch](/help/scheduling/dispatch) pass that booked the visit, and the materials come from the job's [default materials](/help/getting-started/material-library#default-materials-on-a-snow-removal-job-or-service). The crew only changes what was different on the day.

> [!NOTE]
>
> Snow visits are rolling out gradually. If you don't see the **Snow Depth & Materials** checklist on your snow visits yet, it hasn't reached your account.

## The Snow Depth & Materials checklist

It's a [Jobsflow checklist](/help/checklists/system-checklists) with four questions:

| Question | What the crew records |
| - | - |
| **Snow depth (inches)** | How much snow was on the ground |
| **Ice present** | Yes or No |
| **Salt or ice melt applied** | Yes or No |
| **Materials used** | Each material and how much of it went down |

Every question is optional, so the checklist never stops you from completing a visit.

**Which visits get it.** Jobsflow adds it to every Snow Removal service in your catalog, including services you had before it reached your account. A job made without a catalog service gets it too when the job's trade is Snow Removal. If you take it off a service or a job, it stays off — Jobsflow never puts it back.

You can [make your own copy](/help/checklists/system-checklists#making-your-own-copy) to change the wording, like any other Jobsflow checklist.

## Before the crew arrives

When you book a snow visit — from Dispatch, from the job's schedule, or by asking the Pro Assistant — Jobsflow fills in two answers for you:

* **Snow depth** — the snow depth you entered for that Dispatch pass. A visit booked some other way starts with this empty.
* **Materials used** — the job's default materials and amounts, such as *Rock salt (50 lb bag), 2 bags*.

Open the visit and expand **Snow Depth & Materials** on the Checklists card to see them.

![A snow visit with the depth and materials already filled in](https://mintcdn.com/lawnstarter/zH3d2qNtcBfasuR8/images/proflow/snow-visit-int/02-visit-prefilled-depth-and-salt-430.png?fit=max&auto=format&n=zH3d2qNtcBfasuR8&q=85&s=cdb65460725cb6b53561ea34caf3d941)

If you made your own copy of the checklist and renamed or removed the depth or materials question, that answer isn't filled in.

## Recording the visit

### Yes or No questions

**Ice present** and **Salt or ice melt applied** show as two buttons, **Yes** and **No**. Tap one to answer. Every Yes or No question on a visit looks this way, whatever the trade.

![A Yes or No question drawn as two buttons](https://mintcdn.com/lawnstarter/SM_NY1MWBdcuwe_I/images/proflow/checklist-question/yes-no-pills-yes.png?fit=max&auto=format&n=SM_NY1MWBdcuwe_I&q=85&s=9891cc17e3cc7dcd6e8a4029d2de77d5)

If you move through the checklist with the keyboard, tabbing onto a question you haven't answered doesn't answer it for you.

### Materials used

Each row is one material:

**1. Pick the material**

Choose it from the list. The list is your [material library](/help/getting-started/material-library).

**2. Enter the amount**

Type how much was used. The unit comes from the library — bags, tons, gallons and so on.

**3. Add more or remove one**

Tap **Add a material** for another row. Tap the trash button to remove a row.

**Using something not in your library?** Pick **Other material** at the bottom of the list. Type its name, then pick its unit. If your library is empty, a new row starts this way.

![A material from the library, and one typed in with Other material](https://mintcdn.com/lawnstarter/SM_NY1MWBdcuwe_I/images/proflow/checklist-question/materials-used-picked-and-typed-in.png?fit=max&auto=format&n=SM_NY1MWBdcuwe_I&q=85&s=2d6e7132a40df1c6f7f6da0f8f1db4f3)

The name and unit are saved with the visit. If you later rename a material or change its unit in the library, past visits keep what was recorded.

A material typed in with **Other material** isn't added to your library. The owner may see it later as a [suggestion from your crews' visits](/help/getting-started/material-library#suggestions-from-your-crews-visits).

## Completing a snow visit

When the checklist already has answers, tapping **Complete visit** opens it first with **Check these values** — *Change any that were different on this visit.* Fix anything that was different, then tap **Continue** to go on to the usual completion form.

![Complete visit asks you to check the snow values first](https://mintcdn.com/lawnstarter/zH3d2qNtcBfasuR8/images/proflow/snow-visit/02-complete-confirm-page-430.png?fit=max&auto=format&n=zH3d2qNtcBfasuR8&q=85&s=a53ce9f10cbcf370ad5aa36af68a1c77)

If nothing was filled in, Complete visit goes straight to the form.

When you complete the visit, the snow depth and each material become [service records](/help/routes/service-records) on the visit.

**Materials in your notes.** If your visit notes mention materials — *"put down 2 bags of salt"* — and you use AI Assist, those are saved as materials too. This includes deicers such as calcium chloride or rock salt — on a snow visit they're always saved as materials, never as a chemical treatment. A material already listed under **Materials used** isn't added twice.

## What the customer sees

The customer's [service report](/help/customers/service-reports) for a snow visit has a **Visit details** section. Each line shows only when the visit has it:

* **Started** and **Finished** — from the visit's clock
* **Snow depth** — for example *3 in*
* **Materials used** — for example *Rock salt (50 lb bag) 3 bags*. The crew's checklist entries come first, then anything read from the notes.
* **Area treated** — the job's area, for example *1,400 sq ft*

![The Visit details section on a snow visit's service report](https://mintcdn.com/lawnstarter/apudDO8TTmALyTsv/images/proflow/snow-visit-int/06-customer-reads-the-visit-430.png?fit=max&auto=format&n=apudDO8TTmALyTsv&q=85&s=bac388670a59235be7ce2eb241d8a703)

Your **Ice present** and **Salt or ice melt applied** answers aren't shown to the customer.

## Related pages

* [Dispatch](/help/scheduling/dispatch) — book snow visits for many jobs at once
* [On-demand jobs](/help/scheduling/on-demand-jobs) — set a job's trigger depth and default materials
* [Material library](/help/getting-started/material-library) — the materials your crews pick from
* [Completing checklists](/help/checklists/completing-checklists) — how checklists work on a visit
* [Service reports](/help/customers/service-reports) — what the customer reads after a visit
