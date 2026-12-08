# Managing quotes

> Send quotes, track the answer, and turn a yes into a job

## The quote book

Every quote you start lives on the **Quotes** screen from the moment it's created — see [Creating quotes](/help/customers/creating-quotes) for building one. This page covers everything after that: getting it in front of the customer, recording the answer, and what happens when they say yes.

## The Quotes screen

Open **Quotes** from the navigation drawer, or tap the **Draft quotes** row on [Home](/help/getting-started/homebase). The header shows how many quotes are open, and an **Add** button starts a new one.

Open quotes are grouped by where they've got to:

| Group | What it means |
| - | - |
| **Draft** | Written but not sent yet |
| **Sent** | The customer has the link and hasn't answered |

Each row shows the quote name (with **+ 1 more** when it holds several services), the customer, the amount due on the first invoice, **+ recurring** when anything repeats after that, and the **Valid until** date.

![Open quotes grouped by stage](https://mintcdn.com/lawnstarter/fyf-V4hiUxa4K-D7/images/proflow/quotes-screen/01-open-groups.png?fit=max&auto=format&n=fyf-V4hiUxa4K-D7&q=85&s=5fe87b0811fac8c7a97e4a4407373112)

A quote with a [season contract](/help/scheduling/contracts#quoting-a-contract) reads the whole contract price and how many payments it's split into — for example **\$1,500.00** and *contract · 4 payments* — instead of the first payment and **+ recurring**.

![A contract quote on the Quotes list](https://mintcdn.com/lawnstarter/W0Xk7_XV707AmmoR/images/proflow/quotes-screen/contract-row-price-and-payments.png?fit=max&auto=format&n=W0Xk7_XV707AmmoR&q=85&s=a13dee6195465560fcd0dc03b00bf72a)

Tap anywhere on a row to open the quote. **Back** returns you to the list.

![A quote opened from the list](https://mintcdn.com/lawnstarter/EVY78g3XByvg5xiH/images/proflow/quotes-screen/05-quote-page.png?fit=max&auto=format&n=EVY78g3XByvg5xiH&q=85&s=0c2388cb09e069785da40cf8e52f5854)

### Show closed

Finished quotes sit behind the **Show closed** toggle, each wearing its outcome:

* **Accepted** — with the date
* **Declined** — with the reason and any comment the customer gave
* **Expired** — the valid-until date passed without an answer

![Closed quotes and their outcomes](https://mintcdn.com/lawnstarter/fyf-V4hiUxa4K-D7/images/proflow/quotes-screen/02-closed-outcomes.png?fit=max&auto=format&n=fyf-V4hiUxa4K-D7&q=85&s=adb6a2f6a897cb6f93daf66ad1285d4f)

### Search

The search box matches on **any** service on a quote, not just the quote's name — so searching "Hedge" finds a quote called "Lawn Mowing – Weekly" that has hedge trimming on it.

![Searching by a service inside a quote](https://mintcdn.com/lawnstarter/wzQSKg80XpIZYzq9/images/proflow/quotes-screen/03-search-by-any-service.png?fit=max&auto=format&n=wzQSKg80XpIZYzq9&q=85&s=4cda1f469d60e2f3ab71a95bf13b5c68)

If nothing matches you get **No quotes match** and a nudge to try a different search or check **Show closed**.

![No results](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quotes-screen/04-empty-state.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=43bdaac23815380dfa217fc16863c803)

## Sending a quote

A quote needs at least one service on it before it can go out. When it's ready, tap **Send Quote**.

![Reviewing a draft before sending](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-send/01-draft-proposal-review.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=6b105b939bfd3171e6a2dbe18e9d0b7f)

A message composer opens with the customer's unique quote link already written into it:

* **Send text** or **Send SMS** — sends the message when a phone number is on file. Which one you see depends on your account; see [Texting your customers](/help/customers/texting-customers)
* **Copy** — copies the message and link to your clipboard, to paste wherever you like

![The message composer with the quote link](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-send/02-sms-modal.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=b385499d55e08d6e99fe504707ef9b0f)

### Emailing the quote instead

When [Jobsflow sends your emails](/help/getting-started/settings#proflow-sends-emails-on-my-behalf) and the customer has an email address on file, the sheet also shows a **Send as** switch with **Text** and **Email**. It starts on **Text**.

![The Send as switch on Text](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-send/04-send-as-text.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=6229d9b30986677f0b329f9f83159fdc)

Tap **Email** to send the same message by email instead. The sheet shows who it's going to (*To:* and the customer's email address), and the button changes to **Send email**. A short line explains: *Jobsflow emails this from its address, signed with your business name and contact details.* The customer gets an email with the subject *Your quote from \[your business name]* and the quote link inside.

![The Send as switch on Email](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-send/05-send-as-email.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=070e2b9641fd88dc872e6a123e876055)

> [!TIP]
>
> Email is handy when a customer can't open a texted link — some phones turn off links in texts from numbers they don't recognize.

When the email goes out, a green toast confirms it — for example *Email sent to Sarah.* If it can't be sent, a red message says why (for example, the customer has no email address on file) and the sheet stays open so you can try again, switch back to **Text**, or use **Copy**.

> [!NOTE]
>
> You won't see **Send as** when your phone does the texting (**Send SMS**), or when the customer has no valid email address — add one to the customer's profile first.

The quote moves to **Sent** when you tap **Send text** (or **Send SMS**), **Send email**, or **Copy** — just opening the composer and closing it leaves the quote as a draft. Its Activity records how it went out: *Sent — you texted \[name] the link*, *Sent — you emailed \[name] the link*, or *Sent — you copied the link for \[name]*. The main button then becomes **Send again** — same link, same composer — so you can re-share it whenever the customer loses it.

![A sent quote](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-send/03-proposal-sent.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=45eee347a14612d8d5ce51cab5c5e368)

> [!NOTE]
>
> The customer link only exists once the quote is sent. There's no link to share on a draft.

## What the customer sees

The link opens without any login. The customer sees:

* Your business name and contact details
* Their name and property address
* The message you wrote at the top
* Every service with its price, cadence, and any line items
* Discounts, spelled out with the label you gave them
* Any deposit you require, under the first-invoice figure — *Deposit due on approval · 25% (\$100.00)*
* **Tax** and the total, when a tax rate is set
* The valid-until date
* **Assessment photos** — when the quote came from an [assessment](/help/customers/assessments), the photos you chose under [Photos on this quote](/help/customers/creating-quotes#choosing-the-photos-on-the-quote), each with its caption. Unless you change it, that's your site photos and the photos the customer sent you. The words of your private assessment notes never appear here, and a photo from your notes only shows if you checked it

![The customer's view of a sent quote](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/01-sent-quote.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=193eceda63b5b8cc5158458f3300338d)

### They approve

The customer taps **Approve** and confirms the total.

![The approve confirmation](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/02-accept-confirmation.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=6a9b577af575d6561d3ada3d4da20ad1)

They see a "Quote Approved!" message, and in Jobsflow the quote flips to **Accepted** and the job is created. The quote's Activity names the jobs it created as links, so you can open each one straight from the quote.

![The approved state the customer sees](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/03-accepted-state.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=362b817f8ceb3974d494b10fa07e5937)

#### When the quote requires a deposit

If you [required a deposit](/help/customers/creating-quotes#requiring-a-deposit), the approve confirmation tells the customer up front — *A \$100.00 deposit is due now — you'll be taken to its invoice to pay it.*

![The approve confirmation with a deposit](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/quote-deposit/02-approve-confirmation.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=a640717a2ea8b456bb1b2c96e411b731)

When they confirm, Jobsflow sends the deposit as its own invoice and takes the customer straight to it, so they can pay it right away.

![The deposit invoice the customer lands on](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/quote-deposit/03-deposit-invoice.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=927deaaed92babb9b88419ed75f8b46c)

If they leave without paying, their quote page keeps a link in the approved banner — *A \$100.00 deposit is waiting — view the invoice to pay it* — until it's paid.

![The approved quote with the deposit link](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/quote-deposit/04-approved-with-deposit-link.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=f0136633f7ff57da07e306a9fec1a075)

On your side, the accepted quote shows a line under the outcome — **Awaiting $100.00 deposit** while it's owed, **$100.00 deposit paid** once it's paid. Tap it to open the deposit invoice. Once the deposit is paid, it comes off the job's first invoice — see [Deposits on an invoice](/help/billing/invoices#deposits-on-an-invoice).

If the deposit still isn't paid when you send the invoice for the job's work, Jobsflow withdraws it so the customer isn't asked for the same money twice. The line then reads *\$100.00 deposit withdrawn · billed on Invoice #00068* and opens the job's invoice. The customer's link to the old deposit invoice tells them it's no longer due and points them to the new one. See [An unpaid deposit when the work is sent](/help/billing/invoices#an-unpaid-deposit-when-the-work-is-sent).

### They decline

The customer taps **Decline** and picks a reason — too expensive, found another provider, no longer need the service, timing doesn't work, or other.

![The decline options](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/04-decline-modal.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=8a1b229b954b528a307c056fba2b5762)

![The declined state the customer sees](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/05-declined-state.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=785db4625d9d38640dd77036afd5ee28)

### The quote expires

The customer can still answer all through the **Valid until** day. At midnight at the end of that day — midnight in your business's time zone — the quote expires, and the approve and decline buttons are replaced with a notice asking them to get in touch for an updated quote.

![An expired quote](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote/06-expired-state.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=5bf2ce0d7ecfafeb0cfee55e2386f7da)

## Recording the answer yourself

Customers say yes on the phone, at the door, or by text as often as they do through the link. Both outcomes are recorded from the **More** menu on the quote.

### Mark it accepted

Open **More** and choose **Mark accepted**.

![The More menu on a sent quote](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted/02-more-sheet.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=f4ffb9c67f493e584dc7245bc66a1a81)

A sheet spells out exactly what's about to happen before you commit — the job it creates, the amount, and the first visit it books if the service has a start date. It says plainly that **there is no undo**.

If the quote has a subscription service, the sheet also carries a **How this plan bills** note — the amount and billing day, that the first charge is added as soon as you accept, and that nothing goes to the customer until you send it. A quote with more than one subscription service gets one note per plan, each titled with the service's name (*How Weekly Pool Service bills*). The confirmation message after you accept repeats the same sentences; with two or more plans it reads *Each plan's first charge is added now.*

![The consequence sheet](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted/03-consequence-sheet.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=95ecdaa9d1cfe360178c1a45064af50a)

Confirm, and:

* The quote becomes **Accepted**, stamped *Marked accepted by you* with the date
* A **job** is created carrying the quote's pricing, billing, and cadence
* The first visit is booked automatically when the service had a start date on it, at the time you set on the quote in your business's own time zone. That visit's date becomes the job's start date
* A repeating service (weekly, every two weeks, and so on) also gets its upcoming visits put on the calendar, following the job's schedule from that first visit
* If your business has more than one crew, the booked visits come in **unassigned**, so nothing lands on a crew by guesswork. They show up under [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew), where assigning a crew to the first one gives the whole chain that crew at once (**Assign to all future service appointments** starts out on)
* If the quote requires a deposit, the deposit invoice is created and marked sent — no message goes to the customer, so collect it and [record the payment](/help/billing/tracking-payments) yourself

![The accepted outcome](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted/04-accepted-outcome.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=e69ad074c9daceed3e334ba328c3e9ea)

> [!NOTE]
>
> The record notes that *you* marked it accepted, rather than the customer doing it themselves — so the history stays honest about where the yes came from.

#### What the sheet tells you about visits

The line about booking changes to match what's actually on the quote, so you know before you confirm whether anything lands on the calendar:

| What's on the quote | What the sheet says |
| - | - |
| One service with an upcoming start date | *Books the first visit for Jun 14, the date on this service* |
| One service that repeats on chosen days that skip its start date | *Books the first visit for Nov 19 — Nov 18 is a Wednesday* |
| Several services, all dated | *Books each service on the start date you set for it* |
| Several services, all dated, and one repeats on chosen days that skip its start date | *Books the first visit of each service on or after the start date you set for it* |
| Some dated, some not | *2 of 3 services have an upcoming start date and book on it. The rest go to Needs scheduling* |
| Some dated, some not, and one repeats on chosen days that skip its start date | *2 of 3 services have an upcoming start date and book their first visit on or after it. The rest go to Needs scheduling* |
| No start dates at all | *No service on this quote has a start date, so the work goes to Needs scheduling* |
| Dates that have already passed | *No service on this quote has an upcoming start date, so the work goes to Needs scheduling* |

A service that [repeats on chosen days](/help/scheduling/repeating-on-chosen-days#choosing-days-on-a-quote) books its first visit on the first chosen day on or after its start date. So a Mon & Thu service dated Wednesday, Nov 18 books Thursday, Nov 19, and the sheet names that day.

> [!NOTE]
>
> **A date that's already gone by books nothing.** Rather than quietly putting a visit in the past, Jobsflow sends that job to **Needs scheduling** and tells you so on the sheet.

#### Accepting a quote with no dates on it

You don't have to put a start date on a service before you can accept the quote — plenty of work gets a yes before you know when you can get to it.

![A sent quote with no start date on its service](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted-dateless/01-sent-dateless-quote.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=7beef2a230bf48b57e04750477c1f5ab)

The sheet tells you up front that nothing will be booked: *No service on this quote has a start date, so the work goes to Needs scheduling.*

![The consequence sheet on a quote with no start date](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted-dateless/03-consequence-sheet.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=5d0cb7514282e1e71fb3447153236f73)

Confirm and the job is still created with all its pricing and cadence — it just doesn't have a visit yet. A confirmation says *Jobs created — they're in Needs scheduling on Home*, and the quote shows its **Accepted** stamp and pricing as usual.

![The accepted quote and the Needs scheduling confirmation](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-accepted-dateless/04-accepted-outcome.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=d62ce87a2577c36548cd16be9a2e5b00)

Pick the work up from the **Needs scheduling** row on [Home](/help/getting-started/homebase#needs-scheduling) whenever you're ready to put it on the calendar.

> [!WARNING]
>
> **Every service needs a price before you can accept.** A quote can never become a \$0.00 job, so **Mark accepted** stays out of the **More** menu until every service on the quote is priced.

### Mark it declined

Open **More** and choose **Mark declined — customer said no**.

![Mark declined in the More menu](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-declined/02-more-sheet.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=0264fc2a86c69e01c679064a9f2111be)

Pick a reason and, if it's useful later, type what they actually said.

![Recording the reason](https://mintcdn.com/lawnstarter/Xf8H_1ZZglMJznI3/images/proflow/quote-mark-declined/03-consequence-sheet.png?fit=max&auto=format&n=Xf8H_1ZZglMJznI3&q=85&s=9a021371a5f9cd75563824a0f51be3dd)

The quote becomes **Declined** and carries the reason and your comment on its face.

![A declined quote](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-declined/04-declined-quote.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=473214a5c4ee5f185a5db66e43cbacd1)

It moves off your open list and files under **Show closed** with its outcome line.

![The declined quote under Show closed](https://mintcdn.com/lawnstarter/-jPh00VxIjDO8tvQ/images/proflow/quote-mark-declined/05-quotes-show-closed.png?fit=max&auto=format&n=-jPh00VxIjDO8tvQ&q=85&s=96b9a32a8d3bad399ae68c9e9fa5fe30)

## Editing a quote

**To change a service** — its name, price, cadence, discount, or line items — tap the service row on the quote. See [Adding services to the quote](/help/customers/creating-quotes#adding-services-to-the-quote).

**To change the quote's terms** — the valid-until date — tap **Edit**. The sheet reminds you that *edits here touch only this quote; your default terms live in settings.*

![The Edit quote sheet](https://mintcdn.com/lawnstarter/IMUUqxnqR1inQVMe/images/proflow/assessment-quote-flow/06-quote-edit-sheet.png?fit=max&auto=format&n=IMUUqxnqR1inQVMe&q=85&s=adc42f2e7ba999c211a022eb7f1f0ac6)

### Editing after you've sent it

You can still edit a sent quote, but never silently. The sheet warns you up front: *This quote is already sent. Saving marks it Updated for the customer, and you'll get the link to re-share.*

![Editing a quote that's already sent](https://mintcdn.com/lawnstarter/wu94PDTo_YMi7nhC/images/proflow/proposal-edit/05-sent-proposal-edited.png?fit=max&auto=format&n=wu94PDTo_YMi7nhC&q=85&s=22d21faeb49f6667661701c756b7a49f)

After saving, Jobsflow offers the link straight away — *You changed a sent quote — re-share so nothing is silent.* The quote wears an **Updated** badge so you can see at a glance that the customer's copy has moved on.

![The re-share offer after editing a sent quote](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-edit/06-sent-proposal-reshare-offer.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=795722f2f2162d5b280ce9f8b063131b)

### Accepted quotes can't be edited

Once a quote is accepted the **Edit** button disappears. The acceptance captured what the customer agreed to, so it stays exactly as it was — change the **job** it created instead.

![An accepted quote with no Edit button](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/proposal-edit/07-accepted-no-edit.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=dd4a1d25bca4b2ba82245d440886c02c)

## Reviving a declined or expired quote

A no isn't always final. On a **declined** or **expired** quote, tap **Revise quote**. The same quote returns to **Draft** with a fresh valid-until date and your current default terms, ready to re-price and send again.

The decline reason clears off the quote's face but stays in its activity history, so you keep the record of what happened without carrying it into the new conversation.

> [!NOTE]
>
> Revising works on declined and expired quotes only. Accepted quotes stay put — their changes belong to the job they created — and drafts and live sent quotes are simply edited in place.

## Archiving a quote

Archiving removes a quote for good — use it for a quote you never want to see again, such as a draft you started by mistake or work the customer went elsewhere for. Open **More** and choose **Archive**.

![Archiving from the More menu](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/quote-archive/02-more-sheet.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=766bc601637afefd4203a0f64edb1945)

The **Archive this quote?** sheet tells you what happens: the quote won't show on Home, Quotes or the customer's page, and if it came from an assessment that's still open, that assessment closes. You can add an optional reason, then tap **Archive quote** — or **Keep it** to back out.

![The archive confirmation](https://mintcdn.com/lawnstarter/blzkcW5ftR1xG6rQ/images/proflow/quote-archive/03-confirmation-sheet.png?fit=max&auto=format&n=blzkcW5ftR1xG6rQ&q=85&s=7515322738c92f02b43f91abf76f01bd)

You land back on **Quotes**, which says **That quote was removed**. The quote doesn't appear in any group — not even under **Show closed** — and it no longer counts toward Home's draft quotes.

![Quotes after archiving](https://mintcdn.com/lawnstarter/wu94PDTo_YMi7nhC/images/proflow/quote-archive/04-quotes-removed.png?fit=max&auto=format&n=wu94PDTo_YMi7nhC&q=85&s=12805d0601fb5bbc4a5b5fb805ad405e)

![Show closed no longer lists the archived quote](https://mintcdn.com/lawnstarter/wu94PDTo_YMi7nhC/images/proflow/quote-archive/05-quotes-show-closed-without-it.png?fit=max&auto=format&n=wu94PDTo_YMi7nhC&q=85&s=66b53fd45eb6bd8acdf012fcf33dc9b0)

If the customer opens their link to an archived quote, they see **This quote is no longer available** and a button back to their page — never the price or an Approve button.

> [!WARNING]
>
> Archiving can't be undone. Accepted quotes can't be archived at all — they're the record behind the job they created.

## Quote statuses

| Status | What it means |
| - | - |
| **Draft** | Being built. Not visible to the customer. Can be edited or sent. |
| **Sent** | The customer has the link. Can still be edited, which marks it **Updated**. |
| **Accepted** | Agreed. A job was created; the first visit is booked if a start date was set, and any deposit was invoiced. Can't be edited. |
| **Declined** | Turned down, with a reason. Can be revised back to Draft. |
| **Expired** | The valid-until date passed with no answer. Can be revised back to Draft. |

> [!NOTE]
>
> **Expired** isn't a status you set — Jobsflow works it out from the valid-until date. Extend the date (or revise the quote) and it's live again.

## Best practices

**Write the message.** The line at the top of the quote is the one thing the customer reads before the numbers. Use it to say why this option.

**Set a realistic valid-until date.** It creates a natural reason to follow up, and protects you when your own costs move.

**Record the answer, however it arrives.** Marking a quote accepted or declined keeps the Quotes screen honest and your history worth reading.

**Revise rather than rebuild.** A declined quote that comes back to life keeps its whole story attached.

## Next steps

* [Creating quotes](/help/customers/creating-quotes) — build the quote and price the work
* [Working assessments](/help/customers/assessments) — when you need a look first
* [Managing services](/help/customers/managing-services) — the job a quote becomes
* [Creating appointments](/help/scheduling/creating-appointments) — schedule the work
