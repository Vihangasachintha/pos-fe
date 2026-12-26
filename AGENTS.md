# Herath SuperPOS • Frontend

Read the shared project guide at `../be/PROJECT_GUIDE.md` when the backend checkout is available. Use this guide for Angular code, styles, localization, generated API clients, component tests and browser tests. Read `../be/AGENTS.md` before changing a shared contract. Paths below are proposed browser routes. Preserve working routes and deep links.

## Implement the requested workflow

- Inspect the existing shell, router, feature folders, component library, styles, icon and chart sets, forms, API generation and test scripts. Reuse the project's strict TypeScript and Angular conventions. Prefer focused components, typed reactive forms, explicit view models and shared accessible primitives. Avoid a second UI framework, duplicate stores or untyped API objects.
- Keep data access in typed services. Cancel or ignore obsolete searches, use server filtering and stable pagination, and keep loading and failures local to the affected panel. Use server totals for the whole filtered set. Never derive a summary from the visible page alone.
- For V32 restyling, preserve navigation, field meaning, existing shortcuts, scanner focus, permissions, request payloads, calculations and storage. Use isolated fixtures only in previews or tests. If asked for a prototype, keep it isolated from production. Do not add charts, statuses, controls, pages or metrics simply to fill space.
- For a new workflow, implement the real interaction, persistence and error paths. Avoid placeholder actions, invented sales data and silent fallback to mock responses.

## Shared POS controls

Use the same control for the same task across POS pages. The global stylesheet owns control dimensions, theme tokens, keyboard focus and validation styling. Use shared catalogue, administration and loading components where they fit. Feature styles control placement and workflow-specific layout. [Global styles](src/styles.css) · [Catalogue styles](src/app/catalogue.css) · [Administration styles](src/app/administration.css)

| Control | Standard |
| --- | --- |
| Inputs | Use native controls with a persistent visible label, a shared 44 px minimum height, the 10 px control radius and the `--field` and `--outline` tokens. Match input type and keyboard to the value. Keep placeholders as examples or hints. Put actionable errors beside the field and associate them with `aria-describedby` and `aria-invalid`. [Global styles](src/styles.css) |
| Dropdowns | Use a native select for short choices such as statuses. Reuse `CatalogueChoice` with its typed server-side search and pagination for suppliers, products, categories, brands and locations. Match dropdown size, border and label spacing to other controls in the row. Use the existing `allChoices` and `noneSelected` translations for unrestricted filters and empty optional form values. [CatalogueChoice](src/app/catalogue-choice.ts) |
| Search | Keep search placement and focus predictable. Reuse `createSearchInput` where debounced search applies and preserve scanner input and IME composition. Preserve the current query while results load or fail. [Search helper](src/app/search-input.ts) |
| Buttons and action links | Use native buttons for actions and links for navigation. Set `type="button"` on buttons that perform an action within a form without submitting it. Use `.primary` for the main action in a panel and `.secondary` for supporting actions. Use `.catalogue-link` with the matching variant for navigation styled as a button. Secondary actions need a visible `--outline` border at rest, a semibold label and a clear keyboard focus ring. Use the shared accent for hover or focus and keep dangerous actions visually separate. [Global styles](src/styles.css) · [Action links](src/app/catalogue.css) |
| Action groups and states | Reuse `.actions` and `.admin-actions` for page or form actions. Keep action order predictable and allow long labels to wrap. Keep loading and disabled states distinguishable and retain the control's size during a pending operation. Use `LoadingSkeleton` for data panels that depend on a pending read. [Administration styles](src/app/administration.css) · [Loading skeleton](src/app/loading-skeleton.ts) |

