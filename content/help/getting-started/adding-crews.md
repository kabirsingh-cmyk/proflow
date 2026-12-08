# Adding your crews

> Set up your work crews for scheduling and routing

## Why this matters

Crews are the teams that perform your services. Setting them up in Jobsflow allows you to schedule work efficiently, optimize daily routes, and track which crew completed each job. Even if you're a one-person operation, you'll have a crew for yourself.

## Where crews live

Your crews sit under **Team Roster** — open **Business** in the sidebar, then **Team Roster**. Open it and choose the **Crews** tab — you'll see a card for each crew showing its color, its members, its starting location, and how many upcoming appointments it has.

![The Crews tab](https://mintcdn.com/lawnstarter/WMnJ-oomlD5DwzDS/images/proflow/crews/09-members-roster.png?fit=max&auto=format&n=WMnJ-oomlD5DwzDS&q=85&s=d5c42954dfde26ad3436bf34bebb59ab)

## Your default crew

When you create your Jobsflow account, a default crew named "My Crew" is automatically created for you. This crew is ready to use immediately for scheduling appointments. You can:

* Edit it to add a more descriptive name
* Add the people who work on it
* Add start and end locations for route optimization
* Set its working hours — new accounts start at 8:00 AM to 5:00 PM, Monday to Friday
* Keep using it as-is if you're a solo operation

> [!NOTE]
>
> If you only have one crew, appointments are automatically assigned to that crew when you schedule work — no need to select a crew each time.

## Create a crew

**1. Open the Crews tab**

Go to **Business** in the sidebar, then **Team Roster**, and click the **Crews** tab.

**2. Tap New crew**

Tap **New crew**. The crew form opens as a full-screen flow headed **New crew**, with a back arrow in the bar at the top.

![Create crew form](https://mintcdn.com/lawnstarter/fdCuRKb5BaSqHdKr/images/proflow/crews/05-create-modal.png?fit=max&auto=format&n=fdCuRKb5BaSqHdKr&q=85&s=6f2938314c7d943ae04e3f861bc33434)

**3. Fill in the details**

Enter the crew information:

* **Crew name** — A descriptive label for the crew (e.g., "Team 1", "South Crew")
* **Crew color** — Pick a color from the palette. This color is used on the calendar, the map pins, and crew labels to make it easy to tell crews apart. Jobsflow auto-picks the first color that isn't already in use, so you only need to change it if you want a different one.
* **Working hours** — **Start time**, **End time**, and the days the crew works. See [Working hours](#working-hours) below.
* **Start & end locations** — where the crew begins and finishes the day. See [Start and end locations](#start-and-end-locations) below.
* **Members** — Tap the people who work on this crew to add them (see [Add members to a crew](#add-members-to-a-crew) below).

  ![The crew form with working hours filled in](https://mintcdn.com/lawnstarter/74Tg4OWAAafkvQZD/images/proflow/crews/29-create-form-with-hours.png?fit=max&auto=format&n=74Tg4OWAAafkvQZD&q=85&s=1b101316da93790b2f922894c981dcd5)

> [!NOTE]
>
> If you've already added more crews than there are palette colors, you'll see a notice that some crews may share the same color. You can still pick any color from the palette.

**4. Save**

**Cancel** and **Save** sit side by side at the foot of the form. Tap **Save** and the new crew appears in the list, ready to be assigned to appointments.

![Crew list after creating](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/07-after-create.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=1f74a2a4725021a1f4512d788e251ec0)

## Working hours

Working hours tell Jobsflow when the crew can actually be out on the road. They're used to anchor the day, to warn you when a day won't fit, and to keep work off days the crew doesn't run.

![The working hours fields on the crew form](https://mintcdn.com/lawnstarter/b-amTw7xkfPfJmH1/images/proflow/crews/14-working-hours-filled.png?fit=max&auto=format&n=b-amTw7xkfPfJmH1&q=85&s=49f1ed17696a99852d251548afdbb6d6)

* **Start time** — when the crew begins each day. Routes start here, and it's the anchor used when stop times are recalculated after reordering or optimizing.
* **End time** — when the day is supposed to be over. Leave it blank and Jobsflow simply won't warn you; a helper appears the moment you clear the field — *"No set end — Jobsflow won't warn you when a day runs long."*
* **Work days** — tap the S M T W T F S row to switch each day on or off.

Under the two time fields sits the line that explains what they're for: *"Routes start at this time. You'll be alerted if total job and drive times exceed the end time."*

![Work days set to Monday through Friday](https://mintcdn.com/lawnstarter/L6bZjZODlynrLnt4/images/proflow/ds-day-toggle-row/mon-to-fri-430.png?fit=max&auto=format&n=L6bZjZODlynrLnt4&q=85&s=b7ba5f51cf722feff1727bc8d8909ca4)

> [!WARNING]
>
> **End time has to be after Start time.** If you type one that isn't, the form refuses to save and tells you.
>
> ![End time before start time refused](https://mintcdn.com/lawnstarter/JOg9wGxorDxTJ_lz/images/proflow/crews/13-end-time-before-start-refused.png?fit=max&auto=format&n=JOg9wGxorDxTJ_lz&q=85&s=88b1321bcb8936d829bc05a931a88668)

### Scheduling on a day the crew doesn't work

Jobsflow never *proposes* a day the crew doesn't work — when a form suggests "tomorrow", it rolls forward to the crew's next working day.

If you deliberately pick an off day, it asks once before booking:

> **Schedule on an off day?**
> Tuesday isn't a working day for this crew. Schedule it anyway?

**Schedule it** books it; **Pick another day** leaves you on the form. You're asked once per booking, not once per field.

![The off-day question in the job wizard](https://mintcdn.com/lawnstarter/lsLAs6BOyEvTjuqY/images/proflow/job-schedule-step/10-off-day-ask-430.png?fit=max&auto=format&n=lsLAs6BOyEvTjuqY&q=85&s=b0cba4120b8810456d168da8fa267391)

> [!NOTE]
>
> Crews created before working hours existed haven't been asked about their days, so Jobsflow treats them as working every day with no set end, and never warns about their hours. Open the crew, set its hours, and save — nothing else about the crew changes.

## Start and end locations

* **Start location** — where the crew begins their day (shop, home, equipment storage). *"Starting location for route optimization and drive time calculations."* Address suggestions appear as you type — see [Address suggestions as you type](/help/customers/properties-and-addresses#address-suggestions-as-you-type).
* **End location** — optional. *"Leave blank to end route at the final job site."*

Each location can be up to 191 characters — the box stops taking text once you reach that, and a longer pasted address is flagged so you can shorten it before saving.

![The crew page with an end time and work days](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/30-crew-page-with-hours.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=0057e8948663b61dc9d7c7da0bd8496d)

A crew with no end location reads **Last job on the route** on its page.

![A crew page with no set end](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/33-crew-page-no-set-end.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=13953af3fab234236fb10d56ea168a88)

> [!NOTE]
>
> Only the **start location** is needed for [route optimization](/help/routes/optimizing-routes) — it's where the drive is measured from. The end location just decides whether the day finishes back at a depot or at the last job.

## Add members to a crew

Assigning people to a crew tells Jobsflow who's doing the work and lets those crew members see the jobs scheduled for them.

You can manage a crew's members in two places:

* **From the crew** — on the crew's create or edit form, the **Members** section lists everyone on your team. Tap a person to add or remove them; a checkmark shows who's on the crew. People you've invited but who haven't joined yet show a **Pending** badge and can still be added.

![Choosing crew members on the crew form](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/24-edit-modal-members.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=00b801107b39c0feea4dc5e03335bbec)

* **From the person** — on the [Team Roster](/help/team/team-roster), open a member's **Edit member** form and use the **Crews** field to pick which crews they run with.

Click **Save** to apply your changes. A crew's members are listed right on its card and on its detail page.

![A crew's members listed on the crew detail page](https://mintcdn.com/lawnstarter/fB5ikMCWkh5t76zW/images/proflow/crews/10-members-table.png?fit=max&auto=format&n=fB5ikMCWkh5t76zW&q=85&s=5388d53e29b3491aa8d35d47036f687a)

> [!NOTE]
>
> Deactivated members are automatically dropped from every crew. When you reactivate someone, add them back to their crews — reactivation doesn't restore crew assignments.

## View crew details

Go to **Team Roster → Crews** and tap a crew to open its page. The crew's colour dot and name sit at the top with the member count underneath, and **Edit** is the pencil in the bar above. Below that, three labelled sections:

* **Working hours** — Start time, End time, Work days. A crew that's never been given hours shows the Start time alone.
* **Start & end locations** — the two addresses, with **Last job on the route** where there's no end location, and a map of the crew's start and finish.
* **Members** — everyone on the crew, with their role.

![Crew page with working hours](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/30-crew-page-with-hours.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=0057e8948663b61dc9d7c7da0bd8496d)

The map draws the crew's endpoints as themselves: a **home** pin where the day starts, a **flag** pin where it ends, and a single home pin when the crew ends where it starts.

If Jobsflow couldn't find a spot on the map for the start or end address, a short line under that address says *"We couldn't place this address. Check the street, city and state."* Tap **Edit**, correct the address and save — Jobsflow looks it up again as soon as you save. Until it's placed, that end of the day can't be used for routing or drive times.

![A crew that starts and ends in the same place](https://mintcdn.com/lawnstarter/EA38rfNnx8T6_eT6/images/proflow/crews/25-show-map-combined-depot-pin.png?fit=max&auto=format&n=EA38rfNnx8T6_eT6&q=85&s=d808ab4113f0f62de798aee5d203e23f)

## Edit a crew

1. Go to **Team Roster → Crews**
2. Tap the crew
3. Tap **Edit** in the bar at the top
4. Change the name, colour, [working hours](#working-hours), [locations](#start-and-end-locations), or members
5. Tap **Save** — or **Cancel** to back out

![Edit crew form](https://mintcdn.com/lawnstarter/fdCuRKb5BaSqHdKr/images/proflow/crews/31-edit-form-with-end-time.png?fit=max&auto=format&n=fdCuRKb5BaSqHdKr&q=85&s=f76819be43183d097eccc5cb1312e5b4)

Clearing the **End time** is a real choice, not a blank field — the form tells you what it means as soon as you clear it.

![The edit form with the end time cleared](https://mintcdn.com/lawnstarter/XRlQpjjbkNxGxhpB/images/proflow/crews/32-edit-form-end-time-blank.png?fit=max&auto=format&n=XRlQpjjbkNxGxhpB&q=85&s=a3db8d4773f8ac4fc1881c140f9cff52)

**Delete crew** sits in red at the foot of the same form. See [Delete a crew](#delete-a-crew).

### If a crew has no start address

A crew with no start address can't be routed at all, and Jobsflow says so in three places.

Its card in the Crews list carries an amber line — *"No start address — Jobsflow can't build routes for this crew."* — followed by an **Add a start address** link.

![A crew card with the amber line and its Add a start address link](https://mintcdn.com/lawnstarter/-J2db63K1NAxc0qM/images/proflow/crews/38-card-amber-line-add-a-start-address.png?fit=max&auto=format&n=-J2db63K1NAxc0qM&q=85&s=3eb2dbd3b45cc8827151ef12c7379c20)

Its page replaces the locations with a short empty state — *"No start address set for this crew. Jobsflow can't build routes for this crew without one."* — and an **Add start address** button.

![The crew page with no start address](https://mintcdn.com/lawnstarter/WMnJ-oomlD5DwzDS/images/proflow/crews/35-crew-page-no-start-address-empty-state.png?fit=max&auto=format&n=WMnJ-oomlD5DwzDS&q=85&s=420dfcf8a2dc5be7f5712f6614f5635d)

If your role can't edit crews, both places read *"Ask an owner or manager to add one."* instead of offering a link or button.

#### Adding the start address in one tap

Tap **Add a start address** on the card, or **Add start address** on the crew page. **Edit crew** opens already scrolled to **Start location**, with the cursor in the field.

![Edit crew opened on Start location](https://mintcdn.com/lawnstarter/aoWmR-JNAn0s4uO7/images/proflow/crews/39-edit-crew-lands-on-start-location.png?fit=max&auto=format&n=aoWmR-JNAn0s4uO7&q=85&s=e36b9f07ad49b9f1cb06a14f310e8106)

If your business address is saved in [settings](/help/getting-started/settings), Jobsflow offers it just above the empty field under **Use your business address**. Tap **Use this address** to fill the field with it — or type a different address instead. Then tap **Save**.

![Start location filled from the business address](https://mintcdn.com/lawnstarter/-J2db63K1NAxc0qM/images/proflow/crews/40-start-location-filled-from-business-address.png?fit=max&auto=format&n=-J2db63K1NAxc0qM&q=85&s=b90b1fd4c2e0f1ec78bf895b1c13df30)

Next time you open **Edit crew** the normal way, it starts back at the top.

And Home lists a starting-point setup for it in [Make it yours](/help/getting-started/homebase#where-your-routes-start) — **Set where your routes start** if you run one crew, or **Starting point for Bravo Crew** (one per crew) if you run more.

![The starting point setup on Home](https://mintcdn.com/lawnstarter/eVB6zG4v-2y2W6H_/images/proflow/make-it-yours/starting-point-row-430.png?fit=max&auto=format&n=eVB6zG4v-2y2W6H_&q=85&s=dd75fe7fb809a1374e13ba8f502d3b46)

The amber line and empty state clear themselves the moment the address is saved and recognized, and the Home setup reads done as soon as the address is saved.

![The crew page after saving a start address](https://mintcdn.com/lawnstarter/-MnUFkm4UDnRNYm6/images/proflow/crews/36-crew-page-start-address-saved.png?fit=max&auto=format&n=-MnUFkm4UDnRNYm6&q=85&s=03997c69e5acadf8df929c3e0194d09a)

![The crew card showing its saved start address](https://mintcdn.com/lawnstarter/-J2db63K1NAxc0qM/images/proflow/crews/41-card-start-address-saved.png?fit=max&auto=format&n=-J2db63K1NAxc0qM&q=85&s=641bdf7f6ad408fdf5cc968c5f1e2f75)

## Delete a crew

If you no longer need a crew:

1. Go to **Team Roster → Crews**
2. Click on the crew name
3. Tap **Edit**
4. Scroll to the foot of the form and tap **Delete crew**
5. Choose another crew to reassign existing appointments to
6. Confirm the deletion

![Delete crew modal](https://mintcdn.com/lawnstarter/WMnJ-oomlD5DwzDS/images/proflow/crews/15-delete-flyout.png?fit=max&auto=format&n=WMnJ-oomlD5DwzDS&q=85&s=8ccfd2945d368d9df324064b0ac0c2cc)

When the crew has scheduled appointments, a warning shows how many will be reassigned. The **Reassign appointments to** dropdown lists your other crews — pick one to take over those jobs before deleting. Appointments are never left without a crew.

![Reassign appointments on delete](https://mintcdn.com/lawnstarter/WMnJ-oomlD5DwzDS/images/proflow/crews/18-reassign-flyout.png?fit=max&auto=format&n=WMnJ-oomlD5DwzDS&q=85&s=da535b3152ed319659412d6e85c4f19d)

> [!WARNING]
>
> You can't delete your only crew. When this is your last crew, **Delete crew** is disabled and the reason is shown next to it.

![Delete button disabled for the last crew](https://mintcdn.com/lawnstarter/fdCuRKb5BaSqHdKr/images/proflow/crews/17-last-crew-delete-disabled.png?fit=max&auto=format&n=fdCuRKb5BaSqHdKr&q=85&s=db8e23b3d8b82a3ff53747a055a81fab)

## Managing multiple crews

When you run more than one crew:

* Each crew gets its own color on the calendar — Jobsflow auto-picks an unused color when you create a crew, and you can change it anytime from the create or edit form
* Use distinct names for easy identification
* Set realistic start locations and working hours so route planning and the day-fit warnings mean something
* Assign specific service types to specific crews if they specialize
* Use [Rebalance this day](/help/routes/rebalancing-the-day) when one crew's day is overloaded and another is light

## Next steps

* [Add your first customer](/help/getting-started/your-first-customer) and schedule work for your crews
* [Learn about route optimization](/help/routes/optimizing-routes) to save time and fuel
* [Plan your day](/help/scheduling/plan-your-day) — what Home and the Day view tell you about your crews each morning
