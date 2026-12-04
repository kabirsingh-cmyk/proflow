# Message templates

> Change the default wording of the texts Proflow writes for your customers — once, in one place

## Overview

Every time Proflow offers to text a customer — on my way, a visit confirmation, an invoice, a payment reminder and more — it writes the message for you. **Message templates** let you change that starting wording once, so every future text of that kind opens with your words instead of Proflow's.

You can still edit any single text before you send it. A template only changes the wording each text *starts* with.

> [!NOTE]
>
> Only team members whose [role](/help/team/roles-and-permissions) lets them change billing defaults can see and edit message templates.

## Opening your templates

Go to your business **Settings** page. Just above **Export your records**, the **Customer texts** card reads *Customize default text messages sent to customers* and shows how many of your templates you've changed — for example **17 templates · 2 customized**.

![The Customer texts card on business settings](https://mintcdn.com/lawnstarter/82V5nohFpZN05Qdg/images/proflow/message-templates/01-business-settings-customer-texts-card.png?fit=max&auto=format&n=82V5nohFpZN05Qdg&q=85&s=0d93b24dbfa3666184dc079d9683ccbd)

Tap **Message templates** to open the list.

## The template list

The list groups every template by when it's sent:

* **Before the visit** — On my way, Job booked, Visit confirmation, Visit rescheduled, Visit rescheduled (date pending), Assessment scheduled, Photo request, Photo request follow-up, Request received (sent when a customer sends a request from your [request form](/help/customers/contact-form))
* **After the visit** — Service report (\$0), Service report, Google review request
* **Quotes** — New quote, Updated quote
* **Getting paid** — Invoice, Payment reminder, Payment receipt, Customer portal link

![The Message templates list](https://mintcdn.com/lawnstarter/9X1sKiK3iVUiHHm_/images/proflow/message-templates/02-list-430.png?fit=max&auto=format&n=9X1sKiK3iVUiHHm_&q=85&s=68309b4d1361cbe1cbf7d1d6bea5a0c1)

Each row shows the template's name, the start of its wording, and a short line saying where it's used. Words in curly brackets, like `{first name}`, are **placeholders** — Proflow fills them in with the real details for each customer when the text is written.

A template you've changed wears a **Custom** badge.

![A customized template in the list](https://mintcdn.com/lawnstarter/uw2Ao3WofAmfou8v/images/proflow/settings/message-templates-visit-confirmation-custom-430.png?fit=max&auto=format&n=uw2Ao3WofAmfou8v&q=85&s=2f9c06c6d8ae126a5069072d7b7e416c)

### The Dispatch visit template

If [Dispatch](/help/scheduling/dispatch) has reached your account, the **Before the visit** group also lists **Dispatch visit** — *Sent after you dispatch visits*. Its stock wording is *"With `{depth}` inches of snow, we'll be out for your `{service}` on `{day}`. See you then."* It's the draft in the text sheet that opens over the Done screen after a Dispatch pass, and you can still edit the message there before you send it.

![The Dispatch visit template in the list](https://mintcdn.com/lawnstarter/lu5O9BfzLsizdwEn/images/proflow/dispatch/k10-01-message-templates-list-430.png?fit=max&auto=format&n=lu5O9BfzLsizdwEn&q=85&s=e1a04605d6bb63e211d93516e4b06690)

![Editing the Dispatch visit template](https://mintcdn.com/lawnstarter/iBa_UQXSvYVR5COO/images/proflow/dispatch/k10-02-dispatch-visit-editor-430.png?fit=max&auto=format&n=iBa_UQXSvYVR5COO&q=85&s=d7aae5b8ade7e41272b690141cddea16)

> [!NOTE]
>
> **On my way** has one extra rule: if you've saved your own On my way message on a specific property, that property's message still wins. The template is used everywhere else.

## Editing a template

**1. Open the template**

Tap any row in the list. The editor shows the template's name, where it's sent, and a **Message** box with the current wording.

![Editing the Payment reminder template](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/editor-custom-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=6721d7a732c65d69b36ed69b6b287e75)

**2. Change the wording**

Type in the **Message** box as you would anywhere else. Placeholders appear as small labels inside the text — each one behaves as a single unit, so Backspace removes the whole placeholder at once.

To add a placeholder, tap one of the buttons under the box (for example **+ First name** or **+ Invoice link**) and it drops in where your cursor is. A counter in the corner shows how long the message is and how much room is left. For a text template, the counter measures the message the way it's actually sent — with your business name and contact line added — so the limit is a little lower than 1,600 characters. Typing an emoji or a curly quote shrinks the limit to less than half, and you'll see the number drop. If the message is over the limit when you tap **Save**, Proflow asks you to shorten it.

**3. Check the preview**

Under the buttons, **What your customer gets** shows the text as a customer would receive it, with sample details filled in (in bold) and your business name and contact line added the way Proflow adds them to a real text.

**4. Save**

Tap **Save**. You're taken back to the list, a **Saved** message confirms it, and the row now shows your wording with a **Custom** badge.

![The list after saving a template](https://mintcdn.com/lawnstarter/OJVGYkgAPR94f5Fu/images/proflow/message-templates/list-saved-toast-430.png?fit=max&auto=format&n=OJVGYkgAPR94f5Fu&q=85&s=05488e5220bc6ad7d0f584d4a456fb98)

### If you remove a placeholder

You can delete any placeholder — Proflow never blocks you from saving. When a placeholder the message normally relies on is missing, its button is highlighted with **Not sent to customer**, so you know that detail (a date, or a link, for example) won't be in the text.

![A missing placeholder marked Not sent to customer](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/editor-missing-required-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=4d732854283d06c267344024444df29c)

The only thing that stops **Save** is an empty message — the button then reads **Write a message to save**.

### Leaving without saving

If you tap the back arrow with unsaved changes, Proflow asks **Discard changes to …?** Tap **Discard** to leave without saving, or **Keep editing** to go back.

![The Discard changes dialog](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/discard-dialog-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=fe04db520312a6697ab9a7b05dc9d0dc)

## Going back to the default wording

Open a customized template and tap **Reset to default message** under the preview. Proflow asks you to confirm — *Your custom text will be deleted. Future texts will use the default message.*

![The Reset to default dialog](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/reset-dialog-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=e87fd934ca63fcb25a5e67cfedc42f7b)

Tap **Reset to default** to confirm, or **Keep custom text** to change your mind. After a reset, the list shows **Back to the default message** and the **Custom** badge is gone.

![The list after resetting a template](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/list-back-to-default-toast-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=5bad9c6357349e98b5a810e171fcf508)

> [!TIP]
>
> Typing the default wording back in by hand works too — saving a message that matches Proflow's default simply puts the template back on the default.

## When your payment settings change

The **Invoice** and **Payment reminder** texts often mention how customers can pay. If you turn online payments on or off — for example by connecting card payments or a payment app — any **custom** Invoice or Payment reminder template is marked **Needs review** in the list, in case your wording now describes the wrong way to pay.

Open the template to see the notice: *Your payment settings were updated — Review this template to ensure your payment instructions are accurate.*

![A template that needs review after a payment settings change](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/editor-needs-review-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=c31c9b769964656bd09c22c82f46022d)

* Edit the wording and tap **Save**, or
* Tap **Keep custom text** if your wording is still right — the notice and the badge go away without changing anything.

![The editor after keeping the custom text](https://mintcdn.com/lawnstarter/9f5VZPhReLoqBBE4/images/proflow/message-templates/editor-kept-custom-text-430.png?fit=max&auto=format&n=9f5VZPhReLoqBBE4&q=85&s=3dd821881d612f240cdb657839253b3c)

Templates still on the default wording never need review — Proflow's default already matches your payment settings.

## Saving a text as the default while you send it

You don't have to visit settings to change a template. When you edit a text in one of the send sheets, a **Save as the default … text** switch sits under the message — for example **Save as the default Visit confirmation text**.

![The Send Confirmation sheet with the Save as default switch on](https://mintcdn.com/lawnstarter/2bdHOrgFY3yVHSrr/images/proflow/service-appointment-detail/19-send-confirmation-sheet-save-as-default-on.png?fit=max&auto=format&n=2bdHOrgFY3yVHSrr&q=85&s=896b4c559a3c9eba8aa55e434be04cd4)

Turn the switch on, then send (or **Copy**) the text as usual. The wording you sent becomes the template, with the customer's details turned back into placeholders, and the template shows as **Custom** in your list from then on. The switch starts off every time you open a sheet, so nothing changes unless you ask.

You'll find the switch on:

* The shared texting sheet — **On my way**, **Send Confirmation**, reschedule notices, quotes and photo requests
* The send report step after completing a visit
* Confirming a booked assessment visit
* The **Customer portal** sharing sheet on a customer's page
* The **Send invoice** screen and the payment reminder screen

![The Send invoice screen's Message box with the Save as default switch](https://mintcdn.com/lawnstarter/PzlmjY2kQJPRdl_a/images/proflow/invoicing/send-invoice-screen-message-block-430.png?fit=max&auto=format&n=PzlmjY2kQJPRdl_a&q=85&s=8599ac8c1e40175917d700152a9cdcac)

If the text you've edited has lost a detail the template relies on, the switch warns you — for example *Missing \{invoice link} — not sent to customer* — but still lets you save.

![The reminder screen warning about a missing invoice link](https://mintcdn.com/lawnstarter/CQATGbww7SGZc_up/images/proflow/invoicing/send-reminder-screen-save-as-default-missing-link-430.png?fit=max&auto=format&n=CQATGbww7SGZc_up&q=85&s=dead3d35b1ae510300e25b51ce7cefb0)

> [!NOTE]
>
> The switch only appears for team members whose role lets them change billing defaults.

## Related pages

* [Texting your customers](/help/customers/texting-customers) — how texts are sent
* [Business Profile settings](/help/getting-started/settings)
* [Sending invoices](/help/billing/sending-payment-links)
