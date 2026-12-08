# Pinning a visit's time

> Lock a visit to the time the customer needs so routing never moves it

## Why pin a visit

Most stops can happen any time in the day — Jobsflow is free to shuffle them into the shortest drive. Some can't. The office that has to be done before it opens, the customer who's only home at four, the gate that's unlocked between nine and ten: those need a time that stays put.

**Pinning** a visit locks it to its current time. Nothing Jobsflow does — optimizing, rebalancing, assigning, or the background auto-optimize — will move a pinned stop. You can still move it yourself whenever you like.

## Pin a visit

**1. Open the visit**

Open the visit from the day list, the calendar, or anywhere else. See [The visit page](/help/routes/visit-page).

**2. Tap ⋯ More → Pin this time**

**Pin this time** sits in the More sheet, just below **Move to another crew**.

![Pin this time in the visit's More sheet](https://mintcdn.com/lawnstarter/yBHNgfdMVjhiV86l/images/proflow/GW-2738/pin-01-more-sheet-430.png?fit=max&auto=format&n=yBHNgfdMVjhiV86l&q=85&s=59324c69af43e8c7de4174e7fb36333e)

**3. Choose how far the pin reaches**

On a **recurring** job, Jobsflow asks which visits should keep this time:

* **Pin every Tuesday** (preselected) — *"Every visit on this job starts at 8:00 AM."* Every future visit on the job is pinned, and new visits generated later are pinned as they're created. On a job that repeats on chosen days, the choice names them — **Pin every Mon & Thu**, or **Pin the 1st & 3rd Friday**.
* **Just this one** — *"Only Sep 9. Every other visit stays flexible."*

  ![The pin scope sheet](https://mintcdn.com/lawnstarter/-9A4q8uH1PM8J2Pr/images/proflow/GW-2731/pin-scope-pin-430.png?fit=max&auto=format&n=-9A4q8uH1PM8J2Pr&q=85&s=8b28e97ae8df78930644e7362512484b)

On a **one-time** job there's nothing to ask, so the visit is pinned straight away.

![The confirmation after pinning a one-time job](https://mintcdn.com/lawnstarter/yBHNgfdMVjhiV86l/images/proflow/GW-2731/pin-one-time-toast-430.png?fit=max&auto=format&n=yBHNgfdMVjhiV86l&q=85&s=19c16c84f39d4df6cddd6cb0c3f1253a)

**4. Read the confirmation**

Jobsflow tells you exactly how far the pin reached — *"Pinned every Tuesday at 8:00 AM — 52 visits."* or *"Pinned Sep 9 at 8:00 AM."*

![The pinned confirmation](https://mintcdn.com/lawnstarter/-9A4q8uH1PM8J2Pr/images/proflow/GW-2731/pin-pinned-this-toast-430.png?fit=max&auto=format&n=-9A4q8uH1PM8J2Pr&q=85&s=d63c25bded60858e545d88e3ed44ba94)

## What a pinned visit looks like

A pinned visit carries a small pin mark everywhere it appears — on its stop card, in the Reorder stops list, in the optimize preview, and on the visit page itself.

![The pin mark in each place it appears](https://mintcdn.com/lawnstarter/NO3qg0DhSxhXIeZB/images/proflow/GW-2731/pin-mark-contexts-430.png?fit=max&auto=format&n=NO3qg0DhSxhXIeZB&q=85&s=3c6c3a821c02459c73ee53642d651c54)

On the visit page, the pin sits under the date and time row with its full label — **Pinned to 8:00 AM** — and a line explaining what it means: *"Someone set this time because the customer needs it. Routing will not move it."*

![The pin line on the visit header](https://mintcdn.com/lawnstarter/yBHNgfdMVjhiV86l/images/proflow/GW-2738/pin-02-header-pin-line-430.png?fit=max&auto=format&n=yBHNgfdMVjhiV86l&q=85&s=550363a71bfcc986c5f5f97bdeff333c)

> [!NOTE]
>
> The pin remembers the **time**, not a date. Reschedule a pinned visit to another day and it arrives there still pinned, at its new time.

## Unpin a visit

Tap the pin mark anywhere you see it — or use **⋯ More → Unpin** on the visit page — and a sheet explains the pin before you undo it.

![The pin sheet](https://mintcdn.com/lawnstarter/NO3qg0DhSxhXIeZB/images/proflow/GW-2731/pin-sheet-430.png?fit=max&auto=format&n=NO3qg0DhSxhXIeZB&q=85&s=6f93c9f3daead2ba45df9ef3ec020646)

* **Unpin this stop** frees the visit so routing can move it again
* **Keep it pinned** closes the sheet and changes nothing

On a recurring job you're then asked the same two-way question: **Unpin every Tuesday** or **Just this one**.

![The unpin scope sheet](https://mintcdn.com/lawnstarter/-9A4q8uH1PM8J2Pr/images/proflow/GW-2731/pin-scope-unpin-430.png?fit=max&auto=format&n=-9A4q8uH1PM8J2Pr&q=85&s=6b076c749ec5c71df6c28b674eb6af15)

![The unpinned confirmation](https://mintcdn.com/lawnstarter/-9A4q8uH1PM8J2Pr/images/proflow/GW-2731/pin-unpinned-toast-430.png?fit=max&auto=format&n=-9A4q8uH1PM8J2Pr&q=85&s=ee6e7028d2c6e29954e3c335ba61d396)

## Pins and route planning

* **Reorder stops** — you can't drag another stop into a pinned stop's slot. Jobsflow refuses with *"David Chen is pinned to 8:00 AM. Move the pin first."* and puts the card back.

  ![A pinned row in the Reorder stops list](https://mintcdn.com/lawnstarter/5J-hGXBBl74QvPJ0/images/proflow/reorder-stops-additions/03-pinned-row.png?fit=max&auto=format&n=5J-hGXBBl74QvPJ0&q=85&s=e2ff0cac5e161f608e819dfb0f9cfb7c)

  ![The refusal when a drag would displace a pin](https://mintcdn.com/lawnstarter/5J-hGXBBl74QvPJ0/images/proflow/reorder-stops-additions/04-refusal-toast.png?fit=max&auto=format&n=5J-hGXBBl74QvPJ0&q=85&s=11a73a6ecd3b802403830025e8deadbd)

* **Optimize route** — pinned stops keep their times and the preview names them: *"2 stops pinned: David Chen, Ana Ruiz"*. Tap **Calculate cost of pins** and Jobsflow works the day out a second time with the pins released, then tells you what they cost: *"Unpinning them could save another 18 min."* — or *"Unpinning them wouldn't save you anything — they're already on the best route."* Nothing is changed either way; it's just a number to help you decide.

  ![Pinned stops named in the optimize preview](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/04-improved-with-pins-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=1d55b95a620cafbe70e2740bd782343d)

  ![The cost of the pins, answered](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/06-improved-pin-cost-answered-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=454d0a0c3a55646a981c8f9f64b77175)

  ![When the pins cost you nothing](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/06b-improved-pin-cost-nothing-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=7b288d9ec8709fefddba1d4127e1aa31)

* **Two pins that can't both happen** — if two pinned times are closer together than the drive between them, Jobsflow says so plainly instead of quietly breaking one: *"David Chen at 8:00 AM and Maria Lopez at 8:15 AM can't both happen — they're 22 minutes apart."* Your day is left untouched; move one of the pins and try again.

  ![A refused optimization naming the two pins](https://mintcdn.com/lawnstarter/Z-maRStNmOG_OQBe/images/proflow/optimization-preview/11-partial-430.png?fit=max&auto=format&n=Z-maRStNmOG_OQBe&q=85&s=9995b9b22cb9ec41ae0e804f58c0243d)

* **A stop your crew is already working** is held in place too, pin or no pin. Jobsflow never proposes moving the job someone is standing on.

  ![A stop being worked, held in the preview](https://mintcdn.com/lawnstarter/3U1Q7ktrY8pmepxr/images/proflow/optimize-preview/05-stop-being-worked-held-430.png?fit=max&auto=format&n=3U1Q7ktrY8pmepxr&q=85&s=6a5621c6950a4d246cea8d19e0bf1a6a)

## Who can pin

Pinning needs the same permission as rescheduling a visit, and only for crews you're allowed to work with. Without it, **Pin this time** simply isn't in the More sheet. See [Roles and permissions](/help/team/roles-and-permissions).

Marketplace visits **can** be pinned: the date and status belong to the marketplace, but the time of day and the crew are yours. See [Marketplace jobs](/help/marketplace/marketplace-jobs).

## Next steps

* [Optimize a route](/help/routes/optimizing-routes) — see what the pins cost before you commit
* [Reorder stops](/help/routes/reordering-routes) — hand-pick the order around your pins
* [The visit page](/help/routes/visit-page) — where pinning lives
