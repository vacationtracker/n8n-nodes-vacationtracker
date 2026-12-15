# n8n-nodes-vacationtracker

The official [Vacation Tracker](https://vacationtracker.io) nodes for [n8n](https://n8n.io/). Vacation Tracker is a leave management tool for teams on Microsoft Teams, Slack and Google Workspace. With these nodes you can manage leaves, TOIL and users from your workflows, and start a workflow when something changes in Vacation Tracker.

- [Installation](#installation)
- [Credentials](#credentials)
- [Operations](#operations)
- [Trigger](#trigger)
- [Usage notes](#usage-notes)
- [Example workflows](#example-workflows)
- [Resources](#resources)

## Installation

Follow the [community nodes installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) and install `n8n-nodes-vacationtracker`.

## Credentials

The nodes use a Vacation Tracker API key.

1. In the Vacation Tracker dashboard, open **Add-ons > API** and create an API key.
2. Give the key the scopes your workflows need (see below). The secret (`vt_live_...`) is shown only once.
3. In n8n, create a **Vacation Tracker API** credential and paste the key.

A key acts as the user who created it and never goes beyond that user's role: admins see the whole company, approvers and location admins see the people they manage. The credential test reads leave types, so the key needs at least `leave-types:read`.

| Scope | Needed for |
| --- | --- |
| `leaves:read` / `leaves:write` | Get leaves / create, update, delete and cancel leaves |
| `leaves:approve` | Approve and deny leaves and TOIL, and add approved leave or TOIL for someone else |
| `toil:read` / `toil:write` | Get TOIL / create, update, delete and cancel TOIL |
| `users:read` / `users:write` | Get users and quotas / update users, quotas, locations and departments, activate and deactivate |
| `balances:read` | User balances and balance projections |
| `labels:read` / `labels:write` | List labels and user labels / assign and remove labels |
| `leave-types:read`, `locations:read`, `departments:read`, `holidays:read` | Lookups and the dropdowns in the node |
| `webhooks:write` | The trigger node, plus the read scope for every event it listens to |

## Operations

**Leave** and **TOIL**
- Create, Get, Get Many (between two dates, optional status filter), Update, Delete
- Approve, Deny, Cancel (with an optional reason)

**User**
- Get, Get Many (filter by status, location, department or label), Update
- Activate, Deactivate
- Move to Location, Move to Department
- Get Balances, Get Projection (balance on a date, or the earliest date with enough balance)
- Get Quotas, Update Quota
- Get Labels, Add Label, Remove Label

**Department**, **Holiday**, **Label**, **Leave Type**, **Location**
- Get Many

The Vacation Tracker node can also be used as a tool by n8n AI agents.

## Trigger

**Vacation Tracker Trigger** starts a workflow on any of the Vacation Tracker webhook events: leave and TOIL (requested, added, updated, approved, denied, cancelled, deleted, expired), users (updated, status changed, quota updated), and changes to locations, departments, leave types, leave policies, holidays, labels, automations, notifications and scheduled reports.

When you activate the workflow, the node registers a webhook in Vacation Tracker and removes it when you deactivate the workflow. Every delivery is checked against its `VT-Signature` header, and deliveries older than five minutes are rejected. The workflow receives the event as Vacation Tracker sends it: `id`, `type`, `createdAt`, `companyId` and `data`, which has the same shape as the matching API resource.

Vacation Tracker only delivers webhooks to public HTTPS URLs, so your n8n instance must be reachable from the internet. On a local n8n, use a tunnel.

Events can arrive more than once. Use the event `id` to skip duplicates.

## Usage notes

- **Dates.** Date fields accept a date or an expression such as `{{ $now }}`. Only the date part is sent.
- **Simplify.** Get and Get Many for leaves and TOIL return the main fields by default, plus the user and leave type names when you include them under **Include Related Data**. Turn off **Simplify** to get the full record.
- **Users.** Pick a user from the list or enter their ID. Deleting a leave or TOIL request returns `{ "deleted": true }`.
- **TOIL deletion.** Only approved, denied, cancelled or expired TOIL requests can be deleted. Cancel an open request instead.
- **Part-day leave.** Turn off **Full Day** and set start and end times in 24-hour `HH:mm` format, in the user's time zone.
- **Slow writes.** Vacation Tracker processes writes asynchronously. If a write takes longer than the API's wait window, the node waits for it to finish (up to about a minute) and returns the final record.
- **Rate limits.** Each API key allows 10 requests per second (burst of 50) and 30,000 requests per month. Dropdowns in the node editor also use requests.
- **Leave conflicts.** When adding a leave for someone else breaks a company automation (for example a blackout period), the API returns the warnings; pick them in **Override Automations** to add the leave anyway.

## Example workflows

Import these from the [`examples`](examples) folder (in n8n: **Workflows > Import from File**), then pick your credentials:

- [`approved-leave-to-payroll.json`](examples/approved-leave-to-payroll.json): **Vacation Tracker Trigger** on `Leave Approved` and `Leave Cancelled` → look up the employee → map the fields → send them to your payroll system.
- [`hris-employee-sync.json`](examples/hris-employee-sync.json): an HRIS webhook → find the Vacation Tracker user by email → update their employee ID and start date.
- [`weekly-who-is-out.json`](examples/weekly-who-is-out.json): every Monday, list this week's approved leaves and post them to Slack.

## Resources

- [Vacation Tracker API v2 reference](https://vacationtracker.io/developers/api-v2)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## Version history

See [CHANGELOG.md](CHANGELOG.md).
