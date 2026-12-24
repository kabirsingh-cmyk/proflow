# Roles & permissions

> Control what each person on your team can see and do with built-in and custom roles

## Overview

Every person on your team has a **role**, and the role decides exactly what they can see and do — which screens they can open, whether they see customer contact details or money, and whether they can manage other people.

Open **Settings** at the bottom of the sidebar, then **Team**, then the **Roles & permissions** tab. You'll see an **All roles** list with each role and how many people hold it.

![The Roles & permissions screen](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/01-roles-permissions-screen.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=0b55c1512616657a7c83d59c88a39b1b)

## The built-in roles

Jobsflow ships with five ready-to-use roles, plus the protected **Owner**. Each role includes everything the one below it can do, and adds more — so they form a ladder from most limited to most trusted.

| Role | Who it's for |
| - | - |
| **Crew Member (Limited)** | Probationary, subcontractor, or junior. Sees and completes their crew's work, sends the customer a service report for it, and can create leads, quotes, assessments, and jobs. No customer contact info, no money, no admin. |
| **Crew Member (Standard)** | Everyday worker / field tech. Completes assigned visits, records parts and charges, and requests parts. The office creates the quotes, jobs, and invoices. Sees no prices, costs, or margins. |
| **Crew Chief** | Senior lead for a single crew. Adds editing job and customer details, managing their crew, and destructive actions — scoped to their own crew. |
| **Manager** | Acts and manages across all crews. Adds the full Money tab plus the service catalog and pricing. |
| **Admin** | Everything except owner-only protections: business profile, payment settings, and team & permission management. |

> [!NOTE]
>
> Field roles (Limited, Standard, Crew Chief) act only on **their own crews**. Managers and admins act across **all crews**.

### The Owner is protected

The business **Owner** isn't a role you can change. The Owner has every permission and can't be edited, demoted, or removed.

Every role's permission grid ends with an **Owner protections** section — things only the Owner can do. They show as locked switches marked **Owner only**: switched on in the Owner's grid, switched off in every other role's, and they can't be given to any other role, custom roles included:

* **Transfer ownership** — handled by the Jobsflow support team
* **Delete the business** — removes every record for good
* **Export your records** — the accounting ledger and the customer book, as CSV files. See [Exporting your records](/help/getting-started/exporting-your-records)

![The protected Owner detail](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/05-owner-protected-detail.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=084e4cf78e965a58df33cac90fb28caa)

## Viewing what a role can do

Click any role to open its detail page. Permissions are grouped into eight cards so they're easy to scan:

* **Jobs & scheduling**
* **Sales pipeline**
* **Customers & properties**
* **In-job records**
* **Money**
* **Reviews**
* **Business config**
* **Team & crews**

Within each card, **View / Edit / Create / Delete** show what the role can do with each kind of record, and individual switches turn specific actions on or off (like *Complete a visit*, *Reschedule an appointment*, or *Cancel a single appointment*).

> [!NOTE]
>
> **Sending the report and sending the invoice are separate.** *Send a service report for your own visit* — under **Team & crews** — lets someone tell the customer what was done, with photos. Putting the bill in the same message still needs the invoice permission, so a role that can report can't quietly start invoicing. Everyone from **Crew Member (Limited)** upwards can send a report for their own crew's work.

![A role's permission matrix](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/02-admin-role-matrix.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=3a8ce0c0be18c4591d8d0fc84365b673)

> [!NOTE]
>
> **Dispatch on-demand jobs**, under **Jobs & scheduling**, lets someone use [Dispatch](/help/scheduling/dispatch) to add visits to many on-demand jobs at once and text their customers. Only the **Admin** role (and the Owner) has it by default; add it to a custom role to let others dispatch. This switch appears only once Dispatch has reached your account.

> [!NOTE]
>
> Some permissions are linked. For example, turning off **See customer contact info** for a role also hides that person's on-my-way texts, invoices, and calls to customers.

## Creating a custom role

If none of the built-in roles fit, build your own.

**1. Start a new role**

On the **Roles & permissions** tab, click **New role**. A blank draft opens.

![The new-role builder](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/06-new-role-builder.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=317570ed59d93436a47d446cd9c92f98)

**2. Name it and pick permissions**

Give the role a **Role name** (for example, "Dispatcher"), then switch on the permissions it should have across the eight groups.

The name is required, and it has to be different from every other role you already have — including the built-in ones.

**3. Save**

Click **Save role**. Your new role appears in the list and can be assigned to members right away.

![A saved custom role](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/07-new-custom-role.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=972466e0fb41341044ce67f44b659187)

There's a **Save role** button at the top of the draft and another in the bar pinned to the bottom of the screen — either one saves. If the name is missing or already taken, saving from the bottom bar scrolls you back up to the name field and puts your cursor in it, with the reason shown underneath, so the button never looks like it did nothing.

![Saving without a role name jumps back to the name field](https://mintcdn.com/lawnstarter/bT__krEgKA1d8u8Y/images/proflow/scroll-to-first-error/01-first-error-scrolled-into-view.png?fit=max&auto=format&n=bT__krEgKA1d8u8Y&q=85&s=2720ffb390b391d4e7d9d5e36ca6cc70)

### Building on a built-in role

Rather than starting from scratch, you can base a custom role on a built-in one. Open a built-in role and click **Edit permissions** — Jobsflow creates a **new** custom role pre-filled with that role's permissions, ready for you to adjust and rename. The original built-in role is never changed.

![Building a custom role from a built-in one](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/03-fork-on-edit-builder.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=39f834ca3d9471dfacb1baac2e1d402d)

![The forked custom role](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/04-forked-custom-role.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=241d412d0b554c4f6561027b3a7d9310)

### Some permissions are reserved

A few high-trust permissions can't be given to custom roles. In the builder those appear locked, with a short label explaining why:

* **Admin only** — powers like issuing a refund, adding a credit, assigning roles, inviting users, or deactivating members stay with the Admin role and Owner
* **Not allowed** — adding a charge and seeing cost/margins can't be granted to a custom role

![Locked permissions in the role builder](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/05-locked-permission-ceiling.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=0880bc180c038c66c8bb3752594b0c35)

## Editing and deleting custom roles

* **Edit a custom role** — open it and click **Edit permissions**. Changes take effect immediately when you save.
* **Delete a custom role** — open it and click **Delete** (or use the role's actions menu). If anyone still holds the role, you'll need to move them to a different role first. Built-in roles can never be deleted.

![A custom role's detail page](https://mintcdn.com/lawnstarter/S7X-CxI_Ah0hOi9B/images/proflow/roles-permissions/08-custom-role-detail.png?fit=max&auto=format&n=S7X-CxI_Ah0hOi9B&q=85&s=2e69034d4c86d11066e3abc821623ccb)

> [!NOTE]
>
> Whenever you change a role — or change a member's role from the [roster](/help/team/team-roster) — the new permissions apply the next time that person acts, no re-login needed.

## Next steps

* [Invite people to your team](/help/team/inviting-members)
* [Manage your team roster](/help/team/team-roster)
