# Importing customers in bulk

> Bring your existing customer list into Jobsflow from a CSV, PDF, text file, or photo, then set up their services and visits

## What is customer import?

If you're switching to Jobsflow from another app — or have an existing customer list in a CSV, a PDF, or even on paper — you can bring all of it over at once. Jobsflow uses AI to read your files and pull out:

* **Contact details** — names, addresses, phone numbers, and emails
* **Job details** — recurring schedules, pricing, service history, and open balances

Once your customers are in, Jobsflow walks you through attaching their services, prices, and visit days, so your route is ready to go.

> [!NOTE]
>
> You can upload CSV files, PDFs, text files, and photos or screenshots of paper notes (JPG, PNG, HEIC, and other common image types). Each file can be up to 20 MB, and you can add up to 10 files to one import.
>
> Excel workbooks (.xlsx or .xls) can't be read yet. If your list is in Excel or Google Sheets, save or download it as a CSV first, then upload the CSV.

## Where to start an import

* **From the Customers page** — tap **Import customers** in the page header, next to **Add customer**. On a narrow phone screen the two buttons shorten to **Import** and **Add**.
* **From Account Settings** — open the **Bulk data** card and tap **Import customers**.
* **From Home** — the **Import the rest of your customers** setup in [Make it yours](/help/getting-started/homebase#make-it-yours), or the **Finish your import** row in [Action needed](/help/getting-started/homebase#finish-your-import) when you have an import in progress.

The Customers page button and the Settings card open **Your imports**, which lists every import you've started. Tap **Start a new import** to begin a fresh one.

> [!NOTE]
>
> Importing needs permission on your [role](/help/team/roles-and-permissions). If you don't see the **Import customers** button, ask your business owner or admin.

## How to import customers

A line across the top of every import screen fills in as you go, so you always know how far along you are.

**1. Upload your files**

The first screen reads **Set up your business from your files**. At the top, a **What we'll set up** panel shows the three things the import sets up for you, and that the whole thing takes about 10 minutes:

1. **Your customers** — names, addresses, phones and emails
2. **Your services and prices** — you pick which services to keep, and can edit any of them later
3. **Your jobs and visits** — recurring customers land on your schedule

You review each step before anything is saved, and you can stop and pick up where you left off. The panel is just there to explain — it doesn't change as you add files.

![The Start Import screen before any files are added](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/start-setup-01-no-files-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=3828ca91736e3ccd952f2cfe51e046b5)

Under **Add all your files**, tap the dashed area to pick your files, or drag them onto it. Add everything you keep customers in — exports from another app, spreadsheets saved as CSV, photos of paper notes. You can add several files to one import, for example a CSV with names plus a PDF with addresses, and keep adding files before you start. To take a file off, tap the **×** beside it.

Not sure what a good file looks like? Tap **See an example file**. A sheet titled **What a usable file looks like** lists the kinds of details that help:

* Customer contact info
* Property address and details like gate codes
* Service frequencies and prices
* Next and past service dates

Any of these helps — a list with just names and addresses is enough to start, and nothing else is required. Tap **Download example CSV** to get a sample file with every column Jobsflow can read.

![The example file sheet](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/upload-02-example-file-sheet.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=7b6db6dc3547b199e21e0fa50f39dc84)

The **Start setup** button stays greyed out until you've added at least one file. Once your files are in the list, tap **Start setup**.

![Start setup is ready once a file is added](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/start-setup-02-one-file-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=564375898309928c5a59a5ef07e27a2c)

> [!NOTE]
>
> Nothing to bring over? Tap **I don't have a list to import** under **Start setup**. You're taken back to Home with the message *"Got it — we won't ask you to import a list."* and Home stops reminding you about importing. You can still start an import from the Customers page any time.

**2. Wait while Jobsflow reads your files**

The screen changes to **Processing your files** and moves through three stages on its own:

1. **Extracting text from files**
2. **Analyzing content with AI**
3. **Creating import records**

Each stage gets a green check as it finishes, and an estimate underneath tells you about how long is left — large lists are read in batches of about 100 rows, roughly 3 minutes per batch.

![The processing screen](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/upload-05-processing-phases.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=5db1bac9b5fd5b5ba5eae3a30402f819)

You don't have to keep the page open. Leave and come back whenever you like — Jobsflow keeps working in the background, and your import is waiting on **Your imports** (and in Home's **Finish your import** row) when you return.

> [!NOTE]
>
> **Large lists are handled automatically.** Jobsflow splits a long list into smaller pieces and reads several at once, so even lists with hundreds of customers come through reliably. If one piece of a large list can't be read, the rest still comes through.

**3. Check what we found**

When reading is done, **What we found in your file** shows the counts: how many customers, how many properties, and how many existing schedules or balances were detected. Nothing has been saved to your account yet.

Depending on what's in your file, a few more lines can appear:

