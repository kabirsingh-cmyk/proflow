# Reordering stops

> Manually drag and drop appointment stops into your preferred order

## Overview

Sometimes the optimized route order isn't quite right — maybe you want to start with a specific customer, or group nearby stops differently. The **Reorder stops** feature lets you manually drag stops into any order you choose, with real-time drive time calculations between each stop. Both service appointments and non-service stops (like lunch breaks or supply pickups added via **Add stop**) are shown in the panel and can be freely reordered.

## Access route reordering

Route reordering is available from the calendar's **Day** view.

**1. Open the calendar**

Click **Schedule** in the sidebar. The **Day** view is shown by default.

**2. Tap Reorder stops**

The **Reorder stops** button sits at the top of the Day view and is always there — you don't have to filter to one crew first. It shows as soon as your business has at least one crew you're allowed to plan routes for; if you haven't [added a crew](/help/getting-started/adding-crews) yet, there's no route to arrange and the button stays hidden.

![Calendar with the Reorder stops button visible](https://mintcdn.com/lawnstarter/DrNnKNMQHBN7IygF/images/proflow/reorder-route/01-calendar-with-crew-selected.png?fit=max&auto=format&n=DrNnKNMQHBN7IygF&q=85&s=4275a9b44b8746d5f6f2b2ed097c0273)

**3. Pick a crew if you're looking at several**

A route belongs to one crew, so Jobsflow needs to know whose day you're rearranging:

* **You're already looking at a single crew** — because you filtered to one with the crew filter, or because there's only one crew you can work with — the reorder panel opens straight away for that crew.
* **You're looking at several crews at once** — a short **Pick a crew** window opens first, listing every crew you're allowed to plan routes for, each with its color dot. Tap the crew whose route you want to work on and the reorder panel opens for them straight away — there's no extra confirm step. Tap **Cancel** at the bottom to back out without changing anything.

**4. Review the stops**

The reorder panel opens full-screen, showing all of that crew's stops for the day in their current order — including both service appointments and any non-service stops you've added.

![Reorder route panel with draggable stops](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-route/02-reorder-modal-open.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=da1c256fd1119b06b0e3ab242950a9ad)

Each appointment card shows:

* Customer name
* Service name
* Property address
* Appointment duration
* Drive time and distance to the next stop (e.g., "8 minutes / 3.1 miles")

Non-service stops (like lunch breaks or supply runs) appear with a dashed border and show the stop name, address, and duration. They also have an **✕** button — tap it to delete the stop if you no longer need it.

**5. Drag stops into your preferred order**

Press and hold the drag handle (the grip icon on the left of each card) and drag the stop to a new position in the list. The card being dragged is highlighted with an accent border so you can clearly see which stop you're moving.

Drive time indicators are hidden while you drag and automatically recalculate once you release the stop in its new position.

**6. Save your changes**

When you're happy with the order, tap **Save**. The panel closes and the appointment start and end times are updated to reflect the new sequence.

![Calendar after saving the reordered route](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-route/03-after-save.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=49bd762bf12bf18e4424e2beb693bcf5)

## What the panel tells you as you work

### The drive summary

At the top of the panel a small card holds the two numbers that describe the day: **Total drive time** (time behind the wheel only — the whole loop from the crew's start location, between every stop, and back to their end location if you've set one) and **Day total** (driving plus the work itself).

![The drive summary on the Reorder stops panel](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-stops-additions/01-summary-at-rest.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=ea1e1f67ad21224007af822e77bf5582)

### Times settle when you let go

Drive times are hidden while you drag and recalculate once you drop the card — *"Times settle when you let go, not while you drag."* For the moment it takes, the button reads **Working out the new times…**; once they've settled it says what you're about to do: **Save — 3 stops move, 12 min less driving.** Drag a card back where it started and it's the plain **Save** again, because nothing would change.

![The settled footer naming what Save will do](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-stops-additions/02-footer-settled.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=e000e9496226256d410def2c46a751f1)

### Pinned stops

A [pinned](/help/routes/pinning-visit-times) stop carries a pin mark and holds its time. You can't drag another stop into its slot — Jobsflow puts the card back and explains why: *"David Chen is pinned to 8:00 AM. Move the pin first."*

![A pinned row in the list](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-stops-additions/03-pinned-row.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=b8864c23cdff6aae0fec0c5fdfc54de8)

![The refusal when a drag would displace a pin](https://mintcdn.com/lawnstarter/DrNnKNMQHBN7IygF/images/proflow/reorder-stops-additions/04-refusal-toast.png?fit=max&auto=format&n=DrNnKNMQHBN7IygF&q=85&s=1348fbcd165f60f9e403870b5465c1b2)

Tap the pin mark to open the pin sheet, where you can unpin the stop if the customer's constraint has gone away.

![The pin sheet opened from the reorder list](https://mintcdn.com/lawnstarter/lTw8iIC2aThWlII_/images/proflow/reorder-stops-additions/06-pin-sheet.png?fit=max&auto=format&n=lTw8iIC2aThWlII_&q=85&s=526712c9f45edcbc345edd80da64e644)

## Optimize your drive automatically

Instead of dragging stops yourself, you can let Jobsflow work out the most efficient order — **Optimize drive** sits at the top of the reorder panel.

![Reorder modal with the Optimize drive button](https://mintcdn.com/lawnstarter/OUMhLIcs46C29dAP/images/proflow/optimize-drive/01-reorder-modal-with-buttons.png?fit=max&auto=format&n=OUMhLIcs46C29dAP&q=85&s=05a3774d4c45604e04262c55d366e670)

Tapping it opens the full **Optimize route** preview: Jobsflow works the day out, shows you exactly what would move and what it saves, and waits for you.

![The preview opening from Reorder stops](https://mintcdn.com/lawnstarter/IPUtrOXw4Epxbaqk/images/proflow/optimize-preview/05-from-reorder-computing-430.png?fit=max&auto=format&n=IPUtrOXw4Epxbaqk&q=85&s=f8d59e2800b2594428441b295797d85e)

![The proposed route from Reorder stops](https://mintcdn.com/lawnstarter/OUMhLIcs46C29dAP/images/proflow/optimize-preview/06-from-reorder-improved-430.png?fit=max&auto=format&n=OUMhLIcs46C29dAP&q=85&s=1207e9d19fead86fc4d7ae0e1cc1c2c3)

* **Apply optimized route** writes the new order, and the list behind refreshes into it.
* **Keep current route** leaves your day exactly as it was.

Nothing is written until you tap Apply, and you can undo it afterwards. See [Route optimization](/help/routes/optimizing-routes) for the whole flow, including what happens when two pinned times clash and what the preview tells you about a day that's already underway.

> [!NOTE]
>
> **Optimize drive** needs the crew to have a **starting address** saved and at least 2 stops with addresses Jobsflow can find. Set the address on the crew's page — see [Adding crews](/help/getting-started/adding-crews).

## How times are recalculated

When you save a reordered route, Jobsflow anchors the day on the crew's **Start time** and then walks through the stops in order, assigning times as it goes:

1. The day leaves at the crew's **Start time** for that weekday (see [Working hours](/help/getting-started/adding-crews#working-hours)). If the crew has never been given hours, Jobsflow uses the earliest work already on that day, and 8:00 AM if there's nothing to go on.
2. The first stop in the new order is assigned that start time
3. Jobsflow adds the stop's duration to get the finish time
4. Jobsflow adds the drive time to the next stop
5. The next stop's start time is set accordingly
6. This repeats for every stop in the list

This means the route always starts at a consistent time of day regardless of how you reorder the stops, and all times cascade naturally from there.

A [pinned](/help/routes/pinning-visit-times) stop you haven't moved is the one exception: it keeps its own time, and the walk carries on from where that stop finishes.

## Drive time display

Between each pair of consecutive stops, Jobsflow shows the estimated drive time and distance. These calculations use real road networks, not straight-line distances.

Each drive time indicator displays both the travel time (in minutes) and the distance (in miles), for example: **5 minutes / 2.3 miles**.

These times already include your [drive time buffer](/help/getting-started/settings#drive-time-buffer) — if you've set it to *Add 25%*, a 20-minute drive is shown and scheduled as 25 minutes. There's no second padding applied anywhere later.

* Drive times and distances update automatically after you reorder stops
* A loading animation appears briefly while drive times are being calculated
* Drive times are hidden while a stop is being dragged to avoid distraction
* If Jobsflow can't work out a driving path between two stops — because one of the addresses was matched to a spot the road network can't reach, to a spot with no road anywhere near it, or to somewhere so far away that the drive is longer than the routing service will plan — the indicator shows a grey dash (**—**) instead of a time

> [!NOTE]
>
> A dash doesn't block you. You can still drag stops and tap **Save**; that leg is simply treated as no drive time when the day's stop times are recalculated. If you see a dash you didn't expect, check the stop's address on the [map view](/help/routes/daily-crew-schedules#map-view) — a pin in the wrong place is the usual cause.

## Completed appointments

Completed appointments are also shown in the reorder panel. This allows you to see the full picture of the day's route even if some work is already done. The ordering of completed stops still affects how times cascade to remaining stops.

## Marketplace jobs in the panel

Jobs that came from a connected marketplace appear in the reorder panel alongside your own, marked with the marketplace's small **brand mark** next to the customer name. You can drag them into any position and save — how your own day is arranged is yours to decide, even on marketplace work. Moving a marketplace job to a **different day** is the one thing that has to happen in the marketplace app. See [Marketplace jobs](/help/marketplace/marketplace-jobs).

## When to use manual reordering vs optimize drive

**Drag stops manually when:**

* You want to start with a specific high-priority customer
* You know the neighborhood better than the optimizer
* You want to group stops by a specific preference

**Use Optimize drive when:**

* You want the most efficient route calculated automatically
* You're making last-minute changes and don't want to drag each card
* You want to see the drive time summary before committing

For a complete overview of optimization options, see [Route optimization](/help/routes/optimizing-routes).

## Next steps

* [Optimize routes](/help/routes/optimizing-routes) for fully automated route planning
* [Complete appointments](/help/routes/completing-jobs) as you work through the day
* [View the daily schedule](/help/routes/daily-crew-schedules) to track progress
