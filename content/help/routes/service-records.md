# Service records

> Document detailed information about completed work

## Overview

Service records let you record structured details about work performed during appointments. Unlike general notes, service records capture specific data points like measurements, materials used, and observations in a consistent, searchable format.

Service records are always linked to a specific appointment, making it easy to track what was done during each visit.

> [!NOTE]
>
> Want to see what a filled-in field log looks like before you record your own? In the [demo account](/help/getting-started/exploring-a-demo), a customer's most recent completed visit already carries service records for that trade — pool chemistry readings and applications, lawn materials, or a handyman's notes and parts — visible on both the job detail and the property's **Service Records** page.

## Types of service records

Every record carries a badge naming its kind, so a visit's field log reads at a glance.

![The four kinds of service record on a property's Service Records page](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/01-all-record-types.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=fdf9610d98f1325cc5b5a5cfd5cefee3)

### Observations

General notes about what you noticed during the visit:

* Pool condition ("Pool water is crystal clear")
* Issues found ("Found minor algae buildup in corners")
* Customer requests ("Customer asked about weekly service")
* Weather conditions affecting service
* Equipment status notes

### Chemical readings

Track chemical test results and measurements:

* pH levels
* Chlorine levels (free, total, combined)
* Alkalinity
* Hardness
* CYA (Cyanuric Acid)
* Other water chemistry readings

Each reading includes:

* Reading type (what was measured)
* Value (numeric measurement)
* Unit (pH, ppm, etc.)
* Optional notes

![Chemical reading records on the list](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/02-type-filter-chemical-reading.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=1bff8b6f811369b8fc22084937deccc0)

### Chemical applications

Document chemicals or products added during service:

* Pool shock
* Chlorine tablets
* Muriatic acid
* pH increasers/decreasers
* Algaecides

Each adjustment includes:

* Chemical name
* Amount added
* Unit (lbs, oz, fl oz, gal, qt, ppm)
* Optional notes about where/why applied

These carry a **Chemical Application** badge on the list.

### Materials

Track other materials or supplies used on a completed appointment:

* Parts installed (e.g., "Filter cartridge")
* Equipment replaced
* Supplies consumed (not chemicals)
* Amount and unit (unit, lbs, oz, gal, bags, cu yd, qt, tons)
* Optional notes

![Material records on the list](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/03-type-filter-material.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=37f42893eac60e50fe58bb032d8a8378)

> [!NOTE]
>
> Materials recorded here are a note to yourself, not a charge. For anything you want the customer billed for, add it to the visit as a [charge](/help/routes/visit-charges) instead.

When the same material is recorded on two or more visits and isn't in your [material library](/help/getting-started/material-library#suggestions-from-your-crews-visits) yet, Jobsflow suggests adding it there.

## How service records get created

There are two ways a record lands on a visit, and neither one is a form you fill in by hand.

### From your notes, with AI Assist

Write what you did in plain language — in the visit's [notes pad](/help/routes/job-notes-and-photos#the-visit-notes-pad) while you work, or in **Visit notes** on the completion form — then tap **AI Assist** (✦). Jobsflow reads your text and pulls the records out of it.

A note that parses well:

> "pH was 7.2, chlorine at 3 ppm. Added 2 lbs shock. Pool looked clear, no algae."

becomes four records:

* Reading: pH → 7.2 pH
* Reading: Chlorine → 3 ppm
* Adjustment: Shock → 2 lbs
* Observation: "Pool looked clear, no algae"

They appear on the completion form under **Records from your notes**, one row each, so you can check them before they're saved.

![The parsed records review list](https://mintcdn.com/lawnstarter/YowRN0-SlRayBNlN/images/proflow/complete-visit-form/03-review-list.png?fit=max&auto=format&n=YowRN0-SlRayBNlN&q=85&s=d632dc95aa9b46d7d19a76bd84c27a36)

Each row leads with what kind of record it is — **Reading**, **Adjustment**, **Material** or **Observation** — followed by the fact itself. Two buttons sit on every row:

* **Edit** (pencil) opens that one record on its own screen. Correct the value and tap **Done**.
* **Remove** (✕) drops it before it's saved.

![Editing a parsed record](https://mintcdn.com/lawnstarter/YowRN0-SlRayBNlN/images/proflow/complete-visit-form/04-edit-record.png?fit=max&auto=format&n=YowRN0-SlRayBNlN&q=85&s=9cce895ddaf5205215d8788a78040bd4)

![The record after editing](https://mintcdn.com/lawnstarter/YowRN0-SlRayBNlN/images/proflow/complete-visit-form/05-record-edited.png?fit=max&auto=format&n=YowRN0-SlRayBNlN&q=85&s=4ba6d0f50495bb7ae3b44dd37fe2d0cd)

> [!NOTE]
>
> Check the parsed rows before you complete. This is the moment to correct a reading — once the visit is complete, the records are a fixed part of its history.

### From a checklist

When a checklist question is marked **Include in service record**, its answer is saved as a record automatically when you complete the visit — a numeric "pH" answer becomes a chemical reading without you entering it twice. This is how pool chemistry reaches the service history on accounts using the Jobsflow pool checklists.

See [Answers that become service records](/help/checklists/completing-checklists#answers-that-become-service-records).

> [!NOTE]
>
> If AI Assist already drafted a record for the same reading, Jobsflow saves it **once** — and keeps the version you reviewed on the completion form, including any correction you made. See [One record per reading, even with AI Assist](/help/checklists/completing-checklists#one-record-per-reading-even-with-ai-assist).

## What each type holds

### Observation

* **Notes** — what you observed

### Chemical reading

* **Reading type** — what was measured (pH, Chlorine, Alkalinity, and so on)
* **Value** — the numeric measurement
* **Unit** — set from the reading type (pH, ppm)
* **Notes** — optional context

### Chemical application

* **Chemical name** — what you added
* **Amount** and **Unit** — how much (lbs, oz, fl oz, gal, qt, ppm)
* **Notes** — optional context

### Material

* **Product name**, **Quantity** and **Unit** (unit, lbs, oz, gal, bags, cu yd, qt, tons)
* **Notes** — optional context

> [!NOTE]
>
> **Materials you want to charge for aren't service records.** Add them to the visit as a [charge](/help/routes/visit-charges) — a name and a price — so they reach the customer's invoice. Service records are your own history of the work, not a billing tool.

## Records are fixed once the visit is complete

Completing a visit locks its records, the same way it locks its checklist answers. They become the permanent account of what happened on that day.

If you spot a mistake immediately after completing, you can still reopen the visit's **checklists** while the report is unsent — see [Going back in to fix a checklist](/help/routes/completing-jobs#going-back-in-to-fix-a-checklist). Otherwise, record the correction as an observation on the next visit so the history shows both what was measured and what was found later.

> [!NOTE]
>
> **Service records don't apply to [marketplace jobs](/help/marketplace/marketplace-jobs).** Those visits are worked and completed in the marketplace app, so there's no Jobsflow completion for records to be filed against. Keep your notes for a marketplace visit on the customer or property instead — see [Marketplace customers](/help/marketplace/marketplace-customers#notes).

## Viewing service records

Service records appear in multiple places:

### On the property's Service Records page

Every property has a **Service Records** page listing every record captured there, with filtering and search.

To open it:

1. Go to the customer's page
2. Find the property in the Properties section
3. Tap **Service Records** on the property page

![Service records list](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/01-all-record-types.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=fdf9610d98f1325cc5b5a5cfd5cefee3)

Records appear as a list of cards. Each card shows:

* A **type badge** (Observation, Chemical Reading, Material Used, or Chemical Application)
* The main information (reading value, material used, observation text, etc.)
* Which service the record belongs to
* When the work was recorded and who recorded it

Records are ordered by most recent first, making it easy to see the latest activity.

![Ordered recent first](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/11-ordered-recent-first.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=19081146d983ce108af5386f28da6a82)

> [!NOTE]
>
> The filtering and search controls stay visible at the top of the page while you scroll through records. This sticky behavior lets you refine your search without scrolling back up, making it faster to find what you need.

### Date separators

The list groups records under date headings (e.g., "Feb 4, 2026"), with a new heading each time the date changes as you scroll.

![Date separators](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/09-date-separators.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=2bc04354485de12c0a22bebe6fb480dc)

This makes it easy to scan through records and understand when work was performed.

## Filtering and searching

### Filter by type

Use the type dropdown to show only specific types of records:

* All Types (default)
* Observation
* Material Used
* Chemical Reading
* Chemical Application

![Filter by chemical reading](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/02-type-filter-chemical-reading.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=1bff8b6f811369b8fc22084937deccc0)

![Filter by material](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/03-type-filter-material.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=37f42893eac60e50fe58bb032d8a8378)

### Search records

Use the search box to find records by:

* Notes or descriptions
* Service name
* Property address
* Measurement names (e.g., "pH", "chlorine")
* Material or chemical names
* Any text in the entry details

![Search by notes](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/05-search-by-notes.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=4d07e7c055a8fa2f9007019953d903d1)

The search updates instantly as you type. If no records match your search, you'll see a helpful message.

![No search results](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/service-records-table/06-search-no-results.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=677c6907fdb6ca6931d37fe389eb57c4)

### Combine filters

You can use both type filtering and search together to narrow down exactly what you're looking for.

![Combined type and search](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/07-type-and-search-combined.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=b5b84a5e2ba299ae6da517d64a06fbf9)

### Date range filtering

Use the date picker to filter records by date range. Pick a start and end date, or choose one of the built-in presets (such as this week, this month, or year to date) to quickly narrow the list to a specific time period. Leave the range empty to show all records.

![Year to date filter](https://mintcdn.com/lawnstarter/iWqXd3G0jMxkVqVZ/images/proflow/service-records-table/08-date-range-year-to-date.png?fit=max&auto=format&n=iWqXd3G0jMxkVqVZ&q=85&s=577d3fca947a8efd943e2c0bf9e8c61d)

This is especially useful for:

* Reviewing recent work for quality control
* Generating reports for specific time periods
* Finding records from a particular service visit
* Tracking trends over time

### Empty states

If no records match your filters, you'll see a message explaining what to do next.

![Empty state after filtering](https://mintcdn.com/lawnstarter/2PpHg5-5Cwmh3AXw/images/proflow/service-records-table/04-type-filter-empty.png?fit=max&auto=format&n=2PpHg5-5Cwmh3AXw&q=85&s=e155e2b98e9081f72f9f4f60f726de6b)

![No records yet](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/service-records-table/10-empty-state.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=02e4bc7d7a715b6ee7f104475bb5d3ba)

## Best practices

**Be consistent**: Use the same terminology and units across entries. For example, always use "pH" (not "ph" or "PH") and "ppm" for chlorine readings. This makes historical data easier to review.

**Use AI parsing**: Write natural notes and let AI create the entries. It's much faster than manual entry and reduces data entry errors.

**Record measurements before and after**: For chemical readings, note values before and after adjustments to track changes and validate your work.

**Document issues**: Use observations to record problems found, even minor ones. This helps identify recurring issues and demonstrates thoroughness.

**Track all materials**: Record everything used, not just chemicals. This helps with inventory management and can support billing for materials.

**Review before completing**: Check parsed entries for accuracy before clicking Complete. AI is good but not perfect - always verify the extracted data.

**Be specific with service records**: Instead of "Fixed pump", write "Replaced impeller seal on main circulation pump". Specific details help with warranty tracking and future troubleshooting.

## Service records vs. notes

**Service records** are for structured, searchable data:

* Chemical readings and test results
* Chemical applications and treatments
* Materials and parts used
* Specific observations about service conditions

**Notes** are for unstructured information:

* General customer preferences
* Access instructions
* Long-form documentation

(Visit photos aren't notes either — they live on the [Before photos and After photos](/help/checklists/system-checklists#before-photos-and-after-photos) checklists.)

See [Adding notes](/help/customers/adding-notes) for working with notes.

## Why use service records

**Consistency**: Structured data ensures information is recorded the same way every time, making it easy to compare across visits.

**History**: View trends in measurements over time to identify patterns and make better service decisions.

**Accountability**: See exactly what was done during each visit, who did it, and when.

**Efficiency**: AI parsing makes data entry fast and easy - just write notes naturally and let the system structure them.

**Searchability**: Find specific information quickly by searching across all entries for a customer or property.

**Professionalism**: Detailed service records demonstrate thoroughness to customers and support premium pricing.
