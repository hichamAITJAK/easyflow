# Product Requirements Document
## COD Order Management Platform — Technical Specification

**Version:** 2.0 (supersedes v1.0 — full refactor)
**Audience:** Engineering. This document describes what to build. It does not
cover business model, hosting, or rollout planning.

---

## 1. Purpose

A multi-tenant platform for Moroccan cash-on-delivery (COD) e-commerce
sellers. It replaces manual order handling (spreadsheets, WhatsApp) with:
automatic order ingestion from e-commerce platforms, a structured
confirmation workflow for agents, automatic parcel creation at delivery
couriers, warehouse/fulfillment tracking via barcode scanning, and financial
tracking (commissions, invoicing, courier settlement reconciliation).

The platform has a web application (Laravel + Inertia) and a mobile
application (Expo/React Native) for confirmation agents and fulfillment
agents.

## 2. Actors and roles

| Role | Platform | Scope |
|---|---|---|
| **Owner** | Web (full access), Mobile (Admin navigator) | Full tenant access: stores, users, rules, billing, all orders |
| **Manager** | Web (scoped access), Mobile (Admin navigator) | Same as Owner except billing/tenant settings; manages agents and assignment/commission rules |
| **Confirmation agent** | Web (scoped), Mobile (Confirmation navigator) | Only orders assigned to them (or within their store/product scope) |
| **Fulfillment agent** | Mobile (Fulfillment navigator), Web (scan workspace) | Only confirmed orders ready to ship, across all stores in the tenant — no access to any other web screen |

**Account manager** (role `account_manager`, web only) is platform staff,
not a tenant role, and not the Manager above:

- Created only by the super admin, who gives him his businesses and his
  pay in the same form (the Team page's agent form: photo, identity, pay
  mode cards, then his businesses). One account manager can hold many businesses; a
  business has at most one.
- He works in one business at a time as its admin. The business he has
  open is `users.active_business_id`; his `business_id` column stays
  empty, and reading `$user->business_id` returns the open business. That
  is what lets every tenant screen, scope and check serve him unchanged,
  and what keeps him off every list of a business's own users.
- A switcher in the header names the business he is in and leads to the
  others; his home page lists them with the work waiting in each; his
  dashboard is the super admin's, limited to his businesses.
- Inside a business he can do what its admin can, plus reset the password
  of any of its users, the admin included. He can never create, edit or
  suspend a business.
- The business's admin never sees him in the Team page and cannot edit or
  delete him. A change he makes on an order shows his name with
  "(Account manager)" in its history.
- The platform pays him, never the business: a salary, a commission, or
  both. The commission is an amount per delivered order, set per business,
  written to his own ledger (`account_manager_ledger_entries`) at the rate
  of the day the order is delivered. Test orders never count; a delivered
  order that comes back takes the commission back, even after a payout; a
  business moved to another manager leaves the first what he earned.
  Nothing of it appears in a business's Commissions or Finance pages. The
  super admin marks what is owed as paid and records salaries paid.

**Fulfilment manager** (role `fulfilment_manager`, web only) is platform
staff like the account manager, for the warehouse side:

- Created only by the super admin (Super admin > Team > Fulfilment
  managers), with his businesses and pay in the account manager's form.
  A business has at most one fulfilment manager, besides its account
  manager (`businesses.fulfilment_manager_id`).
- Same switcher and `active_business_id` model. With no business open he
  is on his own space: a dashboard across his businesses (parcels by
  business and courier, his fulfilment agents with their parcels and
  commissions, what he is owed) and his pay page.
- Inside a business he has the fulfilment agent's screens (scan
  workspace, parcels, products, stock) and the Members page limited to
  fulfilment agents: he adds, edits and removes them there. He is not
  the business admin: no orders, customers, settings, finance or messages.
  "Add fulfilment agent" on his dashboard asks which business, opens it
  and goes to the new-agent form.
- Pay works like the account manager's: salary and/or a commission per
  delivered order of each business, in the same ledger
  (`account_manager_ledger_entries`). A delivered order pays the
  account manager and the fulfilment manager each their own rate.
- Product research: the super admin gives him products to find, to
  test or to make a sample (see Product research in section 3).

**Super admin** (role `super_admin`, web only) runs the platform from
`/super-admin`, and can also work inside any business:

- The same business switcher as the account manager, listing every
  business. Opening one (`users.active_business_id`) puts him in the
  tenant app as its admin: orders, team, stores, finance (cash tracking,
  settlements), commissions, and Reviews, which the
  business admin does not have. Like the account manager, his `business_id` column stays empty and reading
  `$user->business_id` returns the open business.
- Coming back to any `/super-admin` page closes the open business
  (`CloseBusinessOnPlatformPages`): the panel reads across businesses.
- The business admin never sees him in the Team page and cannot edit or
  delete him. A change he makes on an order shows his name with
  "(Super admin)" in its history.
- **Cash tracking** (`/super-admin/cash-tracking`): every business's
  courier accounts in one table, each row naming its business, with the
  same figures as a business's own Cash tracking page (shipped, delivered,
  returned, collected, delivery cost, still owed, last settlement). A
  business filter narrows it to one.
- **Profit calculator** (`/super-admin/profit-calculator`): the per-unit
  profit calculator lives in the super admin panel only; business admins
  no longer have it.
- **Accesses**: per business, the super admin stores its logins (delivery
  company accounts, stores, bank accounts, emails, social media, other):
  name, website, login, password and notes; login, password and notes are
  encrypted (`business_accesses`). The account manager of the business
  reads them (`/manager/businesses/{id}/accesses`), never edits them. The
  business's own people never see them.
