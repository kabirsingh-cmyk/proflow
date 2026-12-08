# Rebalancing the day

> Move work between crews so one day isn't overloaded while another is light

## What this is

Reordering fixes the order of one crew's stops. Sometimes that isn't the problem — one crew has eleven jobs and finishes at seven, the other has four and is done by one. **Rebalance this day** looks at every crew at once and proposes moving jobs between them so the day is shared out and the total driving comes down.

Nothing changes until you say so. You get a full preview first.

> [!NOTE]
>
> Rebalancing is only offered on teams with **more than one crew**, and only to people whose role lets them plan routes for all of them. See [Roles and permissions](/help/team/roles-and-permissions).

## Open it

Two places open the screen directly:

* **Schedule → Day view → ⋯ More → Rebalance this day**

  ![The day's More sheet](https://mintcdn.com/lawnstarter/0NW5tvBQCtbtDP-b/images/proflow/schedule-today/27-day-more-sheet-430.png?fit=max&auto=format&n=0NW5tvBQCtbtDP-b&q=85&s=0605c4c746a1667289394369a4a09ba0)

* **The day note** on the Day view, when a crew's day won't fit its hours and no reordering would help — the note's verb reads **Rebalance**

> [!NOTE]
>
> A *"runs late"* row in [Plan your day](/help/scheduling/plan-your-day) on Home that can't be fixed by reordering takes you to that day on the Schedule, but doesn't open the rebalance screen by itself yet. From there, tap **⋯ More → Rebalance this day**.

## Reading the proposal

The screen is headed **Balance workload across crews**, with one sentence saying what the change is worth — *"Saves 52 min total drive time by rebalancing jobs evenly across crews."* If the shuffle costs driving rather than saving it (which happens when you're evening out the workload rather than shortening the day), the sentence says that honestly instead: *"Adds 12 min total drive time…"*.

![The rebalance proposal](https://mintcdn.com/lawnstarter/LgbR6nadIV5-21Yu/images/proflow/rebalance-day/01-three-jobs-move-430.png?fit=max&auto=format&n=LgbR6nadIV5-21Yu&q=85&s=0032a80c1ee68394d0815d522e885ba8)

Underneath, one row per crew shows both sides of the change: how many jobs each crew has now and would have after, and what time each would finish. If the proposed route would push a crew past its **End time**, its row says so — *"New route runs 40 min past 5:00 PM."* A crew with no **End time** set never gets this warning; its row shows only the finish time before and after, so give the crew an End time on its [crew page](/help/getting-started/adding-crews#working-hours) if you want Jobsflow to flag a long day.

![A crew whose new route would run past its end time](https://mintcdn.com/lawnstarter/6LLQnwgmtgkDbP6O/images/proflow/rebalance-preview/09-sams-new-route-runs-past-end-time-430.png?fit=max&auto=format&n=6LLQnwgmtgkDbP6O&q=85&s=949185f39ceb0ff818d4f7845de4692f)

![The same proposal on a computer](https://mintcdn.com/lawnstarter/6LLQnwgmtgkDbP6O/images/proflow/rebalance-preview/10-sams-new-route-runs-past-end-time-desktop.png?fit=max&auto=format&n=6LLQnwgmtgkDbP6O&q=85&s=205b4f3ffa2593b285c790114829548a)

### List and Map

A toggle switches between two ways of reading the same proposal, with the count beside it — *"4 jobs move"*.

* **List** — one card per job that would move, with the handover line on it: *"Alex → Sam"*.
* **Map** — both crews' routes after the change, each job drawn in the colour of the crew taking it.

![The map view of the rebalance](https://mintcdn.com/lawnstarter/mycj8XqaUB14OrTJ/images/proflow/rebalance-day/03-map-430.png?fit=max&auto=format&n=mycj8XqaUB14OrTJ&q=85&s=ecaf96c99d9d3d05d4783b94bcbe9d7a)

## Leaving a job out

Some jobs shouldn't move — the customer knows your driver, the crew has the equipment, whatever the reason. Tap the **✕** on a job card and Jobsflow keeps it where it is and works the rest of the day out again. The card then reads *"Stays with Sam"* instead of showing a handover, and every total above it restates itself — the headline saving included, which is worked out again for just the jobs still shown moving.

![Leaving a job out](https://mintcdn.com/lawnstarter/LgbR6nadIV5-21Yu/images/proflow/rebalance-day/02-exclude-hovered-430.png?fit=max&auto=format&n=LgbR6nadIV5-21Yu&q=85&s=4a6edfd273f1fa8207eafd0909c9a847)

![Two jobs left out, the totals restated](https://mintcdn.com/lawnstarter/LgbR6nadIV5-21Yu/images/proflow/rebalance-day/04-two-left-out-430.png?fit=max&auto=format&n=LgbR6nadIV5-21Yu&q=85&s=7d3a13eaaae7775c4424268e07f6d476)

Tap the **✕** again to put a job back. If you leave every moving job out there's nothing to apply, and the summary says so: *"Nothing moves. Put a job back to see what rebalancing would save."*

> [!NOTE]
>
> Jobsflow balances at most three crews in one pass. With a bigger fleet it works in groups and tells you which crews this proposal covers: *"Balancing Alex, Sam and Jordan. Add more crews and Jobsflow balances them in groups of three."*

## Applying it

* **Apply to 4 jobs** writes the change — the jobs move to their new crews and every affected stop is re-timed.
* **Keep current route** closes the screen and writes nothing.

After applying, a message confirms what happened — *"Day rebalanced — 4 jobs moved, 52 min less driving."* — with **Undo** beside it. If evening out the workload cost driving rather than saving it, the message says so instead: *"Day rebalanced — 4 jobs moved, 12 min more driving."*

![The applied confirmation](https://mintcdn.com/lawnstarter/0NW5tvBQCtbtDP-b/images/proflow/rebalance-day/05-applied-toast-430.png?fit=max&auto=format&n=0NW5tvBQCtbtDP-b&q=85&s=7f97e593a4d661773356678bed62ec17)

> [!WARNING]
>
> If a stop on the day is **already done**, the proposal warns you before you apply: **A stop on this day is already done — This can't be undone.** You can still apply it — there's simply no going back, so the message afterwards carries no **Undo**.

## Undoing it

**Undo** puts every moved stop back to the crew and the time it had — *"Put back — your day is as it was before the rebalance."*

It's available until your crews start working the day. Once the first stop on the day is completed, or the day has passed, it expires, and Jobsflow tells you rather than pretending: *"That rebalance can't be undone anymore — a stop on this day has been worked, or the day has passed."*

The undo also lives in **⋯ More → Undo the reorder** on the Day view for as long as it's good, so you don't have to catch the message.

> [!NOTE]
>
> If you've since moved those stops by hand, there's nothing left for Jobsflow to put back, and it says so: *"Nothing left to put back — every moved stop has since been changed by hand."*

## The other answers

A day doesn't always have a useful shuffle in it, and Jobsflow tells you which case you're in rather than showing a blank screen.

| What the screen says | What it means |
| - | - |
| **Working out a better order…** *Checking the drive between your stops.* | Jobsflow is thinking. **Cancel** backs out; nothing is written either way. |
| **This is already the best order — nothing to change.** | No job on the day would be better off with another crew. **Close** leaves it alone. |
| **Couldn't work out a better order right now.** *Your day is unchanged.* | The routing service couldn't answer — usually an address it can't place on the map. **Try again** re-asks. |
| **The stops you kept in place are booked too tight to balance the day around them.** | The stops holding their times leave no room to fit another crew's work between them. Nothing is written. |

![Already the best order](https://mintcdn.com/lawnstarter/LgbR6nadIV5-21Yu/images/proflow/routing-preview/03-settled-already-optimal-430.png?fit=max&auto=format&n=LgbR6nadIV5-21Yu&q=85&s=c0bf450b77cd71d6bd66898defa19fbb)

### A crew left out for want of a start address

A crew with no start address can't be routed, so it's left out of the balance. The preview says so in a yellow notice beneath the heading — *"Pat has no start address"* — and explains that the crew *"was left out of the balance and its stops stay where they are."* The rest of the proposal still works across your other crews. Tap **Open Crews** to add the address, or dismiss the notice with the **X**.

![A rebalance preview naming a crew with no start address](https://mintcdn.com/lawnstarter/6LLQnwgmtgkDbP6O/images/proflow/rebalance-preview/09-crew-left-out-no-start-address-430.png?fit=max&auto=format&n=6LLQnwgmtgkDbP6O&q=85&s=565ed7c905833aded93064603804eac1)

## What rebalancing never does

* It never moves a **pinned** stop. See [Pinning a visit's time](/help/routes/pinning-visit-times).
* It never moves a stop a crew is **already working**.
* It never touches other days. Jobs move for this day only — a recurring job's later visits keep the crew they have.

## Next steps

* [Optimize a route](/help/routes/optimizing-routes) — reorder one crew's day instead
* [Jobs that need a crew](/help/scheduling/jobs-without-assigned-crew) — assign and route unassigned work in one pass
* [Daily crew schedules](/help/routes/daily-crew-schedules) — the day view these tools hang off
* [Ask the Jobsflow assistant](/help/support/contact-support#what-you-can-ask-the-assistant) — on accounts where Support opens the assistant, it can balance a day across your crews from the chat
