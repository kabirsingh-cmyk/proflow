# Exporting your records

> Download your accounting ledger or your customer book as a CSV file

## Overview

**Export your records** lets the business Owner download Jobsflow data as a CSV spreadsheet file. There are two files to choose from:

* **Accounting** — *Every charge, credit, tip and payment, in the order it happened. What an accountant reconciles from.*
* **Customers** — *Your book: every customer, their contact details, their properties and their services.*

A CSV opens in Excel, Google Sheets, Numbers, or any accounting tool that imports spreadsheets.

> [!NOTE]
>
> Only the business **Owner** can export records. Everyone else — Admins included — doesn't see the card at all. See [Roles & permissions](/help/team/roles-and-permissions#the-owner-is-protected).

## Opening the export page

Open **Business** in the navigation drawer, then **Settings**, and scroll to the bottom of the page. The **Export your records** card sits just above **Delete Business**. Tap the **Export your records** row.

![The Export your records card on the Settings page](https://mintcdn.com/lawnstarter/ZMGlis_Mo7TcPoLV/images/proflow/data-export/01-business-settings-export-card.png?fit=max&auto=format&n=ZMGlis_Mo7TcPoLV&q=85&s=c72e37b23ca6402a8fc089dcbd4fb45a)

## Exporting a file

**1. Choose a file**

Pick **Accounting** or **Customers**.

![The Export your records page](https://mintcdn.com/lawnstarter/J4UFJR3vk3eZo_77/images/proflow/data-export/02-export-your-records-form.png?fit=max&auto=format&n=J4UFJR3vk3eZo_77&q=85&s=d837a2f232fe693a0426e1e8c06ec1cf)

**2. Choose a period**

Open the **Period** dropdown and pick **This month**, **Last month**, **This year**, **Last year**, **All time**, or **Custom range**. Periods follow your business's timezone.

The Accounting file starts on **This year** and the Customers file starts on **All time** — change it if you need something different.

![The period choices](https://mintcdn.com/lawnstarter/Het6A2Db7b4eTruc/images/proflow/export-form/period-options-open.png?fit=max&auto=format&n=Het6A2Db7b4eTruc&q=85&s=fe4ad7320bc6fecb9ddcfa80f15456ce)

For the Customers file, a line under the dropdown explains what the period means: *Customers with activity in this period*.

![The Customers file with its period caption](https://mintcdn.com/lawnstarter/DglpxthFnoww8kdh/images/proflow/export-form/customers-caption.png?fit=max&auto=format&n=DglpxthFnoww8kdh&q=85&s=cd45bed2bfdb7ab7788b3fed38a9c4c3)

**3. Pick your dates (Custom range only)**

With **Custom range**, choose a **From** and a **To** date. The end date has to be on or after the start date, and the range can't start after today.

![Choosing a custom range](https://mintcdn.com/lawnstarter/_pFnhwljq-CxLCFh/images/proflow/export-form/custom-range.png?fit=max&auto=format&n=_pFnhwljq-CxLCFh&q=85&s=c31a7f8337fc47902e6943371a571ae3)

**4. Export**

Tap the button at the bottom — it names the file you'll get: **Export accounting CSV** or **Export customer CSV**. You'll see *Preparing your export…* while Jobsflow builds it.

**5. Your download starts**

When the file is ready, the page reads **Your export is ready** and the download starts on its own. The line underneath says what moment the file was taken at — for example, *As of Sep 29, 8:01 AM.*

![Your export is ready](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/data-export/03-export-ready.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=82ab172be3f09c33ff543e553e0b9da5)

The file is named after what's in it, like `proflow-accounting-2026-01-01_2026-12-31-20260928-1941.csv`.

> [!NOTE]
>
> The download link only lasts a short while. If you need the file again later, just run the export again — it takes a moment.

## What's in each file

### Accounting

One row per money movement, oldest first, with these columns: **Date**, **Kind** (Charge, Credit, Payment, Tip, or Refund), **Customer**, **Property name**, **Service address**, **ZIP**, **Service**, **Amount**, **Payment method**, **Invoice number**, **Status** (Paid or Unpaid), and **Note** (the note you added when you deleted a charge — blank on every other row).

**Property name** is blank on payments and on rows whose property has no [name](/help/customers/properties-and-addresses#property-names).

Rows for \$0 are left out.

> [!NOTE]
>
> Amounts are what customers were charged; processing fees are not in it. The ready screen says the same thing when you export the Accounting file.

![A finished Accounting export](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/data-export/int-accounting-ready.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=01b1c12d83814c94f1f7e041de260174)

### Customers

One row per service — a customer with several properties or services has a row for each — with these columns: **First name**, **Last name**, **Email**, **Phone**, **Customer status** (Lead, Active, or Archived), **Property name** (blank when the property has no name), **Property address**, **Address line 2**, **City**, **State**, **ZIP**, **Service**, **Service type** (Job or Assessment), and **Service status**.

The Customers file holds no money — use the Accounting file for that.

![A finished Customers export](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/data-export/int-customers-ready.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=12cafce73e64e0edd8f764d4e0ad03d8)

## If there's nothing to export

If the period you picked has no records, you'll see **No records for this period.** with the period underneath. Tap **Pick a different period** to go back to the form.

![No records for this period](https://mintcdn.com/lawnstarter/J4UFJR3vk3eZo_77/images/proflow/data-export/05-export-empty-period.png?fit=max&auto=format&n=J4UFJR3vk3eZo_77&q=85&s=eb299201a9f56b84ad7933347bf44f59)

## If the export fails

If something goes wrong, the page reads **We couldn't prepare your export.** — *Nothing was downloaded. Try again in a moment.* Tap **Try again** to run the same export again.

## Related

* [Business Profile settings](/help/getting-started/settings)
* [Roles & permissions](/help/team/roles-and-permissions)
* [Importing customers in bulk](/help/customers/importing-customers)