- **Creatives** run on the platform, not in a business
  (`/super-admin/creatives`): the super admin creates the products
  (testing, active, inactive) and their links, requests content, reviews
  it (edits, validate) and pays it. Products and requests belong to no
  business, and no business admin sees the module. These Creatives
  products are their own list (`creative_products`), with no link to a
  business's Products (from its stores or added by hand), which stay the
  business's own; the super admin browses and manages those inside a
  business he opens.

**Creatives editor** (role `creatives_editor`, web only) makes the videos
and statics of the Creatives products. He is platform staff of the super
admin, not of a business:

- He belongs to no business (`business_id` always empty) and never enters
  the tenant app. He signs in to his own Creatives screen (`/creatives`):
  his requests, a daily push on his active products, and his pay.
- Only the super admin adds, edits and disables editors
  (`/super-admin/creative-editors`, the same form a Team page has: photo,
  identity, status, password); the Team page of a business does not show
  or create them.
- The platform pays him per validated request, written to its own ledger
  (`creative_commissions`, `paid_at` when paid). Nothing of it appears in
  a business's Commissions, invoices or Finance pages.
- Pay works like a business's agents: on **Creative commissions**
  (`/super-admin/creative-commissions`, same screen as Commissions) the
  super admin invoices lines (one `creative_invoices` row per editor,
  `CRV-` number, issued) and marks the invoice paid, which pays its lines.
  A single uninvoiced line can also be paid from the Creatives page: it
  gets its own invoice, paid at once. A line already on an invoice is paid
  with that invoice. The editor reads his own lines and invoices (PDF
  included) at `/creatives/commissions`.

On mobile, **Owner and Manager share the same navigator** ("Admin"),
differentiated internally by permission checks, not separate app builds.
Confirmation agent and Fulfillment agent each get a fully separate
navigator — different screens, different navigation structure, not the same
screens with hidden sections. See section 9 for why.

## 3. System modules

The platform is organized into these functional modules. Each is expanded
into detailed use cases in section 6.

1. **Stores** — connect and manage e-commerce store integrations
2. **Products** — catalog synced from stores, used for scoping and stats
3. **Orders** — the central entity; ingestion, assignment, confirmation, status tracking, manual creation, test orders
4. **Confirmers** — confirmation agent management, scope, performance
5. **Delivery** — courier integrations, parcel creation, tracking, settlement
6. **Blacklist** — risky/repeat-refusal client tracking
7. **Commissions** — per-agent earnings ledger and rules
8. **Invoicing** — periodic settlement statements derived from the commission ledger
9. **Statistics** — confirmation rate, winning products, revenue, trends
10. **Team performance** — per-agent and team-wide performance tracking and alerts
11. **Order status overview** — cross-store, all-status visibility for owners/managers
12. **Fulfillment** — warehouse-side scan-driven parcel handling
13. **Test orders** — isolated order flow for internal testing, with no side effects
14. **Reviews** — what happy customers sent, kept against the product as
    proof and as material for ads. Internal only, never shown to customers.
    - Four kinds: `screenshot` (one or several images of a chat, 5 MB
      each), `voice` (one audio file, 10 MB), `video` (one clip of 10
      seconds at most) and `text` (the customer's words, 2,000 characters).
    - A review belongs to one product. The order is optional; when the
      review starts from an order it fills in the customer and limits the
      choice to that order's products.
    - Optional details: customer name and city, source (WhatsApp by
      default), a short transcript, an internal note, and whether the
      customer agreed to be used in ads.
    - Confirmation agents, the account manager and the super admin
      (inside the business) add and delete (`manage-reviews`). The
      business admin does not see the section.
      No approval step, no commission. Deleting removes the files too.
    - Adding from the Reviews page asks for the store first, then lists
      that store's products (plus the products added by hand, which
      belong to no store). A confirmation agent is offered only the
      stores assigned to him, and the server refuses a product outside
      them unless it is a product of an order of his own.
    - Files live on the private disk under a random name and are served
      only through `ReviewController::file`, to the review's own business:
      a chat screenshot shows the customer's name, number and photo.
    - Screens: the Reviews page (a gallery of cards with kind tabs and
      filters), the Add review popup (also opened from an order), and the
      review details popup (zoom, players, edit details, delete).
