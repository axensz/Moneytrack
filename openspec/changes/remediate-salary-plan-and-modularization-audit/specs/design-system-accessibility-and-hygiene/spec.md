## ADDED Requirements

### Requirement: Refactored and new UI surfaces meet WCAG 2.1 AA contrast in light and dark themes (M6)
All UI surfaces introduced or refactored in PR #96 MUST follow `DESIGN.md` semantic contrast tokens so primary brand fills and primary text on `card`/`muted` surfaces achieve at least `4.5:1` contrast for normal text in both light and dark themes.

#### Scenario: Primary filled button renders in dark mode
- **WHEN** `RepairPlanPreviewSection` renders its primary confirmation button in dark mode
- **THEN** it MUST use `bg-primary-solid text-primary-foreground` (never `bg-primary text-primary-foreground`) so contrast meets WCAG 2.1 AA

#### Scenario: Primary brand text renders on card or muted surfaces in dark mode
- **WHEN** `ReconciliationSections`, `ChatActionCard`, `ChatComposer`, `ChatMarkdown`, `PlanScoreCard`, or `PlanDistributionCard` render primary-colored text on card or muted surfaces
- **THEN** they MUST use `text-primary-on-surface` rather than `text-primary`

### Requirement: Refactored components expose valid HTML semantics, ARIA states, and >= 44px touch targets (M6)
Every refactored modal, form, chat control, notification preference control, and financial plan action MUST provide valid landmark/list markup, explicit label associations, button types, toggle states, and `>= 44px` interactive hit targets (`PRODUCT.md`).

#### Scenario: Reconciliation modal renders key-value metadata
- **WHEN** `ReconciliationSections` renders `<dt>` and `<dd>` elements
- **THEN** every `<dt>`/`<dd>` pair MUST be wrapped inside a semantic `<dl>` container rather than a bare `<div>`

#### Scenario: Plan setup form renders inputs and labels
- **WHEN** `PlanSetupCard` renders start month and declared income controls
- **THEN** every `<label>` MUST have an `htmlFor` matching its corresponding input `id`

#### Scenario: Interactive buttons communicate type and toggle/expanded state
- **WHEN** `TransactionTypeAndTargetFields` renders transaction type selectors, `ChatMarkdown` renders `TokenBadge`, or `TransactionForm` renders `DuplicateWarningBanner`
- **THEN** transaction type selectors MUST expose `aria-pressed`
- **THEN** `TokenBadge` MUST set `type="button"` and `aria-expanded`
- **THEN** `DuplicateWarningBanner` MUST set `type="button"`

#### Scenario: User taps compact controls on mobile or touch devices
- **WHEN** header actions in `AIChatBot`, send button in `ChatComposer`, confirm/cancel buttons in `ChatActionCard`, `SwitchInput` in `PreferenceControls`, `DuplicateWarningBanner` in `TransactionForm`, or "Ver plan del restante" in `SalaryPlanSections` render
- **THEN** each interactive element MUST have a minimum touch target of `44px × 44px` (or `min-h-[44px]` for full-width/inline pill buttons) without breaking visual alignment

### Requirement: UI tokens, module exports, lint ignores, and CI rules verification stay hygienic (B3, S3)
Production UI MUST source colors from `app/styles/theme.css` semantic tokens, modules MUST avoid leaking unused internal helpers, ESLint MUST ignore `.tmp/**`, and automated verification MUST cover Firestore rules without leaving dirty build artifacts.

#### Scenario: Status and chart surfaces render across themes
- **WHEN** `TransactionForm`, `TransactionOptionalSections`, `PlanProjectionAndHistory`, and `notificationDeliveryHelpers` style status or warning UI
- **THEN** they MUST use semantic tokens from `app/styles/theme.css` instead of raw Tailwind palette utilities or hardcoded hex strings

#### Scenario: Internal helpers and temporary scratch directories are linted
- **WHEN** `npx eslint .` runs on the repository
- **THEN** `.tmp/**` MUST be listed in `globalIgnores` in `eslint.config.mjs` so temporary reconciliation dumps do not emit false warnings
- **THEN** internal-only helpers and prop types not imported outside their module (such as internal functions in `deviceActions.ts`) MUST NOT be exported unnecessarily

#### Scenario: CI and local verification execute full test and build gates
- **WHEN** pull requests or merges run automated verification
- **THEN** CI MUST run `npm run test:rules` against the Firestore Emulator so all rules tests (including `planConfig.rules.test.ts` and `budgets.update` tests) execute and gate merges
- **THEN** running verification builds MUST have a documented non-mutating path (or clean restore) so `public/sw.js` does not remain dirty in local checkouts
