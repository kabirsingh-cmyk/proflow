# Customer properties & addresses

> Manage property locations

## Add a property

**1. Go to the customer page**

Go to **Customers** and click on the customer's name.

**2. Open the Add a new Property form**

Find the **Properties** section and click the **+** button in the section header.

![Properties section with the add property button](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-detail/04-properties.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=bfb35d9cffd70a90208e16ce6ea602ec)

> [!NOTE]
>
> No **+** in the header? Either your [role](/help/team/roles-and-permissions) isn't allowed to add properties, the customer is archived, or the customer came from a connected marketplace — marketplace customers get their properties from the sync, so they can't be added by hand. See [Marketplace customers](/help/marketplace/marketplace-customers).

**3. Optionally give it a name**

If you see a **Property name** box at the top of the form, you can give the property a short name of your own — *Office*, *Home*, *Clubhouse*, *North lot*. It's optional, and handy for customers with more than one property. See [Property names](#property-names).

**4. Enter the address**

Fill in the property address:

* **Address line 1** — Start typing the street address and suggestions will appear. Select one to fill in the rest of the address for you — see [Address suggestions as you type](#address-suggestions-as-you-type).
* **Address line 2** (optional — apartment, suite, etc.)
* **City**, **State**, **Postcode**, **Country** — Filled in automatically when you select an address suggestion, or enter manually

  ![Add property form](https://mintcdn.com/lawnstarter/qj32hbn4dhyF8Nd8/images/proflow/customer-detail/07-add-property-modal.png?fit=max&auto=format&n=qj32hbn4dhyF8Nd8&q=85&s=e5d0d5e79ea280ee6560da03dbcaca9a)

**5. Optionally set as billing address**

Check the **Set as billing address** box if you want this property address to appear as the billing address on the customer's invoices. This is useful when the service address and billing address are the same.

The box starts checked only when the customer has no billing address yet. If they already have one — for example, the first address you added with the customer — it starts unchecked, so a second property never quietly takes over where their invoices are addressed.

> [!NOTE]
>
> The billing address can also be added or changed any time by editing the customer directly. See [Adding new customers](/help/customers/adding-customers) for how to update billing address through the customer edit form.

**6. Save**

Click **Save Property**. Jobsflow looks the address up on the map so it's ready for routing, then takes you to the new property's page.

**One tap is enough.** On a slow connection the form can stay on screen for a moment while that page loads — extra taps in that gap are ignored, so a double tap never adds the property twice. See [Saving and form issues](/help/support/troubleshooting#saving-and-form-issues).

## The property page

Each property has a page of its own. It opens with the address card, and the map, [property details](#property-details), [notes](#add-property-notes) and [visits](#the-propertys-visits) sit underneath it.

![The property page](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-header/01-header-card.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=e6a7acf1e89447130f78fa52f830a9d2)

The card at the top is the property itself:

* **The property's name** as the page title when it has one, with the full address on the line beneath — see [Property names](#property-names)
* Otherwise **the street address** as the page title, with the city, state and postcode on the line beneath. A property saved without a street address (for example, a lead that only gave a city) uses its city, state and postcode as the title instead — or simply *Property* if there's no address at all
* **One row for the customer** this property belongs to. Tap it to open their contact sheet — **Call**, **Text message**, **Copy phone number**, **Email** and **Copy email**, with **Open customer profile** at the bottom to leave for their page

![The contact sheet opened from the customer row](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-header/02-contact-sheet.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=0adb98ce51e5b4d6b97b18b0a6af74c7)

**Edit** sits in the bar above the card, next to the back arrow. It opens the same form you used to add the property, so the address and the property details are changed in one place.

> [!NOTE]
>
> A property that came from a connected marketplace carries the marketplace's badge on the card and a **Last synced … Refresh** row, and its address is theirs to change — see [Marketplace customers](/help/marketplace/marketplace-customers).

## Property names

A customer with several properties — an office and a home, a few buildings, a clubhouse and a north lot — is easier to work with when each property has a name. A property name is your own short label for the property. It's optional; properties without a name keep showing their street address as before.

![Two properties named Office and Home on the customer page](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-name/10-customer-page-office-and-home.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=edb30e2e78ffbf168e106057a21486e2)

> [!NOTE]
>
> Property names are rolling out gradually, so you may not see the **Property name** box yet. A name that's already been given still shows everywhere described below.

### Naming a property

**1. Open the property form**

Add a new property, or tap **Edit** on an existing property's page. The same box is also on the property part of **Add customer**, and on **New property** inside the new job, new assessment and new quote steps.

**2. Type the name**

Type a short name in **Property name**, at the top of the form — up to 80 characters.

![The Property name box on the add property form](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-name/02-add-property-flyout-named-office.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=c0bcd18a092a9bf35951c00874a72926)

**3. Save**

Save the form as usual. To remove a name later, edit the property, clear the box and save.

### Where the name shows up

Wherever Jobsflow shows a named property, the name leads and the address sits beside or beneath it:

* **The customer page** — the **Properties** list, and the property page's title

  ![A property page titled Office, with the address beneath](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-names/property-page-named.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=e5a23fdb9d1d2c0f432bc5b058456b98)

* **Picking a property** — the **Which property?** step when you create a job, an assessment or a quote

  ![Picking between Home and Office when creating a job](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-name/11-which-property-office-and-home.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=291200cc9364cd77f1ab8440a2b699d7)

* **The visit page** — the address row of the visit's header, and the address sheet that opens from it

  ![A visit at the property named Clubhouse](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-name/03-visit-header-named-clubhouse.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=198cd6c92f2bd6bf642b4687a00927b8)

* **The schedule** — stop cards on the day view and the rows of the route optimization preview

  ![The day view with the Clubhouse name before the street](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-name/01-day-view-430.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=6096dce6a86b95c42db01580ba3f801b)

* **[Dispatch](/help/scheduling/dispatch)** — each job's row

* **Your copy of an invoice** for a customer with two or more properties, and your billing history — see [Invoices](/help/billing/invoices)

* **[Exports](/help/getting-started/exporting-your-records)** — a **Property name** column in both files

> [!NOTE]
>
> **Property names are for you and your team only.** They never appear on anything the customer sees — the customer's copy of an invoice, their portal, quotes, service reports or texts all keep using the address.

### Finding a property by its name

Searching **Customers** also searches property names, so typing *Building A* finds the customer who owns it. The matched property is shown under the customer's name on the row; when more than one of their properties matched, a **+1 more matched** line shows how many others did.

![A customer search matching a property named Building A](https://mintcdn.com/lawnstarter/pC5ta7BB-Zhow3SP/images/proflow/customer-search-row-property/02-search-on-a-site-name.png?fit=max&auto=format&n=pC5ta7BB-Zhow3SP&q=85&s=f61f25b4cacfbc1f64c0a6ae61e56199)

The customer pickers inside new jobs, quotes, assessments and **Record payment** find a property name the same way.

## Address suggestions as you type

Every address field in Jobsflow suggests real addresses while you type, so you can fill a full address in a couple of taps instead of typing it all out. You'll find it on the property form, the customer's billing address, a crew's starting and ending address, the address on an [Add stop](/help/routes/daily-crew-schedules#add-a-stop) form, your home address, and your business address in Settings.

**1. Start typing the street address**

Type at least two characters. A small spinner appears at the right-hand end of the field while Jobsflow looks up matches, then a list of up to five matching addresses drops down under the field. Keep typing to narrow the list — it refreshes as you go.

On the customer and property forms, you can fill in the **City**, **State** and **Postcode** first if you prefer. Jobsflow then looks for the street in that area — typing *123 Main* after *Portland, OR 97214* suggests addresses in Portland rather than Main Streets across the country.

![Address suggestions listed under the Address Line 1 field](https://mintcdn.com/lawnstarter/VHFyQR1S_Nb9zzxU/images/proflow/address-autocomplete/01-suggestions-open.png?fit=max&auto=format&n=VHFyQR1S_Nb9zzxU&q=85&s=0db91da09b9751a1923f62b1bf9fa30b)

**2. Pick the right one**

Tap the address you want. On a computer you can also use the **↑** / **↓** arrow keys to move through the list and press **Enter** to choose. Press **Esc**, or tap anywhere outside the list, to close it and carry on typing by hand.

**3. Check what got filled in**

On a form with separate address fields, **Address Line 1** keeps just the street part — "123 Main St" — and the **City**, **State**, **Postcode**, and **Country** fields below it are filled in for you.

![Address Line 1 holding just the street after picking a suggestion](https://mintcdn.com/lawnstarter/VHFyQR1S_Nb9zzxU/images/proflow/address-autocomplete/02-fields-filled.png?fit=max&auto=format&n=VHFyQR1S_Nb9zzxU&q=85&s=620ca30458f10395f4c42b7668091dee)

On a form with a single address field — a crew's starting or ending address, your home address — the whole one-line address goes into that one field instead.

Every so often the street lands in **Address Line 1** but the **City**, **State**, and **Postcode** below it stay blank. That means the lookup for the address details didn't come back. Nothing is broken and nothing is lost — type those few fields in yourself and save as normal.

**4. Save**

Save the form as usual. The address lands on the record exactly as it was filled in, ready for mapping and routing.

![A new customer with the property address filled in from a suggestion](https://mintcdn.com/lawnstarter/PLA1J-MYs6Ni4fvM/images/proflow/address-autocomplete/03-customer-created.png?fit=max&auto=format&n=PLA1J-MYs6Ni4fvM&q=85&s=da11be8ef92e5c780d4fa18c3b725eaa)

### Inside a pop-up window

Some address fields sit inside a pop-up window rather than a full page — the **Add stop** form on the schedule, for example. There the list of suggestions floats **on top of** the window instead of pushing it around, so the form doesn't jump or start scrolling while you pick an address, and the buttons at the bottom stay where you left them.

![Address suggestions floating over the Add stop window](https://mintcdn.com/lawnstarter/I9EdDUvhZDnzxzCw/images/proflow/address-autocomplete/04-add-stop-suggestions-open.png?fit=max&auto=format&n=I9EdDUvhZDnzxzCw&q=85&s=c79964da5e28af4a6b7d36a9cf673499)

> [!NOTE]
>
> Suggestions are ranked around your **business address** from [Business Profile settings](/help/getting-started/settings), so addresses in your own service area come up first. Only US addresses are suggested.
>
> On a customer or property form, if you've already typed the **City**, **State** or **Postcode** before the street, Jobsflow searches within them — so typing *1 Main St* after entering *Springfield* suggests the Main Street in Springfield, not one in another town.

> [!NOTE]
>
> Suggestions are a shortcut, never a requirement. If nothing matching comes up — a brand-new build, a rural address, a patchy connection — keep typing the address by hand and fill in the city, state, postcode, and country yourself. What you type is saved exactly as entered.
>
> A momentary hiccup in the address lookup is retried for you automatically, so most blips sort themselves out before you notice. When one doesn't, the list simply doesn't drop down — the field never blocks you or clears what you've typed. See [Address issues](/help/support/troubleshooting#address-issues) if it keeps happening.

## Property details

Under the address fields, every property form carries three optional questions — the things a crew needs to know before they get out of the truck. All three are off until you answer them, and you can fill them in when you add the property or any time afterwards.

![The property details questions on the add property form](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/01-create-flyout-with-details-questions.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=a4c8cd22705c1eca1ca77989c816a1c0)

| Question | What it's for |
| - | - |
| **Locked gate** | Switch it on and a box appears for the gate code, where the key is, or how to get in |
| **Dog on property** | Switch it on and a box appears for the dog's name, temperament, and anything the crew should know |
| **Lawn size** | Switch it on and pick **Small**, **Medium**, or **Large** |

![The questions answered](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/02-create-flyout-details-filled.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=5272312fd420de4687a1c4dd9ce088a0)

> [!NOTE]
>
> **Lawn size** only appears if your business does **Lawn Care** or **Landscaping** (or hasn't picked a type of work yet). Other businesses — pool cleaning, HVAC, pest control and so on — never see the question, and a lawn size saved earlier stays hidden from them. If you add Lawn Care or Landscaping to your business later, the question appears and any lawn size already saved comes back — nothing is lost.

### Where the details show up

Only the questions you actually answered get a row — an unanswered question is left off rather than shown as a blank or a "No".

* On the **property page**, in its own card

  ![Property details on the property page](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/04-details-on-property-page.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=4cec794ebc882e6f9acc965538bf0dc5)

* On the **customer page**, inside the Property card, when the customer has a single property

  ![Property details on the customer page](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/01-details-on-customer-page.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=c1c4221951a3e020d066f27d7bb56a27)

* On the **Details** tab of every [visit](/help/routes/visit-page#details) at that property, so the crew has the gate code on the screen they're already working from

### Editing them in place

On the property page and the customer page, the way to change the details sits with them:

* **Edit property details** under the rows, when something's already set
* **Add property details** when nothing is

Either one opens the property editor **over the page you're on**. Save, and the window closes, the rows refresh, and you're back where you were — you never get moved to another screen to type a gate code. (On a visit's **Details** tab there's an **Add property details** row when nothing is set, and it works the same way: the editor opens over the visit.)

![The editor opened in place over the customer page](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/02-editor-opened-in-place.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=73b55d65beb3886d2aa4338f51b907cd)

![The details updated in place](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-details/03-details-updated-in-place.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=de9e6633b5bf09e00da82d057f2560b4)

> [!NOTE]
>
> No **Add property details** or **Edit property details** row? Either your [role](/help/team/roles-and-permissions) can't edit properties, the customer is archived, or the property came from a connected marketplace — those details belong to the marketplace. Any details already set still show; only the way to change them is hidden.

## View property location on map

Properties are automatically geocoded when created or updated. The property page shows a map with the property location marked by a single pin.

The map opens zoomed all the way in on the property, in **satellite** view so you can see the rooftop and lot.

![Property map in satellite view with the property pin](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-map/01-satellite-brand-dark-pin.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=46076e38a52084aaf03ace42763b59b1)

Use the button in the top-right corner of the map to switch between **Satellite** imagery and the full-color street **Map**. The map view shows streets, labels, and surroundings in full color, which makes it easy to confirm the pin sits on the right street and block. As you zoom the map in and out, it also switches between street and satellite views automatically until you press the toggle yourself.

![Property map in full-color street view](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-map/02-full-color-street-brand-dark-pin.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=dd61cbf5f6bb88829900d49171119878)

To verify the location is correct:

1. Click on the property from the customer's page
2. View the map on the property details page
3. If the location is wrong, edit the address and save again

## View property service records

Tap the **Service Records** button in the map section of the property page to open that property's full service history across all services:

* Observations, measurements, materials, and service records
* Searchable by content, service name, or entry details
* Ordered by most recent first
* Click any entry to view the associated service

This provides a complete service history for the property in one place.

See [Service records](/help/routes/service-records) for details.

## Add property notes

Notes are for anything about the property that doesn't fit the [property details](#property-details) questions — access instructions, hazards, where to park, what the customer asked for last time. A locked gate, its code, and a dog on the property each have their own field, so those are better set there than buried in a note.

To add a note about a property:

1. Go to the property page
2. Scroll to the **Notes** card and choose the **Property** tab — it's labelled with the property's [name](#property-names), or its street address if it has none
3. Tap **Add note** at the bottom of the list
4. Enter your notes in the editor
5. Optionally attach photos or documents
6. Tap **Save**

![Property tab of the Notes card](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-notes/01-notes-panel.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=55c40eece8fc0635216920ce936f6617)

![Property note created](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-notes/03-note-created.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=f59dd277c78488dd7c4bba2ffd895a68)

> [!NOTE]
>
> If the customer has only one property, the same Notes card appears on their customer page too, so you don't have to click through.

See [Adding notes](/help/customers/adding-notes) for more details on the notes system.

> [!NOTE]
>
> On a property that came from a connected marketplace, the access details the marketplace sent are read-only, and there's no **Edit** on the property either. You can still tap **+** to add your own notes — they stay in Jobsflow and never sync to the marketplace. See [Adding your own notes to marketplace customers](/help/marketplace/marketplace-customers#adding-your-own-notes-to-marketplace-customers).

## The property's visits

At the bottom of the property page sits a **Visits** card listing the appointments booked at *this* address — a customer's other properties never bleed into it.

It has two tabs:

* **Upcoming** — scheduled visits, soonest first. This is the tab you land on
* **Previous** — completed visits, most recent first, each carrying the completion notes you wrote and any photos from the visit

Each row is the same job card you see everywhere else: the status, the service name, the day, the time window, how long it's booked for, and the crew it's assigned to. Tap a row to open [the visit](/help/routes/visit-page).

![The property's Visits card on the Upcoming tab](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-visits-card/01-upcoming-tab.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=22cc45872f48c5907df9120f06123ab9)

![The Previous tab, with the completion notes on the visit](https://mintcdn.com/lawnstarter/JISEXS6g9xAHtUuQ/images/proflow/property-visits-card/02-previous-tab.png?fit=max&auto=format&n=JISEXS6g9xAHtUuQ&q=85&s=bae4ce6a994e94c5eddd3286f79dc0fd)

Each tab shows three visits at a time, with **Show more** underneath to reveal the next three. A tab with nothing in it says so rather than sitting empty — *No upcoming visits* or *No previous visits*.

> [!NOTE]
>
> For a customer with only one property, this same card appears on their customer page instead — see [Customer history](/help/customers/customer-history#visits). Rows on an [archived customer](/help/customers/archiving-customers) are shown but aren't tappable.

## Add multiple properties

1. On the customer's page, click **Add property** again
2. Enter the second property address
3. Repeat for each additional property

## Edit property information

**1. Go to the property**

Navigate to **Customers** > click the customer name > click the property address.

**2. Tap Edit**

Tap **Edit** at the top of the property page. The editor opens over the page rather than taking you somewhere else.

**3. Update the address or the details**

Make your changes to the property name, the address fields, and to the [property details](#property-details) questions underneath them. You can also check **Set as billing address** to use this property address as the billing address on the customer's invoices.

**4. Save**

Tap **Save**. The property is re-geocoded with the updated address.