15. **Messages** — conversations between two people. Never a group.
    The rules live in `TeamChat`.
    - The business admin has no Messages: no menu entry, no page
      (`use-messages`), and nobody can write to him.
    - Who talks to whom: team members (confirmation, fulfilment) with
      each other; the account manager with everyone in the team of a
      business he looks after; the super admin with every account
      manager. The account manager writes first and the team answers:
      he is not in their "New conversation" list (`TeamChat::canStart`).
      The teams cannot reach the super admin. Creatives editors have no
      messages.
    - Where a conversation lives: in the business of whichever of the
      two is a business's own person (`conversations.business_id`). The
      super admin and an account manager are both platform staff: their
      conversation belongs to no business (the column is empty).
    - Who reads: the two people, plus the account manager working in
      the business, who reads every conversation between the business's
      own people without taking part (the "Team" tab, read only). A conversation with the account manager or the super admin
      is read by its two people alone, except that the super admin, with
      a business open, reads every conversation of that business (the
      account manager's included) in the Team tab, read only. On his
      own page (`/super-admin/messages`) the same tab is "Everyone":
      every conversation of the platform, every business, each named
      with its two people and their business, read only (he cannot
      answer or delete in them).
    - Three pages, one board. Inside a business (`/messages`): the
      conversations of that business. The account manager's own menu
      (`/manager/messages`): his conversations of every business he
      looks after and with the super admin, each person named with the
      business. The super admin's (`/super-admin/messages`): all of
      his. The last two are the "wide" view; their JSON calls carry
      `?wide=1` and their menu counts everything waiting. A business
      given to another account manager takes its conversations out of
      the first one's sight.
    - A message is text (4,000 characters), one photo (JPG, PNG or WebP,
      5 MB, shrunk to 1,600 px), an order, or a mix, and may answer an
      earlier message.
    - Orders travel only between the account manager and confirmation
      agents, never to fulfilment, never to
      the super admin, and only inside their own business: in the wide
      view an order card shows but is not sent or opened. A
      confirmation agent sends and opens only the orders assigned to
      him; on an order that is not his he sees the card without the
      customer's name.
    - Editing: the sender, for 5 minutes. The first text is kept in
      `messages.original_body` and the message shows "edited".
    - Reactions: each of the two people can react to a message with one
      emoji from a fixed set (`Message::REACTIONS`); the same emoji takes
      it back, another replaces it. Readers who do not take part cannot
      react. A deleted message loses its reactions. The composer has an
      emoji picker (recently used first).
    - Deleting: the sender; the account manager in a conversation he
      takes part in; the super admin in his. Nobody
      else deletes what the super admin wrote. The row stays as "This
      message was deleted"; its photo is removed from the disk.
    - Kept 15 days: `messages:prune` runs daily and removes older
      messages with their photos, then the conversations left empty.
      Deleting a user removes all of their conversations and photos.
    - No live connection, so no "typing", "online", "last seen" or
      "seen". The page asks for news every 5 seconds (12 when nothing
      has happened for a minute, never while the tab is hidden); the
      menu shows the number of messages waiting.
    - Photos live on the private disk under a random name and are
      served only through `MessageController::image`, to people who can
      read the conversation. Message text is not encrypted, so it can
      be searched.

- **Product research** (platform-wide, no business, like Creatives).
  The super admin gives a fulfilment manager a card: a product to find,
  for a **test** or for a **sample** (échantillon).
    - A card has a product name, a description, up to 10 images, links,
      a checklist, notes, a due date and one fulfilment manager. Only the
      super admin writes, edits or deletes it
      (`/super-admin/research`, gate `manage-research`).
    - The form shows the card as it will look on the board, beside it.
      The first photo is the cover ("Make cover" puts another first;
      `image_order`). Photos are checked before upload (type, 8 MB, 10
      max); links get `https://` added and duplicates are refused; a
      pasted list becomes one checklist step per line. Closing with
      changes asks first.
    - The fulfilment manager sees only his own cards
      (`/fulfilment-manager/research`). Both sides tick the checklist
      (who and when is kept), change the status and comment (text and
      up to 4 photos of 8 MB). Ticking the first step moves a card from
      To do to In progress.
    - Status: to do, in progress, found (`done`), not found. The card
      page shows the next move: Start research, Mark as found, Not
      found, Reopen.
        - **Mark as found** may say what was found, all optional: price
          per unit (MAD), supplier (link or name), delivery days, a note.
          It can tick every step left.
        - **Not found** needs a reason (no supplier, price too high, bad
          quality, out of stock, other) and may add details.
        - Found and not found stamp `completed_at`. Reopening clears it
          and forgets the outcome. Nothing else happens when a card is
          found: no product is created, and no money is counted.
    - Each move is a line in the card's timeline (`research_task_events`:
      created, status, found, not_found, reopened), shown between the
      comments by day.
    - A comment is changed only by its author (marked "edited"). Its
      author or the super admin removes it, with its photos.
    - The menu shows how many cards changed since one last opened them
      (a change clears the other side's `admin_seen_at` / `assignee_seen_at`). The
      pages refresh on their own every 20 to 30 seconds.
    - Images live on the private disk under a random name and are
      served only through `ResearchController::file`, to the super admin
      and the card's fulfilment manager. All writes go through
      `ResearchService`.

## 4. Non-functional requirements

| Category | Requirement |
|---|---|
| Performance | The confirmation screen (agent's primary daily tool) must respond in near-real time. No screen central to the confirmation workflow should require more than one network round trip to render. |
| Security | Client PII (`name`, `phone`, `address`) is encrypted at the application layer before persistence. No plaintext PII in logs, error messages, or exception reports. |
| Tenant isolation | No tenant can access another tenant's data under any circumstance, including via guessed/manipulated IDs, background jobs, or admin tooling. Enforced at two layers: model-level global scope + policy checks (see section 8). |
| Scalability | Data model and query patterns must support high order volume per tenant without degrading confirmation-screen performance. Use indexed, tenant-scoped composite indexes; avoid unbounded table scans; pre-compute aggregate statistics rather than calculating them live. |
| Auditability | Every order status change is logged with actor, timestamp, and reason (where applicable). Commission entries are append-only. Cancellation and return reasons are structured, not free text. |
| Rate limiting | Inbound webhooks and the platform's own API are rate-limited per tenant/per store, not just per IP. |

## 5. Technical stack (fixed decisions)

- **Backend:** Laravel, MySQL/MariaDB (not PostgreSQL — decided; no
  Row-Level Security, tenant isolation is enforced in application code)
- **Web frontend:** Inertia.js + Vite, Laravel Wayfinder for route/action
  generation, Laravel Fortify for authentication
- **Mobile:** Expo + React Native, three separate navigators by role (see
  section 9), token auth via Laravel Sanctum
- **Cache/rate limiting:** Redis — cache and rate limiting only, never a
  durable queue
- **Order ingestion queue:** durable, database-backed queue table — webhook
  payloads must never be at risk of loss under memory pressure
- **Push notifications:** Expo push service (wraps FCM/APNs) — used instead
  of client polling for time-sensitive events (new order assigned, status
  updates)
- **Third-party integrations (stores and couriers):** layered pattern —
  Controller → Operation Service → Manager → Connection Service. Every
  connection service implements a shared interface for its domain and
  translates the provider's raw response into a shared DTO before returning
  it. See section 8 for the enforced rules.
- **Analytics:** every dashboard (admin, agent, super admin, mobile) and the
  agent performance check read from one shared calculation,
  `DashboardMetrics`, which counts live from the `orders` table by each
  order's current status, and takes commissions from the commission ledger.
  One calculation means the same business and period always show the same
  numbers. *(Changed 2026-11: this replaces the pre-computed
  `daily_stats_summary` table as the dashboards' source. The old table, its
  queued listeners and the nightly rebuild still run, unused, until the
  new numbers are trusted; then they are removed. Passages below that say
  "pre-computed summary" describe that old source.)*
- **Platform finance:** the super admin dashboard (and the account
  manager's, for his businesses) has the same Finance card as a business
  admin: income, cash to receive, last settlement, parcel pipeline, summed
  over the selected businesses (`PlatformFinance`). Its "Delivered by"
  filter lists every courier account as "Courier — Business"; "All" is
  the default.
- **Courier costs:** what a parcel costs comes from the courier's API when
  it quotes a price. For couriers that quote none (Coliix, Ameex), and for
  a business with its own negotiated deal, `CourierTariffService` works it
  out from the courier's public price list per pickup city
  (`courier_city_rates`) and the account's own prices
  (`delivery_accounts.tariff`: a maximum delivery price and a refused
  price). Delivery price of a city: the public price capped at the
  maximum; a city on no public list costs the maximum. The cost is written
  when the parcel's status changes, never at
  creation: delivered pays the delivery price, refused the refused price, a
  return or a cancellation adds nothing, and a
  parcel still on its way costs nothing yet.

## 6. Detailed use cases

### 6.1 Stores

**UC-1: Connect a store**
Actor: Owner. Owner selects a platform (Shopify, YouCan, ...), authorizes
the connection, system stores encrypted credentials, registers webhooks
(order create/update/cancel), and imports recent historical orders in the
background.

**UC-2: Multi-step store + courier onboarding**
A guided flow: (1) choose e-commerce platform, (2) connect and authorize
the store, (3) connect one or more delivery couriers for that store,
specifying covered cities per courier. Courier connection is optional at
this stage — a store can be fully functional with delivery accounts added
later, with orders flagged for manual delivery creation in the meantime.
Store setup progress is persisted so an interrupted setup can resume.

### 6.2 Orders — ingestion and lifecycle

**UC-3: New order arrives via webhook**
Inbound webhook is signature-verified, deduplicated by
`(store_id, external_order_id)`, written to a durable queue table, and
processed asynchronously: normalized, PII-encrypted, checked against
blacklist/duplicate rules (unless `is_test`, see UC-13), and created with
status `new`.

**UC-4: Nightly reconciliation**
For each connected store, re-fetch recent orders and import anything
missing (recovers from a missed/failed webhook). Idempotent.

**UC-5: Add an order manually**
Actor: Owner, Manager, or Confirmation agent (per tenant configuration).
A manual entry form (client name, phone, address, city, product(s),
quantity) creates an order with `source_platform = 'manual'`. It goes
through the same duplicate/blacklist checks as any other order and enters
the same status pipeline starting at `new` (or `assigned`, if created
directly for a specific agent).

**UC-6: Assign an order to a confirmation agent**
Automatic (round-robin/load-based, per store/product rule) or manual
override by Owner/Manager. If no eligible agent exists for the scope, the
order remains `new` and is visibly flagged as unassigned — never silently
lost.

**UC-7: Agent confirms an order**
Agent sees client name, phone, address, product(s), price on one screen;
can edit before confirming; has a one-tap WhatsApp deep link to the
client's number. Confirming transitions status to `confirmed`, fires
`OrderConfirmed`, which triggers commission calculation and the delivery
push (unless `is_test`).
The screen follows the call: (1) call the customer, with the count of
calls that reached nobody (read from the status history) and what became
of the same phone's other orders; (2) a checklist of the points to say,
and the details taken on the call, saved as the agent leaves each field:
address, city, a second phone (`customer_phone_secondary`, encrypted) and
a preferred delivery time (`preferred_delivery_time`); (3) the result,
one button per outcome. A callback or a follow-up keeps the time to ring
again in `callback_at`, cleared by the next outcome. Once the order is
shipped, only its notes stay editable.

**UC-8: No-answer / retry handling**
Agent marks `no_answer` with a scheduled follow-up (configurable delay).
After a configured max number of attempts, system auto-transitions to
`cancelled` with reason `client_unreachable`.

**UC-9: Cancellation with structured reason**
Cancelling an order (agent, manager, or system) requires a reason code
from a fixed list (see section 7.3). Free text is only allowed alongside
the `other` code, never as a substitute for it.

**UC-10: Duplicate / blacklist detection**
On order creation, the client's phone (via HMAC hash, never decrypted for
comparison) is checked against recent orders and the tenant's blacklist.
Matches are flagged visibly on the order for the assigned agent to see
before proceeding. Skipped entirely for `is_test` orders.

**UC-11: Order status overview**
Actor: Owner, Manager. A cross-store view grouping all active orders by
status (e.g. a column-per-status board), so bottlenecks are visible
without opening individual orders. Reflects current data — should be
backed by an indexed, filterable query (by store, agent, date range), not
a full unbounded scan.

### 6.3 Delivery

**UC-12: Auto-create a parcel at the delivery courier**
On `confirmation_status = confirmed`, the system selects the tenant's
delivery account covering the client's city, calls that courier's
connection service, and on success stores the tracking number, sets
`confirmation_status = submitted_to_courier`, and initializes
`delivery_status = awaiting_pickup`. On failure (no covering courier, or
API error after retries), the order is flagged for manual delivery
creation — never silently stuck. Skipped entirely for `is_test` orders
(see UC-25).

**UC-13: Track delivery status updates**
Courier webhook or scheduled poll updates `delivery_status` through
`in_transit` → `delivered`, or → `returned_in_transit` with a structured
return reason (section 7.4). `delivered` finalizes commission (UC-16).
`returned_in_transit` is the courier's claim only — see UC-17 for the
physical confirmation step that follows.

**UC-14: Delivery attempt failed**
Distinct from `no_answer` (which happens pre-shipment, on
`confirmation_status`). When the courier's driver cannot reach the client
or the address at the point of delivery, `delivery_status` moves to
`delivery_attempt_failed`, with its own retry count and scheduled
re-attempt, separate from the confirmation-stage retry counter.

**UC-15: Expected courier settlement**
For each delivery account, the system computes the expected amount to be
collected from clients and eventually transferred to the seller: the sum
of `total_amount` for orders in `delivered` status, attributed to that
courier, within a selectable date range. Owner/Manager can record the
*actual* amount received from the courier for a given period; the system
displays the variance (expected vs. actual) for reconciliation. This is a
report + a manual entry point — it does not require a live payout API from
the courier.

### 6.4 Fulfillment (scan-driven)

Available on both the mobile Fulfillment navigator and a web workspace at
`/fulfillment`, which a fulfillment agent lands on directly at login. The
web version exists because a warehouse phone's browser reads barcodes
through the camera without anything to install, and because a packing
bench's USB/Bluetooth handheld scanner types into a focused input. Both
clients call the same endpoints and share one copy of the scan rules (see
section 7.3), so neither can permit a transition the other forbids.

**UC-16: Fulfillment queue**
Actor: Fulfillment agent. A single list of all orders with
`confirmation_status = submitted_to_courier`, ready to ship, aggregated
across every store in the tenant — not scoped to one store. This is
intentionally a different scope model than confirmation agents use.

**UC-17: Scan-driven status updates**
Fulfillment agents never manually select a status from a menu. Every
`delivery_status` transition on the fulfillment side happens by scanning a
barcode/QR code (containing the order's tracking number) with the phone
camera:
- Scan when packing/preparing, before the courier has collected the
  parcel → sets `delivery_status = ready_for_pickup` and logs a
  `ParcelReadyForPickup` event. This is distinct from `awaiting_pickup`
  (which only means the parcel was registered at the courier) — this scan
  confirms the parcel is physically staged and ready, from the warehouse
  side.
- Scan when a returned parcel physically arrives back at the warehouse →
  sets `delivery_status = return_received` and logs a
  `ParcelReturnReceived` event. This closes the loop distinctly from the
  courier's own `returned_in_transit` update (UC-13), which only reflects
  what the courier's system reports, not physical warehouse receipt.
  Blacklist scoring and stock-return logic should key off
  `return_received`, not `returned_in_transit`, since the courier's report
  alone isn't a confirmed physical fact yet.

**UC-18: Notify on shipment**
When `delivery_status` transitions to `in_transit` (UC-13, courier
confirms collection), the system sends a notification (push, and
optionally WhatsApp to the client) that the order is now out for delivery.
The `ready_for_pickup` scan (UC-17) triggers a separate, internal-only
notification (e.g. to the owner/manager), since it reflects warehouse
readiness, not confirmed courier movement.

Lookup for every scan is by tracking number → order, a single indexed
query; no manual order search should be required in this flow.

### 6.5 Confirmers (agent management and CRM)

**UC-19: Manage confirmation agents**
Actor: Owner, Manager. List agents, invite new ones, assign scope (store
and/or product-level, per `agent_scopes`), deactivate/reactivate.

**UC-20: Best-client outreach**
Actor: Confirmation agent. A list of the agent's past clients who are good
candidates for a new product suggestion — e.g. clients with a `delivered`
order history and no returns/blacklist flags, sorted by order count or
recency. Each entry has a one-tap WhatsApp deep link, same pattern as
UC-7's confirmation contact flow. This is a proactive outreach tool, not
tied to a specific incoming order.

**UC-21: New order notification**
Actor: Confirmation agent (mobile + web). Push notification the moment an
order is assigned to them (see UC-6), so they don't need to keep the app
open or poll for updates.

**UC-22: Performance warning**
When a confirmation agent's rolling confirmation rate (or another
configured metric) drops below a tenant-configured threshold over a
configured period, the system notifies the agent (and optionally their
manager). This reads from the same pre-computed stats used for dashboards
(section 6.6) — it does not run its own live aggregation.

### 6.6 Statistics and team performance

**UC-23: Dashboard statistics**
Confirmation rate, winning products, delivery success rate, revenue —
filterable by date range, store, agent. Read from a pre-computed summary
table, updated near-real-time via queued event listeners on order status
changes, with a scheduled job that fully recalculates the summary as a
correctness safety net. `is_test` orders are excluded from every
aggregate, unconditionally (section 6.7).

**UC-24: Team performance and progress tracking**
Actor: Owner, Manager. A view of performance trends over time per agent
and per team (not just a snapshot) — e.g. week-over-week confirmation
rate, so a manager can see whether a change (new assignment rule, new
agent) is helping or hurting. Backed by the same pre-computed summary
table, queried across a date range rather than a single point in time.

### 6.7 Test orders

**UC-25: Create a test order**
Actor: Owner or Manager only. Creates an order identical in structure to a
real one, flagged `is_test = true`. Hard rules, enforced at the code level,
not just the UI:
- **Never included in any statistics aggregate** — the stats event
  listener and the reconciliation job must both filter `is_test = false`
  unconditionally. This is not a display-layer filter; it must be
  impossible to leak into `daily_stats_summary`.
- **Never sent to a real delivery courier.** The delivery Manager service
  must check `is_test` before resolving/calling any connection service. On
  a test order reaching `confirmed`, the delivery step is skipped entirely
  and the order is marked with a distinct terminal state (e.g.
  `test_completed`) rather than `sent_to_delivery`.
  courier account.
- **Excluded from blacklist/duplicate checks** — a test order's (likely
  fake or reused) phone number must not pollute the blacklist or trigger
  duplicate flags on real orders.
- **Visibly marked in every UI** it appears in (a persistent badge/label on
  the order, in both web and mobile), so no confirmation or fulfillment
  agent mistakes it for a real shipment.
- May still be assignable to a real confirmation agent, if the test is
  specifically meant to exercise the assignment/confirmation flow — this
  does not conflict with the stats exclusion rule above.

## 7. Order status state machine

Orders carry **two independent status fields**, not one — this matches how
the business already operates (confirmation agents and delivery/fulfillment
track different things, on different systems, at different times) and
avoids collapsing two different questions ("did the client confirm?" vs.
"where is the physical parcel?") into a single value.

- **`confirmation_status`** — owned by the confirmation workflow, set by
  agents (or the system, for automated transitions like auto-cancel).
- **`delivery_status`** — owned by the delivery/fulfillment workflow, set
  by courier webhooks/polls and by fulfillment agent scans. Only populated
  once `confirmation_status` reaches `submitted_to_courier`.

### 7.1 Confirmation statuses

| Status | Meaning | Set by |
|---|---|---|
| `new` | Order just arrived, unassigned | System (ingestion) |
| `assigned` | Given to a confirmation agent | System (auto) or Manager |
| `confirmed` | Client confirmed the order | Agent |
| `confirmed_followup` | Confirmed, but needs a follow-up (missing detail) before shipment | Agent |
| `callback` | Agent needs to call again later (client asked to be called back) | Agent |
| `fake` | Agent suspects a fake/prank order | Agent |
| `voicemail` | Reached voicemail, not a live no-answer | Agent |
| `no_answer` | No answer on the phone | Agent |
| `busy` | Line was busy | Agent |
| `whatsapp_sent` | Agent messaged on WhatsApp instead of calling, awaiting reply | Agent |
| `cancelled` | Closed before shipment | Agent, Manager, or System (auto, after max no-answer attempts) |
| `submitted_to_courier` | Parcel successfully created at the delivery courier (API success) — terminal state for the confirmation side | System |
| `test_completed` | Terminal state for confirmed test orders (UC-25) | System |

`is_duplicate_flagged` remains a separate boolean flag (UC-10), not a
status value — it can be true alongside any of the statuses above.

### 7.2 Delivery statuses

Only relevant once `confirmation_status = submitted_to_courier`.

| Status | Meaning | Set by |
|---|---|---|
| `awaiting_pickup` | Parcel registered at courier, not yet collected | System (on submission) or courier webhook |
| `ready_for_pickup` | Fulfillment agent has scanned and physically staged the parcel; courier has not yet collected it | Fulfillment agent scan |
| `in_transit` | Courier has collected the parcel and it's on the way | Courier webhook/poll |
| `postponed` | Delivery rescheduled | Courier webhook/poll |
| `changed` | Client changed something after shipment (address, product) | Courier webhook/poll |
| `delivery_attempt_failed` | Courier's driver couldn't reach the client/address at the point of delivery | Courier webhook/poll |
| `refused` | Client refused the parcel at the door | Courier webhook/poll |
| `delivered` | Client received and paid | Courier webhook/poll |
| `returned_in_transit` | Courier reports the parcel as being sent back; physically still with the courier | Courier webhook/poll |
| `return_received` | Fulfillment agent has scanned the returned parcel back into the warehouse; it is physically here, not with the courier | Fulfillment agent scan |
| `cancelled_at_courier` | Parcel cancelled on the courier's side | Owner/Manager action (via courier cancel API) |

`return_received` is the status that should drive any downstream business
logic that depends on the return being *certain* (e.g. blacklist scoring,
stock restocking) — `returned_in_transit` is only the courier's claim and
can still be reversed or wrong.

### 7.3 Transition rules

- Exactly one service method is permitted to change `confirmation_status`
  directly, and exactly one separate service method is permitted to change
  `delivery_status` directly (see section 8). No controller, job, or
  webhook handler sets either column directly.
- Every confirmation-status transition fires a generic
  `ConfirmationStatusChanged` event; every delivery-status transition fires
  a generic `DeliveryStatusChanged` event — both unconditionally, feeding
  the audit log and stats. Specific events (`OrderConfirmed`,
  `OrderCancelled`, `OrderDelivered`, `OrderReturned`) fire in addition,
  for statuses with dedicated business logic.
- Backward transitions (e.g. `confirmed` → `assigned`) are permitted only
  for Owner/Manager, must always be logged with a reason, and must never
  bypass the audit log.
- A parcel that needs to be cancelled after `submitted_to_courier` requires
  calling the courier's cancel-parcel operation (via the same connection
  service interface), not just a local status change — this is what sets
  `cancelled_at_courier`.