* **Balances from before** — the dollar total your customers owe you that will come across, for example **\$1,240.00 in balances from before**. This is the same total you'll see on the summary at the end. It's hidden when nobody owes anything.
* **Rows already paid — not imported** — balance rows your file marks as already paid. They're left out, so nobody is billed twice.
* **Visits already done** — past visit dates from your file, which come across as history.
* **Customers with more than one location** — noted beside the properties count, for example *(1 client has 3 locations)*.
* **Matched customers you already have** — a link to the customers who look like ones already in Jobsflow. Tap it to see just those on the review screen. See [Customers you already have](#customers-you-already-have).

  ![What we found in your file](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/int-03-what-we-found-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=580e2379279d3ebd22e6e1f4ad4b65bc)

If you've imported a file with the same name before, a yellow warning appears below the counts, just above **Confirm & continue** — for example *"You imported a file called “customers.csv” on Oct 2."* It reminds you that importing it again can create a second copy of any customer Jobsflow can't match to one you already have. The warning doesn't stop you from continuing.

Tap **Confirm & continue** to review the records, or **Save and exit** to come back later.

**4. Review the records**

**Here's what we're importing** shows one card per customer, with everything found for them underneath: their contact details, any notes from your file, their property, services, and visits. Tap any row to open it and correct it.

![The review screen](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/int-04-review-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=b1dd512f848f40db7c3b4796422fd2be)

![A customer card with its contact, note, property, service, and visits](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/customer-import/04-review-expanded.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=43a70679b11a31b95d3d18b2911553c7)

**Things to look at.** If anything needs a second look — a missing detail, something the AI couldn't read, or a customer who matches one you already have — a yellow bar at the top says how many, for example **1 needs review**. Tap it to show just those records. These never stop the import: you can bring everything in now and fix them later from each customer's page. To fix one now, tap its row — see [Fixing a record marked Needs review](#fixing-a-record-marked-needs-review).

![The review screen filtered to records needing review](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/04-review-attention-filter.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=6623e8fcf68a12415cf024658a7ce2d8)

**Names come through exactly as you wrote them.** Jobsflow never corrects a customer's name — even one that looks like a famous person or a brand, so "Mel Gibon" stays "Mel Gibon". If a name looks misspelled, that customer is marked as needing review with a note like *"The name is written "Mel Gibon" in the file — check the spelling."* Open the contact to fix it if it's a typo — correcting the name clears the flag — or leave it as is.

**Full names in one column are split for you.** If your file has a single **Customer** or **Name** column holding each person's full name, Jobsflow splits it into a first and last name, using the last word as the last name — "Mel Gibon" becomes first name **Mel** and last name **Gibon**. Business names that include a word like **LLC**, **Inc**, **Company** or **HOA** are kept whole. A two-word business name without one of those words — "Parts Depot", say — may be split like a person's name; when that happens, or whenever Jobsflow had to guess at a split, the customer is marked as needing review with a note like *"The name "Mel Gibon" was read as first name "Mel" and last name "Gibon" — check the split."* Open the contact to adjust it if needed.

**Filter the list.** The dropdown beside **Ready to import** switches between **Showing all**, **Needs review**, **Unreadable**, **Matched existing**, and **Removed**.

**Leave a customer out.** Tap **Remove** on a customer's card to leave them out of the import. Removed customers move to the **Removed** view, where **Include** brings them back.

**Long lists** show 50 customers a page, with page controls at the bottom. A customer you remove stays removed as you move between pages.

When you're happy, tap **Next**. You can also tap **Save and exit** and pick up later from **Your imports**.

**5. Your customers are imported**

After **Next**, Jobsflow adds your customers. The screen reads **Importing your customers** while it works — this takes a moment for a large file, and you can leave the page; your imports list shows where it stands.

![Customers being imported](https://mintcdn.com/lawnstarter/W4oXJfWhonrxyIPA/images/proflow/customer-import/int-05-importing-430.png?fit=max&auto=format&n=W4oXJfWhonrxyIPA&q=85&s=89ec55a5e0e60e5d0af17e2d327b9f78)

> [!NOTE]
>
> **Interruptions heal themselves.** Each customer is saved on their own as soon as they're added. If the process is briefly interrupted, Jobsflow picks up where it left off and never adds the same customer twice.

**6. Set up their recurring services — or skip**

Next, a banner confirms how many customers and properties are now in Jobsflow, and asks **Set up their recurring services now?**

![Set up their recurring services now?](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/int-06-setup-services-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=c50907404773f5607344bcf6b3afd120)

* **Yes, walk me through it** — attach services, prices, and visit days to your customers in a few minutes (the steps below).
* **Skip for now** — your contacts are saved and you can add services any time. You go straight to the summary.

**If a customer couldn't be added.** Very occasionally Jobsflow can't save one customer from your file, even after trying again. When that happens the banner turns yellow and names them — for example *"1 of 3 customers could not be written and is not in Jobsflow: Devon Quinn."* Everyone else is saved as normal. Add the named customers by hand, or import a file with just those rows.

![The banner naming a customer who couldn't be added](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/setup-fork-not-written.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=a1a001998df8c3244c58142e8507ab2d)

> [!NOTE]
>
> **The browser's Back button takes you to Your imports from here.** Once your customers are in, the upload, processing, and review screens are finished, so they're no longer in your browser history. Pressing Back on **Set up their recurring services now?** opens **Your imports** — tap **Resume** on the import to carry on. During setup itself, Back still works step by step: from **Match services to your catalog**, for example, it returns you to **Set up their recurring services now?**

![Set up their recurring services now?, before pressing Back](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-setup-fork-before.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=348453c0c499c4140749c862dddeb65e)

![Your imports, after pressing Back](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-setup-fork-after.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=46365086b9426fb7f4fd1c2a32ead524)

![Back from Match services to your catalog returns to Set up their recurring services now?](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-match-services.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=703eb3ca963d5f5041c549b7690cb6d4)

This holds even if you opened records to correct them on the review screen first. Opening a record and coming back from it doesn't add extra steps to your browser history, so Back from **Set up their recurring services now?** still opens **Your imports** — not a record you visited earlier.

![Correcting a record during review](https://mintcdn.com/lawnstarter/YZwni8E4EnLCRcPd/images/proflow/customer-import/browser-back-record-hop-1-record.png?fit=max&auto=format&n=YZwni8E4EnLCRcPd&q=85&s=ace62730575c302cda81aa4a391b3d95)

![Back on the review screen with the change in place](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-record-hop-2-review.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=dd2b748db0a276269993c61a33caf8eb)

![Set up their recurring services now?](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-record-hop-3-setup-fork.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=82dfb6e72b99eb4c6693b2dbf7c54496)

![Your imports, after pressing the browser's Back](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/browser-back-record-hop-4-your-imports.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=53d46008c88351160bfe3edf62abae39)

**7. Pick the services you offer**

**Which services do you offer?** lists your [service catalog](/help/getting-started/service-catalog). Check every service these customers get, use the search box to find one, or tap **Create custom service** to add a new one — saving it checks it for you and brings you back here.

![Which services do you offer?](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/int-07-select-services-430.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=11ee14ef440d5a7731d425a83583cecd)

If the new service is an **On demand** service, such as snow removal by the storm, saving it opens **How do you want to bill this service?** first, the same billing setup as in your [service catalog](/help/getting-started/service-catalog#setting-up-billing-for-an-on-demand-service). Pick how it bills and enter its price, or choose **Set up later** to fill it in when you sell it. Tapping **Next** brings you back to **Which services do you offer?** with the new service checked, and the imported customers' jobs use that billing.

![The billing setup for a service added during an import](https://mintcdn.com/lawnstarter/8WBn4VCQdSs1uD6R/images/proflow/customer-import/06-billing-setup-under-import-430.png?fit=max&auto=format&n=8WBn4VCQdSs1uD6R&q=85&s=5b949d8cab336975c328795f2a9db40f)

![Entering the price](https://mintcdn.com/lawnstarter/6rC5TMPxHwrWTVnX/images/proflow/customer-import/07-billing-setup-under-import-price-430.png?fit=max&auto=format&n=6rC5TMPxHwrWTVnX&q=85&s=64e696e8321dccb07473733017ad2a4e)

![Back on Which services do you offer? with the new service checked](https://mintcdn.com/lawnstarter/8WBn4VCQdSs1uD6R/images/proflow/customer-import/08-billing-setup-returns-to-select-services-430.png?fit=max&auto=format&n=8WBn4VCQdSs1uD6R&q=85&s=6942f180855cea27a91e106d7648d394)

If your file named services, you'll see **Match services to your catalog** instead. Each card shows a service name from your file, how many customers it's on, and the catalog service Jobsflow matched it to — marked **Likely** when the names are similar rather than identical.

![Match services to your catalog](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/05-match-services.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=5a3451c1076756618f60f1503f074fdd)

* **Change** — pick a different catalog service, or create it as a new service under the name from your file
* **Skip** — don't bring that service across
* **Add a service your file did not have** — offer one more service to these customers

  ![Changing a match](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/05-match-services-chooser.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=2b1bc09a517ec37c6a2631cabfe23f2b)

Tap **Next** to continue, or **Skip for now** to keep what you've done so far and go to the summary.

**8. Check each service's settings**

For each service you picked, Jobsflow opens its settings — name, description, frequency, billing type, time on site, and price. Make any changes and tap **Next - Assign customers**.

![A service's settings during an import](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/int-08-edit-service-430.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=c9c1da2ce641f0d02749d4a33b829e36)

**9. Choose who gets each service**

**Who gets \[service]?** lists your imported customers. Check everyone who receives it, or check **Select all** at the top. Each checked customer opens **Price**, **Tax rate**, and **Frequency** boxes. Price starts from the service's usual price — change it for anyone who pays a different amount. Frequency starts from the service's own schedule; change it for a customer you visit more or less often than everyone else.

![Who gets Weekly Mowing?](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/int-09-assign-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=930742232b1bf79d5c24f7ec278c68c9)

**If your file listed services for your customers**, the first time you reach this screen the customers your file gave this service are already checked for you — for example *"The 2 customers your file gave this service are already checked. Uncheck anyone who should not get it, or add others."* Their price and frequency come from your file too, and the Frequency box reads **From your file**. Look over the list, uncheck anyone who shouldn't get the service, and check anyone else who should.

![Customers from the file already checked](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/assign-from-file.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=5cc249661f33b945220120e9c2564a66)

Your file's customers for this service are listed first, under **From your file**, with everyone else below under **Everyone else** — each group in name order. The headings only appear when both groups have someone in them. Checking and unchecking works the same in either group.

![The file's customers listed first, above everyone else](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/assign-grouped.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=f0b5d6c1289994dabeca894b2e6a666f)

Tap **Next - Schedule customers**. If you picked more than one service, the screen notes which one you're on (for example **Service 1 of 2**).

**On-demand services.** If the service is set to [On demand](/help/scheduling/on-demand-jobs) (for example a snow removal service), the screen shows **On demand** instead of a frequency, with the note *Add visits anytime from Dispatch*. Price starts from the service's billing setup. There are no visit days to set, so the next button reads **Next - Review your routes** and skips the schedule screen. Each customer gets an on-demand job with no visits, and the import summary counts these jobs on their own row. If your file has an End Date for the service, it's used as the job's End Date.

![An on-demand service on the assign screen](https://mintcdn.com/lawnstarter/yhfYC41xi10-dBKp/images/proflow/import-assign/on-demand-ticked.png?fit=max&auto=format&n=yhfYC41xi10-dBKp&q=85&s=82654f5d6a6091cd6b756eb0d06d6de6)

![On-demand jobs counted on the import summary](https://mintcdn.com/lawnstarter/yhfYC41xi10-dBKp/images/proflow/import-summary/on-demand-jobs.png?fit=max&auto=format&n=yhfYC41xi10-dBKp&q=85&s=f9f2274628acfd67b642a5eff14ca0f5)

**Contract services.** Where [season contracts](/help/scheduling/contracts) have reached your account, a service whose billing setup is **Fixed term total** turns each row into a contract with the setup's payments. A row is set aside, with no job made, when the contract needs an End Date and the row has none, or when neither the row nor the service has a price. The summary shows a warning for each reason, such as *2 contract rows need an End Date. Add one to each and import them again.*

![Contract rows set aside on the import summary](https://mintcdn.com/lawnstarter/E9WW7tLQMwjwGrGF/images/proflow/import-summary/contract-rows-set-aside.png?fit=max&auto=format&n=E9WW7tLQMwjwGrGF&q=85&s=547c648b839b17f50e7531d7df1276f6)

**10. Set each customer's visit day**

The service's frequency sits at the top, with **Change** if it needs adjusting. Below it, tap a day — **Mon** to **Sun** — and **Who do you visit on \[day]s?** lists the customers on this service. Check everyone you visit that day; each checked customer shows the date of their first visit, and the line above the list tells you how busy that day is now across all your services.

![Who do you visit on Tuesdays?](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/int-10-schedule-430.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=384d1943513563d59d7266d9a7675549)

**A heads-up when one day gets crowded.** If a weekday ends up with at least three visits and more than all your other days put together, a yellow note appears above the list — for example *"Tuesday has 3 visits. Your other days have 2 between them."* It's only a suggestion to spread your customers out; you can carry on regardless. Move a customer or two to another day and the note goes away once that day no longer outweighs the rest.

![A crowded day with its yellow note](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/schedule-after-move-fast.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=6dfea50abaea49bc9e767d800d9813a2)

![The note gone once the customers are spread out](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/schedule-warning-gone-fast.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=76ca395fbe87e7ff38b43951492cf78c)

You can check customers as quickly as you like — even on a slow connection, every check is saved in the order you made it, and the visit count and note always match the boxes you've checked.

**If your file listed upcoming visits**, the first time you reach this step for a service, the customers your file had a visit booked for after today are already checked, with that date as their first visit. Check them, change any date, or uncheck anyone who shouldn't be booked. A visit your file dated today or earlier isn't carried over, so pick a first visit for that customer yourself.

Move to another day and check the next group. To give a customer a first visit on a particular date instead of a weekday, tap **Custom** and pick each customer's first visit date.

Services that repeat in whole weeks — weekly or every two weeks, say — and one-time services can use the weekday buttons. A service that repeats on any other number of days, such as a quarterly service that repeats every 90 days, opens straight on **Custom**: the weekday buttons are greyed out, with a caption underneath such as *"This service repeats every 90 days — pick a date"*.

![Picking custom dates](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/schedule-custom.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=c90a30696a71a67d6658827807e5d6be)

A custom first visit has to be tomorrow or later. If you pick today or a date in the past, the date stays in that customer's box with **Pick tomorrow or a later date.** underneath it, and nothing is saved for them. The message stays put while you pick dates for other customers — it only goes away once you change that customer's date to tomorrow or later. Any date you pick from tomorrow on is booked exactly as you picked it.

![Today refused with Pick tomorrow or a later date.](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/schedule-custom-today-refused.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=cb507cd46d17b44d710995166bd7ba2b)

![A past date refused with Pick tomorrow or a later date.](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/schedule-custom-past-date-refused.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=dd71e23b9dac30ebe941121619e00da6)

If some customers on this service have their own frequency — one you set on the previous screen, or one from your file — a yellow note says so, for example *"Own cadence for 1 customer (Bi-weekly: 1); the rest follow this service."* Each of those customers shows their own frequency under their name, such as **Bi-weekly · set for this customer**, and their visits repeat on that schedule after the first one.

![Customers keeping their own frequency](https://mintcdn.com/lawnstarter/cyiJ7_TsaiyerL8h/images/proflow/customer-import/schedule-own-cadence.png?fit=max&auto=format&n=cyiJ7_TsaiyerL8h&q=85&s=98ee2d6a0bed607407d836604a5b6775)

The button at the bottom names what's next: **Next - Setup \[service]** if you have another service to set up, or **Next - Review your routes** after the last one. Customers you don't check are still saved — they simply have nothing scheduled yet.

**11. Review your routes**

After the last scheduling step, Jobsflow books your customers' jobs and visits. For a large import this can take a moment: the screen reads **Setting up your schedules** with a progress bar counting customers — for example **12 of 40 customers**. You can leave the page; Jobsflow keeps going, and **Your imports** shows where it stands. The screen moves on by itself once every schedule is set up.

![Setting up your schedules](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/10-review-route-applying-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=cfc5d2cd80afa4869d70eb2245f1a99f)

**Review your routes** lets you look over the days you just booked. It opens straight on the first day your import booked a visit on, with that date and its stop count at the top — for example **Thursday, Oct 22nd** and **2 stops** — and a line underneath such as *"2 stops on your first Thursday. Drag stops to reorder."*

![Review your routes, opened on the first booked day](https://mintcdn.com/lawnstarter/JOg9wGxorDxTJ_lz/images/proflow/customer-import/12-review-route-first-day-430.png?fit=max&auto=format&n=JOg9wGxorDxTJ_lz&q=85&s=8034ffce4fed2730fcacce4cc7d64be4)

To look at another day, tap the date to open **Which day?**, which lists every day your import booked a first visit on, with the day you're looking at checked. Each row reads on one line with its stop count — for example **Tuesday, Oct 27th · 4 stops**. Once you pick a later day, the line underneath names its date instead, for example *"4 stops on Tuesday, Oct 27th. Drag stops to reorder."* With more than one crew, the line ends *"Give them a crew."* instead.

![Picking a day](https://mintcdn.com/lawnstarter/JOg9wGxorDxTJ_lz/images/proflow/customer-import/13-review-route-first-day-chooser-430.png?fit=max&auto=format&n=JOg9wGxorDxTJ_lz&q=85&s=8787f08652cc192fb62fc3c842fdc37d)

If nothing was booked — say you didn't check anyone on a day — the screen reads *"Nothing booked yet."* with a **No visits booked** note instead of a date.

With one crew, picking a day opens that day's route so you can drag stops into order. With more than one crew, it opens [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew) for that day so you can assign them. Tap **Next** when you're done.

![Reordering an imported day's route](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/int-13-reorder-route-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=b969fccb84b028b5fbc7e8cf917e4bf0)

**12. See the summary**

**Your customers are in.** sums it up: customers imported, services in your catalog, jobs scheduled, and the total of balances from before. When every booked job repeats, the jobs line reads **recurring jobs scheduled (1 year of visits booked)**.

![The import summary](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/int-14-summary-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=0428ac3cc3cdcc34c915ad741023e7d4)

If any of the booked jobs is a one-time job — for example a customer your file listed with a *One time* service — the line reads simply **jobs scheduled**, because a one-time job books just its one visit.

![The summary with a one-time job among the scheduled jobs](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/12-summary-a-one-time-job-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=da1f58755bb4454b72ce5ea2e25c180f)

Customers with no visits booked are listed underneath, each with a badge — **Unscheduled** if you chose not to schedule them, or **Needs a date** if they're still waiting for one. Tap a customer to open their page. If some still need a date, **Schedule remaining \[N] customers** takes you back to the scheduling step for just them.

![The summary with customers still to schedule](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/06-summary-nothing-scheduled-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=570f4de4f5c0e11f186d9d7d5e5562df)

A customer can also have one service booked and another still waiting — for example, you scheduled their mowing but never checked them on a day for edging. They appear in the same list under the heading *"\[N] customers have a service with no date"*, and their row names just the service that has no visits yet, with a **Needs a date** badge. They're counted in **Schedule remaining** too, so nothing you assigned is quietly left behind.

![A customer with one service still needing a date](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/06-summary-a-service-with-no-date-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=12f5497a3eafd485ecc24b38bad00d41)

If you reach the summary while schedules are still being set up, it shows the same **Setting up your schedules** progress first, and the counts appear once it's finished.

![The summary while schedules are being set up](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/11-summary-applying-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=722d3ecbf6ba81852aebf94c2e2a9365)

**If a customer's schedule couldn't be set up.** Very occasionally Jobsflow can't book one customer's jobs. A yellow notice names how many — for example **1 customer's schedule couldn't be set up** — with *"Their answers are saved. Schedule remaining tries again."* Everyone else is booked as normal. Those customers show **Needs a date** in the list below — tap **Schedule remaining** to try them again.

**If some records couldn't be imported.** Occasionally Jobsflow can't save a few records on the first try — a customer, a property, or a past visit. When that happens, a yellow notice at the top of the summary says how many, for example **2 records couldn't be imported**, with *"Everything else is in. Retry writes only these records."* Tap **Retry 2 records** to try just those again. Nothing that was already saved is added a second time, and the notice disappears once they're in.

![The summary naming records that couldn't be imported](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/15-summary-refused-records-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=0b03d851f8fff5195f0e2a0ae7539644)

![The summary after a successful retry](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/16-summary-after-retry-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=a46cf9014f2dbdbccbbdd096b83363bf)

Tap **Done - Go to Schedule** to finish.

## After the import

Each service you assigned becomes a regular job on the customer, just like one you'd add by hand. Its page shows the service, how often it repeats, the first visit date, and the price.

![A job created by the import](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/01-import-made-job-page.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=74318f1afe89e2323e881f19f2cdc54a)

**Jobs still waiting for a price.** If Jobsflow couldn't read a customer's price in your file — for example \*"$40-60 depending"* — and the catalog service you matched it to has no starting price, the job is created without a price rather than at $0.00. Its **Price** row, on the job page and on each visit's **Details** tab, shows an amber **No price yet** tag. Open the job and set its price whenever you're ready. Until you do, a visit you complete on that job isn't charged anything.

A customer you gave a service to but didn't schedule gets a job with no date yet. These show up in the **Needs scheduling** row on [Home](/help/getting-started/homebase#needs-scheduling), so you can put them on the calendar when you're ready.

![An unscheduled imported job waiting in Needs scheduling](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-import/02-import-made-undated-job-in-needs-scheduling.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=adb4f660ba63d7544f685c93a2a37b17)

## Correcting a record before you import

Tapping a row on the review screen opens it on its own page. Each change is saved as you make it; tap **Back to your records** (or the back arrow at the top of the screen) to return to the list.

> [!NOTE]
>
> You don't need to tap out of a box before you leave. If you type a new price, say, and tap **Back to your records** — or go on to **Save and exit** — straight away, what you typed is saved first. When you come back to the import with **Resume**, the record shows your change.

![A price typed on a service record, kept after tapping Back to your records](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/customer-import/record-service-price-kept-after-back-430.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=2336cb1a8324003d0e9b01c8eb1fa05d)

![The review screen after Save and exit and Resume](https://mintcdn.com/lawnstarter/M7ItEdmqUrbGP5bS/images/proflow/customer-import/review-after-save-and-exit-resume-430.png?fit=max&auto=format&n=M7ItEdmqUrbGP5bS&q=85&s=04ed419b7fa865f37979a0e10719f359)

* **Contact details** — first and last name, phone, email, whether they've agreed to texts, and their opening balance. A field your file didn't have says **Not in your file**.
* **Property** — the address plus optional property details such as lawn size (only for Lawn Care or Landscaping businesses), a locked gate, or a dog on the property. Where the [property name](/help/customers/properties-and-addresses#property-names) box is available, it sits at the top — filled in from your file, or empty for you to type one.

  ![An imported property with its Property name filled in](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/customer-import/record-property-name-430.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=69241ad9124af9942f7a7fdaff8170f8)
* **Service** — what you're doing, what it costs, how often, and how long each visit takes (**Duration (min)**). If your file had a duration column, or start and end times for a visit, Jobsflow fills in the length for you.

  A subscription service's billing interval can be set to **Custom** here too — an **Every** row opens where you type a number and tap **Weeks** or **Months**, such as every 6 months. Your file can't say "every 6 months" on its own, so set it on the record. A Custom interval left without a number is billed monthly.

  ![A service record set to bill every 6 months](https://mintcdn.com/lawnstarter/T6-ygAoL3IvrMpPi/images/proflow/customer-import/record-service-custom-every-6-months-430.png?fit=max&auto=format&n=T6-ygAoL3IvrMpPi&q=85&s=034889163b393cae2057d83d4069c876)

  Tap **Don't import this service** to leave it out — handy when your old app lists every service a customer ever had, including ones you no longer do.
* **Note from your file** — extra details the AI found, like gate codes or access instructions. The note goes on the customer or property, not the job.
* **Visit** — a past date from your file is recorded as **already done · no charge**, so their history comes with them. Tap **Don't import this visit** to leave it out. A visit you leave out reads **Not imported** on the customer's card. A date after today is filled in as the customer's first visit when you schedule their service. A visit dated today isn't recorded as done or booked — pick the customer's first visit date when you schedule them.

![Editing an imported contact](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/record-contact-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=a03653cfe63e529b119b9f65a8b4cc73)

![Checking an imported property](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/record-property-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=004be7d762a1da979d6628744f57a8d7)

![Checking an imported service](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/record-service-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=9416564d5f600a666636614cacb9ca0f)

![A visit already worked, from the file](https://mintcdn.com/lawnstarter/_pFnhwljq-CxLCFh/images/proflow/customer-import/record-visit-430.png?fit=max&auto=format&n=_pFnhwljq-CxLCFh&q=85&s=cb105ccbf28ab8967e95c65a8556ea0e)

![A note from the file](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/record-note-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=76291096fb161ad2d4a07c7d3b696b8d)

### Completing an address with suggestions

Files often hold addresses that are cut short or misspelled — a street with no "St", a city typed as *Austn*, or a ZIP code missing a digit. On a property's page, the **Address** box suggests full addresses for you while the import can still be changed.

**1. Tap the Address box**

As soon as you tap into it — before you type anything — Jobsflow looks up the street, city, and ZIP code your file gave and lists matching addresses below the box. You can also keep typing to narrow the list.

![Address suggestions for an imported property](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/record-address-suggestions-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=1fe16cc2c85dea6624612057738225e0)

**2. Pick the right address**

Tap the suggestion that matches. The street, city, state, and ZIP code are filled in and saved in one go. Anything in the **Unit / Apt** box stays as it was.

![The imported address filled in from a suggestion](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/record-address-filled-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=b147b9d80abffcb41a3b0d524ebea8b6)

Don't see the right address? You don't have to pick one. Type the street address yourself and tap out of the box — what you typed is saved. Scrolling through the suggestions without tapping one doesn't change anything either.

If the property was marked **Needs review** for its address or ZIP code, picking a suggestion that fills in the missing detail clears the notice, just like typing it in.

### Leaving out a service

When you tap **Don't import this service**, the page stays open and a **Not imported** notice explains that the service and its visits will stay out of the import. Nothing else about the customer changes — their contact details, property, and other services still come across.

![A service left out of the import](https://mintcdn.com/lawnstarter/wT-LHJljAPIU6Llf/images/proflow/customer-import/record-service-drop-after-430.png?fit=max&auto=format&n=wT-LHJljAPIU6Llf&q=85&s=b9f6e1d64d15db996299bd6b301ba4ab)

Back on the review screen, the service's row on the customer's card reads **Not imported**, its visits are no longer shown, and it isn't counted in the card's summary line. Later in setup, a service you left out isn't counted on **Match services to your catalog**, and that customer isn't pre-checked for it when you choose who gets each service.

![A customer card with one service left out](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/review-card-dropped-service-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=cafab6a55f1aa1f1749d8950c25f1019)

Changed your mind? Open the service again and tap **Include this service** to bring it and its visits back.

### Fixing a record marked Needs review

A record that needs a second look shows a yellow **Needs review** notice at the top of its page, saying what to check — for example *"The address has no ZIP code in the file — add it before scheduling."*

![A property marked Needs review for a missing ZIP code](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/record-property-flagged-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=a061228936332c580057e783e0c1e96c)

Correct the detail the notice names and the notice goes away as soon as your change is saved. The record's flag on the review screen disappears too, and the **needs review** count in the yellow bar goes down by one. Editing a different detail — say, adding a gate code when the notice is about the address — leaves the notice in place. If the notice doesn't point at a particular detail, any change you make to the record clears it.

**The value is right as it is?** You don't have to change anything. Tap the button inside the notice — **Looks right** on a **Needs review** notice, or **Dismiss** on an **Unreadable** one — and the notice goes away. The record's flag on the review screen disappears and the count in the yellow bar goes down, just as if you'd corrected it. If the import has already run, the notice stays and a message explains that its records can no longer be changed.

![A service marked Needs review, with the Looks right button](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/record-service-flagged-looks-right-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=f85891b1ea18d5b48a55da2e4f8a6e8f)

![The same service after tapping Looks right](https://mintcdn.com/lawnstarter/asexqzZf1j0ml0uL/images/proflow/customer-import/record-service-flag-accepted-430.png?fit=max&auto=format&n=asexqzZf1j0ml0uL&q=85&s=729db111b5aca1712793a8a79f9f96ce)

![The same property after the ZIP code is filled in](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/record-property-flag-cleared-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=6aefff5366ff6108b361ea7162a49f13)

**A notice always sits where you can fix it.** A note about an address, ZIP code, price, frequency, visit length, or visit date belongs on the property, service, or visit that holds that detail — so that's where Jobsflow shows it, even if the AI first attached it to the customer. Occasionally a customer's contact row still carries such a note — for example a missing ZIP code. Open the customer's property and fill in the ZIP: the contact row's flag clears too, and the **needs review** count goes down.

![A customer's contact row flagged for a missing ZIP code](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/review-contact-flagged-for-zip-430.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=b4a174feb03d55240f41292352f5719a)

![The contact row's flag cleared after the ZIP is added on the property](https://mintcdn.com/lawnstarter/a9i3k08iinXu3dBT/images/proflow/customer-import/review-contact-flag-cleared-through-the-property-430.png?fit=max&auto=format&n=a9i3k08iinXu3dBT&q=85&s=bb7f9b9b215191e5d8a5544a41426d91)

> [!NOTE]
>
> The import is the only place a past visit date can be set. Once the import is done, a visit can't be added to a past date.

### Customers you already have

If a customer in your file has the same email, the same name and phone, or the same name and address as someone already in Jobsflow, their record reads **Matched an existing customer** and explains why — for example *"Same name and phone as Marcus Hale."* Matched customers are left out until you decide. **Open customer** shows you the existing customer; **Include** brings this record in as a separate new customer. Nothing is ever merged.

![A record matched to an existing customer](https://mintcdn.com/lawnstarter/COoSJFU9T0HsaEoJ/images/proflow/customer-import/record-duplicate-430.png?fit=max&auto=format&n=COoSJFU9T0HsaEoJ&q=85&s=b05d3680762c10e0c08ec5161e4cff88)

Once you tap **Include**, the record says *"Included — it imports as a new customer, separate from the one it matched."*

![A matched record included as a new customer](https://mintcdn.com/lawnstarter/BkKWCn-7Xd7S8lhP/images/proflow/customer-import/record-duplicate-included-430.png?fit=max&auto=format&n=BkKWCn-7Xd7S8lhP&q=85&s=f27ca91501f8ceb891fdcbcac8678ceb)

## Balances your customers already owe

If your file has a balance column, each customer's amount appears as their **Opening balance** on their contact details, where you can check or change it.

* A **positive** amount (they owe you) becomes a **Balance from before** charge. It waits in [Ready to Invoice](/help/billing/customer-balances#ready-to-invoice) and goes on the next invoice you create for them
* A **negative** amount (you owe them) becomes a **Credit carried over** credit that sits on their account. Nothing is taken off on its own — you [apply it to an invoice](/help/billing/invoices#use-money-held-on-the-customers-account) when you choose
* A blank amount adds nothing

![An opening balance on the review screen](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/04-review-opening-balance-row.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=b1cba20e5e0d64f26d0db9e653267bfb)

So a customer who owed you $85 in your old system owes you $85 in Jobsflow from day one, and it's billed on the next invoice you create and send them.

**Partly paid invoices from your old system.** If your file lists an invoice as partly paid — for example an invoice amount of $170.00 with $50.00 already paid — Jobsflow works out what's still owed for you, so that customer comes across owing $120.00. If your file instead has a **Balance** or **Balance due** column that already shows what's left (say $120.00), that figure is used as it is — nothing is taken off it a second time, even when a paid column sits beside it. Rows marked as fully paid are left out entirely. If the figures on a partly paid row don't add up (say, the paid amount is as much as the invoice itself), that row is left out rather than guessed at, and the customer is marked as needing review with a note like *"The row reads $120 with $120 already paid — check the figures."* Open their contact details to set the right opening balance.

![The balance from before on the customer's draft invoice](https://mintcdn.com/lawnstarter/PqDj4nWMIYiNEsed/images/proflow/white-glove/12-import-balance-on-the-resulting-draft.png?fit=max&auto=format&n=PqDj4nWMIYiNEsed&q=85&s=0f0f21c63f19ec3f01551e9555646b60)

## Your imports

**Your imports** keeps everything you've started. Each card shows the file name, how many records it has, when you started it, and where it stands:

* **Processing** — your files are still being read
* **Waiting for your review** — ready for you to review
* **Importing** — customers are being added
* **Setting up services** — your customers are in, and service setup isn't finished
* **Setting up schedules** — your customers' jobs and visits are being booked
* **Complete** — all done
* **Failed** — something went wrong

![Your imports](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/imports-list-01-list.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=87b83de20a47e25182ce35e7c7b8afb1)

If some records couldn't be imported, the card says so alongside its counts — for example **· 2 not imported**. Open the import's summary to retry them.

![An import with records not imported](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/14-your-imports-not-imported-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=acd83550a2f79a22845eef68e94bf771)

Tap **Resume** to pick up where you left off, **View** to open a completed import's summary, or **Retry** on a failed one.

A completed import's summary is for looking back only — the counts and customers are there, but **Schedule remaining** and **Retry** aren't offered, since that import is finished.

![A completed import's summary](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/08-summary-completed-read-only-430.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=0e538ab041c0e164abd43835d334e635)

If you haven't started an import yet, the list reads **No imports yet** — *"Upload a CSV, a PDF, a text file or a photo of your list and we will bring your customers in."* — with a **Start a new import** button.

![An empty Your imports list](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/imports-list-04-empty.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=8d82df94c6fc98d919924e110f35490b)

**Discard** clears an import you don't want. Jobsflow asks you to confirm first. Customers an import already added stay in Jobsflow — discarding only removes the import from the list, and it can't be resumed. A completed import can't be discarded, and neither can one that's still adding customers.

![Discarding an import](https://mintcdn.com/lawnstarter/s0QnBmG0s_kHiEKd/images/proflow/customer-import/imports-list-02-discard-dialog.png?fit=max&auto=format&n=s0QnBmG0s_kHiEKd&q=85&s=3969c97e1cfce91edbcc73d88283e85a)

## Finding imported customers

On the **Customers** list, open the status filter and check **From an import** to see only the customers that came in through an import. It works alongside the other options — check **Lead** as well, for example, to see imported customers you haven't booked work for yet.

![The From an import filter](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-source-filter/03-from-an-import.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=c3f61367b79e62ab925d07697066a522)

## Tips for best results

**Include column headers in CSV files.** Headers like `First Name`, `Last Name`, `Email`, `Phone`, `Address` help the AI understand each column.

**Name your properties in their own column.** If your file has a column such as **Property name**, **Site**, **Site name**, **Nickname** or **Location name** — *Office*, *Home*, *North lot* — each property comes in with that [name](/help/customers/properties-and-addresses#property-names). Jobsflow never takes a property name from any other column, such as the customer's name or the street.

**Keep services and frequencies in their own columns.** If your list has a **Services** column (with one or more services per customer) and a **Frequency** column such as *Weekly* or *Every two weeks*, Jobsflow brings in each service for that customer on that schedule, and pre-checks them when you set up services.

**Say who gets invoices by email.** If your list has a column such as **Invoice delivery**, **Send invoices by** or **Bill by** that reads *email* for some customers, those customers come in set to get invoices and reports **By email**. Everyone else stays on **By text**, the default. Jobsflow never switches a customer to email just because they have an email address. See [How invoices and reports reach the customer](/help/customers/customer-history#how-invoices-and-reports-reach-the-customer).

**Past visit dates come across as history.** If your list has a column like **Last visit**, **Last service**, **Last mowed**, **Visited**, **Service date**, or **Dates worked**, each date in it becomes a visit already done — one visit per date, so a cell reading *"2026-10-03; 2026-10-10"* brings in two visits. A date with no time is set to 9:00 AM. A **Next visit** or **Next service** column is read as the visit coming up. If Jobsflow had to pick a date out of the column itself, that visit is marked as needing review with a note like *"The visit on Oct 3, 2026 was read from the Last visit column — check the date."*

**Upload related files together.** If your customer data is spread across several files, add them all to one import. The AI reads them together and can match information across files.

**You can always edit later.** Anything that needs fixing after the import can be changed from the customer's page.

## If the import fails

Failures are rare — Jobsflow reports one only when it can't read any customer data at all, for example an empty file or one it can't open. If your file was only partly readable, the import doesn't fail; you'll review everything Jobsflow could read.

When it does happen, the screen reads **Import failed** with a message explaining what went wrong. Tap **Retry import** to read the same files again — no need to upload them a second time.

![A failed import with Retry import](https://mintcdn.com/lawnstarter/Xx1UkReUJafK9cX0/images/proflow/customer-import/upload-06-failed-with-retry.png?fit=max&auto=format&n=Xx1UkReUJafK9cX0&q=85&s=21c33468f1fe587543ad962a5f3b618c)

If you continue to have trouble, [contact support](/help/support/contact-support) and we can help you get your data imported.