- Give list filters a clearly labeled panel above results and KPIs. Keep the common controls easy to reach, group additional options in a labeled disclosure when needed and put **Clear filters** with the filter controls. [Inventory filters](src/app/stock-controls.html)
- For a compact desktop filter grid, use up to three equal-width columns for single-value inputs and dropdowns, around 256 CSS px per control on wide screens. Reflow to two columns and then one as space narrows or labels wrap. Keep dropdowns aligned even when some offer search underneath. Align date and numeric inputs that share a row while leaving date ranges enough room for both values. Use proportions that suit full forms, multiline controls and existing cashier flows. [Inventory layout](src/app/stock-controls.css)
- When changing a shared control, check its existing callers for geometry, label wrapping and interaction. Verify both themes, localized labels, narrow reflow and keyboard focus. Check the applicable hover, error, busy and disabled states using the [verification checklist](#verify-before-handoff).

## Workflow map

| ID and proposed route | Required behavior when working on this flow |
| --- | --- |
| P01 `/login` | Show generic login failure. Return safely to a local requested route. On logout or expiry clear protected caches and state. Back navigation must not reveal records. |
| P02 `/account` | Edit contact details and preferred language. Keep identifiers, username, status and last sign-in read-only. Honor reauthentication for sensitive changes. |
| P03 `/settings/fields` | Search by field key or label. Show affected placements before saving. Support cancel, confirmed reset, language controls and stale-revision recovery. |
| P04 `/suppliers` | Search name, company, phone and email. Preserve leading zeros. Warn about duplicates. Deactivate safely while retaining historical links. |
| P05 `/products/setup` | Maintain translated categories and single-name brands. Show duplicate checks and reassignment impact. |
| P06 `/products` | Prioritize exact SKU or barcode, then multilingual names. Show filters, saleability, both prices, available quantity and nearest eligible expiry. |
| P07 `/products/new` and `/products/{id}/edit` | Preview list price after offer. Respect piece and weight precision and locked units. Optional initial batch uses P08. Never edit on-hand through the product form. |
| P08 `/inventory/receive` | Distinguish actual supplier from preferred supplier, bill date from arrival, receipt from batch. Support several batch rows and a default location. |
| P09 `/inventory` | Separate physical, available, damaged, held and expired quantities. Drill into batches, costs and locations. Keep unit labels visible. |
| P10 `/inventory/movements` | Filter by code, product, batch, time, type, location and reference. Show before, change, after, actor and reason. Preview corrections and handle stale counts. Blank is not zero. |
| P11 API only | Preserve the sale integration. Exercise it via API for browser test setup. Do not create a checkout route from a layout example. |
| P12 `/sales` | One row per invoice. Show Split for multiple confirmed methods. Preserve filters, distinct invoice totals and separate refund status. |
| P13 `/sales/{id}` | Display historical item snapshots, walk-in fallback, current permitted contact details, payment legs, confirmed amounts and outstanding balance. Preview refundable limits, quantities, credit, restock, reason and pending legs. |
| P14 `/expenses` | Distinguish expense date, deadline and paid time. Paid bills leave reminders and remain in spending totals. |
| P15 `/notifications` | Per-admin in-app settings and localized inbox. Link to the subject. Reading an alert leaves its underlying condition active. |
| P16 `/dashboard` | Show real sales, transactions, spending, catalogue counts, restocking, expiry and due bills as available. Show freshness and retry per failed panel. Link each metric to the matching filtered list or invoice. |

## State, privacy and localization

- Load authenticated preferences and the shared field registry before rendering protected forms. Use stable keys across 170 switches and 310 placements. Hiding a field removes associated inputs, filters, columns, details and searches. Clear stale filters and omit hidden values from ordinary edits. Preserve stored data and server calculations.
- When Storage Location is off, hide its children, aggregate existing balances and use the configured default on new receipts. Require explicit resolution for ambiguous adjustments. For hidden mandatory fields without safe values, block only the affected create action and link to settings. Keep independent keys separate even when labels match.
- Save settings atomically with the current revision. On conflict, preserve edits and offer a refresh or comparison. Invalidate related configuration, summaries and stale tabs. Field visibility and route guards cannot replace server access checks.
- Keep `en`, `si` and `ta` message keys aligned. Translate whole parameterized messages, statuses, validation, confirmations, alerts, filters and empty states. Prefer the enabled user language, then the store default. For data labels fall back to the first nonblank translation. Never translate free-form names, identifiers or barcodes. Keep at least one enabled language and an enabled default.
- Use fonts and line heights supporting Sinhala and Tamil combining marks. Preserve IME composition and rapid scanner input. Test language changes without losing drafts, filters, scroll or focus. Record any need for review by fluent speakers.
- Format exact LKR values and weighted quantities without binary floating-point arithmetic. Keep plain dates independent of browser timezone. Use Asia/Colombo for trade instants. Show full amounts, tabular digits and right-aligned numeric columns. Keep zero, unavailable, empty, stale, busy and failed states distinct.
- Use the established cookie and CSRF flow. Never store session secrets in browser storage. Do not log payment evidence, credentials or customer data. Preserve safe drafts on errors. Prevent duplicate submission and keep the same request key and payload for an uncertain retry. Use a new key for a genuinely changed operation after resolving any uncertain result.
- Handle 401 by reauthenticating, 403 by explaining restricted access, 409 by showing changed values for review, 422 by mapping field errors and 503 by offering safe recovery. Localize stable codes. Make the request ID available for support. No optimistic success for payments, refunds or inventory.

## Dashboard V32 visual system

Use only V32. If supplied, inspect `references/dashboard.png`, `navigation.png`, `light.png`, `cards.png` and `form.png` in the reference set. Otherwise use the written V32 specification. Ignore video framing, sample branding, demo values, cursors and transition artifacts. Keep the Herath brand. Build real components. Prioritize correct workflow and accessibility above cosmetic fidelity.

### Shell and geometry

- Place future signed-in pages in the shared Angular shell. Let the shell span the available viewport width, with 16 px side padding on desktop and 12 px below 768 px. Use the Account page as the reference for the outer spacing.
- At 1440 × 800 start with 14–16 px vertical insets, a 240 px sticky walnut sidebar with 16 px padding, a 20 px workspace gap and an 80 px raised header. Align the header and panels on a 12-column grid with 16–20 px gutters.
- Use a subtle wood grain confined to the frame, base `#482D20` with bands near `#68432D` and `#352219`. Use an inset group background, raised brand plaque and 44–48 px navigation keys. Mark the current link with an orange stripe, weight and surface change. Expand nested links in one recessed panel. Allow sidebar scrolling on short displays. Keep bottom utilities reachable.
- Arrange available title, recessed search and tools without duplicated headings or fake shortcuts. Prefer four equal summary cards around 168–184 px high, an 8/4 main row around 350–380 px and 6/6 lower panels where real content fits. Let text expand the row.
- Use shared semantic tokens for both themes, overlays, autofill, charts and focus indicators. Keep the same geometry and walnut frame. Apply the saved or system theme before first paint. Preview unexposed themes separately.

| Role | Graphite | Pearl |
| --- | --- | --- |
| Canvas / panel | `#121317` / `#222328` | `#D5D6DA` / `#F9F9FC` |
| Raised / recessed | `#2A2C32` / `#18191E` | `#FFFFFF` / `#ECEEF3` |
| Divider / field boundary | `#393B43` / `#80848F` | `#D4D7E0` / `#707481` |
| Text / secondary / muted | `#F5F6F8` / `#C2C5CF` / `#A9AFBC` | `#181A21` / `#454B5B` / `#515969` |
| Accent focus / teal series | `#FFB465` / `#54CEBF` | `#934100` / `#087469` |
| Positive / warning | `#65DBAC` / `#FFCB69` | `#11684B` / `#805000` |
| Critical / informational | `#FF9398` / `#96BCFF` | `#AF2435` / `#245AA8` |

- Pair orange `#FF982F` with dark ink `#251505`. Use `#873900` for meaningful orange edges on light backgrounds as needed. Verify rendered contrast. Avoid purple glow, glass panels, decorative clutter and page-wide gradients.
- Use a 4 px spacing rhythm, 18–22 px panel padding, 16–20 px panel radii, 8–10 px control radii, restrained highlights, shallow insets and soft shadows. Use one outline icon set at 18–20 px. Start with 26/32 titles, 18/24 headings, 14–16 px body and 28–32 px key values. Allow script-specific line height.
- Prefer a 68/32 form split when supporting content exists. Use persistent labels, 40–44 px fields, nearby errors, one primary action and separated destructive controls. Keep semantic tables, 44–52 px rows, keyboard-reachable actions and scrolling confined to a labeled table region.
- Use zero-based quantitative bars, honest scales, distinct series markers and a text or table equivalent. Reserve gauges for bounded measures. Never animate amounts through false values. Preserve existing cashier focus, fixed targets and 48–56 px frequent touch controls where present.
- Use 100–140 ms control feedback, 160–200 ms disclosures and 180–240 ms dialogs. Honor reduced motion and forced colors. Reserve space during loads and prevent layout shifts. Do not move repeated targets.
- Use `LoadingSkeleton` for pending route checks and when a panel is waiting for data it needs to render. Choose the table, list, form or details layout that fits the content. Keep placeholders decorative and non-interactive, and use the component's localized loading status. Keep navigation, search and form drafts available during local refreshes. End the skeleton on success, an empty result or failure, and keep save and posting feedback on the affected controls.

### Responsive and accessible behavior

- Below 1280 px use a compact labeled rail and two summary columns. Below 1024 px stack charts and forms. Below 768 px use a drawer and wrapping tools. Below 480 px favor one column. Reflow earlier for long content. Never scale the entire UI or hide overflow to mask clipping.
- Target WCAG 2.2 AA. Use native elements, landmarks, a skip link, visible labels, linked errors, accessible icon names, current-route and expanded states. Check text contrast of 4.5:1, large text and meaningful controls 3:1. Provide visible unobscured focus. Aim for 44 × 44 px touch targets and 32 × 32 px compact icons, respecting the 24 px minimum unless an applicable exception is documented.
- Support keyboard activation, Escape where appropriate, modal focus containment, inert background and restored focus. Announce important asynchronous results once. Keep critical errors visible and avoid color-only meaning.

## Verify before handoff

1. Use the detected package manager and declared scripts for lint, type checks, tests and production build. Run affected browser tests with Playwright where configured. Check generated client drift and locale key parity.
2. Exercise populated, empty, zero, missing, failed, busy, disabled and focused states. Test long labels, `LKR 12,345,678.90`, rapid input, stale settings, submission retries and logout followed by Back.
   For skeleton changes, hold and release a read in a browser test to check placement, the localized status and the transition to content, an empty result or an error. Check reduced motion and narrow layouts.
3. For shared visual changes inspect both themes at 1440×800, 1366×768, 1024×768, 768×1024, 390×844 and 320×640. Include expanded navigation, dense table, longest form and existing cashier surface where relevant. Check 200% text, 320 CSS px reflow, keyboard-only use, reduced motion, contrast and all three languages.
4. Compare settled screenshots to V32 when available. Fix alignment, spacing, hierarchy and clipping, then recapture. Report tested viewports, locales, commands, screenshot paths, deviations and gaps. Separate lab observations from field measurements. Where real-user data exists, target p75 LCP ≤ 2.5 s, INP ≤ 200 ms and CLS ≤ 0.1. Never claim accessibility certification or pixel-perfect fidelity from a screenshot.

## Frontend commit handoff

- Follow the [manual phase commit handoff](../be/PROJECT_GUIDE.md#manual-phase-commit-handoff). Inspect frontend Git status, staged changes and recent commits with read-only commands. If the feature is already committed, report its SHA and subject. Approval of one phase applies only to that phase.
- When asked for a message, give a copy-ready **Frontend (`fe`)** block with a lowercase phase ID, an imperative subject and a body. Describe the user workflows, state and error handling, localization or generated client changes that apply, then name the frontend checks that passed.
- For an approved phase, give exact PowerShell commands from the workspace root using `git -C .\fe`. Put scoped staging and staged-diff review before the separate commit command. Keep later-phase changes outside the staged diff. The owner runs the Git write commands.