- A safety job flags orders that haven't changed `delivery_status` in more
  than a configurable number of days while in `awaiting_pickup`,
  `ready_for_pickup`, or `in_transit`, for manual review — these must never
  silently disappear from visibility.

### 7.4 Structured reason codes

**Cancellation reasons** (`orders.cancellation_reason_code`, applies to
`confirmation_status = cancelled`):
`client_unreachable`, `client_changed_mind`, `price_too_high`,
`found_cheaper`, `duplicate_order`, `blacklisted_client`,
`invalid_address`, `invalid_phone`, `out_of_stock`, `fraud_suspected`,
`agent_error`, `other` (requires accompanying free-text note).

**Return reasons** (`orders.return_reason_code`, applies to
`delivery_status = returned_in_transit` / `return_received`):
`client_refused`, `client_unreachable_at_delivery`, `wrong_address`,
`payment_issue`, `damaged_in_transit`, `other` (requires accompanying
free-text note).

These are two separate enums — never merged — since "why did we cancel
before shipping" and "why did delivery fail" are different questions with
different downstream reactions (e.g. repeated `client_refused` or
`client_unreachable_at_delivery` should feed into blacklist scoring;
pre-shipment cancellations should not).

## 8. Integration architecture (stores and couriers)

Both store integrations (Shopify, YouCan, ...) and delivery courier
integrations (Speedaf, Sendit, ...) follow the same layered pattern:

```
Controller
  → Operation Service   (business logic, orchestration)
    → Manager            (resolves which connection service to use)
      → Connection Service  (implements a shared interface; talks to ONE
                              provider; translates its raw response into a
                              shared DTO before returning)
```

Rules, enforced in code review / CI, not just convention:
- Two separate interfaces: `StoreConnectionInterface` and
  `DeliveryConnectionInterface` — never merged, since their operations
  differ (fetch orders / register webhooks vs. create parcel / get status).
- A connection service never returns a provider's raw response array to
  the Operation Service — it must translate to a shared DTO first, keeping
  the raw payload only as an optional field for logging.
- The Operation Service never branches on provider/courier name. That
  branching is only permitted inside the Manager's resolution method.
- Both requests into and responses out of a connection service are DTOs,
  never raw arrays or Eloquent models.
- Adding a new store platform or courier requires adding exactly one new
  connection service class and registering it in the Manager — nothing
  else in the codebase changes.

## 9. Mobile application architecture

Three separate navigators, selected once at login based on
`user.role`, not a single screen tree with hidden sections:

- **Admin navigator** (Owner + Manager): broad access — stores, products,
  users/confirmers, assignment/commission rules, order status overview,
  statistics, invoicing, courier settlement.
- **Confirmation navigator**: order queue (scoped to the agent), the
  single-screen confirmation UI (UC-7), best-client outreach (UC-20),
  personal performance (UC-22).
- **Fulfillment navigator**: the unified ready-to-ship queue (UC-16), the
  camera scan screen (UC-17), and nothing else — no order editing, no
  manual status controls.

This separation exists because the three jobs share almost no UI, not
because of a permissions technicality — building one shared screen tree and
hiding blocks per role would carry unused code and navigation complexity
into every agent's app for jobs they never do.

Shared across all three navigators: authentication (Sanctum tokens), the
underlying API client, and any common design-system components. Only the
navigation structure and screens differ.

**Push notifications:** Expo's push service is used for time-sensitive
events (`OrderAssigned` → confirmation agent, the `in_transit`
`DeliveryStatusChanged`-triggered shipment notice, performance warnings).
The app registers a push token on
login and sends it to the backend; the backend calls Expo's push API
directly — no client-side polling loop for these events.

**Camera scanning:** implemented via the device camera reading QR/barcode
formats. The scanned value is the order's tracking number, looked up
directly against the `orders` table (indexed on tracking number) — no
manual search step. Scan input must be debounced to avoid re-triggering
the lookup many times per second while the camera holds the code in frame.

## 10. Data model (entities)

Core entities, each carrying an indexed `tenant_id` except where noted:

- **`tenants`** — the paying business
- **`users`** — role: `owner`, `manager`, `confirmation_agent`,
  `fulfillment_agent`
- **`agent_scopes`** — links a user to a store and/or product they can
  access
- **`stores`** — platform, encrypted credentials, webhook secret,
  connection status
- **`products`** — synced from a store
- **`delivery_accounts`** — courier, encrypted credentials, covered cities
- **`client_blacklist_entries`** — phone hash + reason, tenant-scoped
- **`orders`** — see below for the full field set relevant to this
  refactor
- **`order_items`**
- **`order_status_events`** — append-only audit log of every transition
- **`commission_rules`** — per agent/store/product, trigger status,
  amount/percentage
- **`commission_ledger_entries`** — append-only; corrections are reversal
  entries, never edits
- **`invoices`** *(new)* — a generated settlement statement over a period,
  summarizing ledger entries for one agent or the whole team; references
  the ledger entries it covers rather than duplicating amounts
- **`courier_settlements`** *(new)* — one row per delivery account per
  reconciliation period, storing the computed expected amount and the
  manually recorded actual amount received
- **`order_ingestion_queue`** — durable webhook processing queue
- **`daily_stats_summary`** — pre-computed dashboard source, always
  excludes `is_test` orders
- **`device_tokens`** *(new)* — push notification tokens, linked to a user,
  supports multiple devices per user

**Key fields on `orders` relevant to this refactor** (in addition to those
already defined — client PII encrypted, store/agent references):
- `confirmation_status` (see section 7.1) and `delivery_status`, nullable
  until `confirmation_status = submitted_to_courier` (see section 7.2) —
  two separate columns, replacing the single `status` field from the
  original design
- `is_test` (boolean, default false)
- `source_platform` (includes `'manual'` as a valid value alongside store
  platform names)
- `cancellation_reason_code`, `return_reason_code` (nullable, per section
  7.4)
- `ready_for_pickup_at`, `return_received_at` (nullable timestamps,
  mirroring the corresponding `delivery_status` values, set only via
  fulfillment scan actions per UC-17 — kept as explicit timestamp columns
  in addition to the status enum so "time spent in this state" can be
  queried directly without scanning `order_status_events`)
- Composite indexes must include `tenant_id` and `created_at` in every
  access-pattern index used by dashboards or agent queues. Add a dedicated
  index on `(tenant_id, delivery_status)` for the fulfillment queue (UC-16)
  and on tracking number for scan lookups (UC-17).

## 11. Event catalog

Events with dedicated business logic attached (build these):
`OrderCreated`, `ConfirmationStatusChanged` (generic, always fires),
`DeliveryStatusChanged` (generic, always fires), `OrderAssigned`,
`OrderConfirmed`, `OrderCancelled`, `OrderSubmittedToCourier`,
`OrderDelivered`, `OrderReturnedInTransit`, `ParcelReadyForPickup`,
`ParcelReturnReceived`, `OrderDeliveryCreationFailed`, `CommissionEarned`,
`CommissionReversed`, `ClientFlaggedBlacklist`,
`AgentPerformanceWarningTriggered`, `WebhookSignatureVerificationFailed`.

Note: `OrderReturnedInTransit` (courier's claim) and `ParcelReturnReceived`
(warehouse-confirmed) are separate events precisely so that listeners with
different confidence requirements can pick the right one — e.g. a
"notify owner a return is coming" listener can use the former, while
blacklist-scoring and stock-restocking listeners must use the latter.

Every listener that reacts to order lifecycle events must check
`order.is_test` where relevant (commission, stats, delivery dispatch) and
no-op for test orders rather than relying on the event never firing for
them — defense in depth against the test-order rules in UC-25 being
bypassed by a future change elsewhere in the codebase.

### 11.1 Implementation status

All classes below exist under `app/Events/`. "Dispatched" means a real
code path fires it today; "seam only" means the class exists (with a
docblock explaining what should call it) but nothing does yet, usually
because the feature that would trigger it isn't built (courier dispatch,
fulfillment scanning, performance monitoring).

| Event | Namespace | Status | Fired from |
|---|---|---|---|
| `OrderCreated` | `Order` | Dispatched | `OrderService::createManualOrder`, `OrderSyncService::upsertOrder` (new rows only) |
| `ConfirmationStatusChanged` | `Order` | Dispatched | `OrderService::updateStatus` |
| `DeliveryStatusChanged` | `Order` | Dispatched | `OrderService::updateDeliveryStatus` |
| `OrderAssigned` | `Order` | Dispatched | `OrderService::assign` (auto via `AssignAgentOnOrderCreated`, manual via `OrderController::assign`) |
| `OrderConfirmed` | `Order` | Dispatched | `OrderService::updateStatus` |
| `OrderCancelled` | `Order` | Dispatched | `OrderService::updateStatus` |
| `OrderSubmittedToCourier` | `Order` | Dispatched | `OrderService::updateStatus` (via `createShipment`) |
| `OrderDelivered` | `Order` | Dispatched | `OrderService::updateDeliveryStatus` |
| `OrderReturnedInTransit` | `Order` | Dispatched | `OrderService::updateDeliveryStatus` |
| `ParcelReadyForPickup` | `Order` | Seam only | UC-17 fulfillment scan endpoint not built yet |
| `ParcelReturnReceived` | `Order` | Seam only | UC-17 fulfillment scan endpoint not built yet |
| `OrderDeliveryCreationFailed` | `Order` | Seam only | Courier dispatch not built yet (`SenditService`/`OzonExpressService::addParcel` are unfinished stubs) |
| `ClientFlaggedBlacklist` | `Order` | Dispatched | `CheckBlacklistOnOrderCreated` listener |
| `CommissionEarned` | `Commission` | Dispatched | `CalculateAgentCommission` listener |
| `CommissionReversed` | `Commission` | Seam only | No code creates a reversal ledger entry yet |
| `AgentPerformanceWarningTriggered` | `Performance` | Seam only | No performance-monitoring job exists yet |
| `WebhookSignatureVerificationFailed` | `Webhook` | Dispatched | `ShopifyWebhookController`, `YouCanWebhookController` |

Not in this list but implemented for the same reasons (decoupling a
side effect from the code that triggers it): `App\Events\Store\StoreConnected`,
fired once a store's row exists as connected — feeds
`SyncStoreDataOnConnected` (initial product/order import) and
`RegisterOrderWebhookOnConnected` (per-platform webhook subscription via
`EcomPlatformInterface::registerOrderWebhook()`), both queued.

Listeners currently wired (see `app/Listeners/`):
`CheckBlacklistOnOrderCreated`, `CheckDuplicateOnOrderCreated`,
`AssignAgentOnOrderCreated`, `RecordOrderCreatedStat` (queued),
`LogOrderStatusEvent` (the sole writer of `order_status_events`, on both
status-changed events), `UpdateDailyStatsOnStatusChanged` (queued, on both
status-changed events), `CalculateAgentCommission`.

## 12. Open items requiring a business decision before implementation

- **Commission direction for "invoicing"**: confirm whether the
  amount tracked is what the manager owes the agent (standard commission
  payout) or a different direction/structure. The ledger and invoice
  design in this document assumes the former; confirm before building
  UC-8/UC-15 (`invoices` table).
- Number of contact attempts before auto-cancel on `no_answer` (UC-8).
- Number of delivery attempts before `delivery_attempt_failed` escalates
  to a cancellation/return path (UC-14).
- Performance warning thresholds and measurement period (UC-22) — must be
  configurable per tenant, but a sensible default needs to be chosen.
- Whether manual order creation (UC-5) is available to confirmation agents
  or restricted to Owner/Manager only.
- Exact fields required for a manual order (UC-5) — minimum viable set vs.
  full parity with store-sourced orders.