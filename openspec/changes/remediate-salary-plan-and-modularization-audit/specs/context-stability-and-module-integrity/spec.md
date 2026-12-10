## ADDED Requirements

### Requirement: Finance context and core domain hooks preserve referential stability without stale closures (H2, B1)
`useSubscriptionState`, `useFinanceValue`, `useAccounts`, `useAppShellController`, and `AIChatBot` MUST preserve stable function identities across unrelated state updates and MUST declare complete hook dependency arrays without `eslint-disable-next-line react-hooks/exhaustive-deps`.

#### Scenario: Unrelated domain updates while a consumer subscribes to status or transactions
- **WHEN** `budgets` or `savingsGoals` updates in `FinanceContext`
- **THEN** `retryLoad` and `resetLifecycleFlags` from `useSubscriptionState` MUST retain identical function references
- **THEN** `restoreTransactionWithDebtSync` in `useFinanceValue` MUST retain an identical function reference when `restoreDebtPayment` and `restoreTransaction` have not changed
- **THEN** `useTransactionDomain()`, `useFinanceStatus()`, and `useAccountDomain()` consumers MUST NOT experience unnecessary re-renders due to fresh inline wrapper identities

#### Scenario: Domain handlers update after their dependencies change
- **WHEN** `useFinanceValue` removes `eslint-disable-next-line react-hooks/exhaustive-deps` and tracks every domain callback or memoized sub-domain
- **THEN** invoking any context CRUD callback (`addAccount`, `updateAccount`, `deleteAccount`, `addBudget`, `registerDebtPayment`, `getAccountBalance`, etc.) after a state or user transition MUST execute with current closures and MUST NOT read stale state

#### Scenario: Account CRUD callbacks are memoized
- **WHEN** `useAccounts` re-renders without changes to its callback dependencies
- **THEN** `addAccount`, `updateAccount`, `archiveAccount`, `unarchiveAccount`, `deleteAccount`, `mergeCreditCards`, and `setDefaultAccount` MUST preserve stable identities via `useCallback`

#### Scenario: Shell and chat callbacks depend on stable destructured methods
- **WHEN** `useAppShellController` or `AIChatBot` re-renders
- **THEN** their `useCallback` hooks MUST depend on destructured stable methods rather than fresh container objects (`modals`, `txDomain`, `session`)

### Requirement: Extracted modules preserve accurate behavior, filtering, lock cleanup, and error fidelity (M5)
Extracted components, hooks, and utilities MUST preserve truthful user messages, exclude archived cards from active card flows, never leave orphaned cross-tab locks, and never mask original commit failures during recovery reads.

#### Scenario: Device notification action succeeds for disable or timezone update
- **WHEN** `DeviceResultMessage` renders a `DeviceActionResult` with `kind === 'success'` and a specific `result.message` (e.g. notifications disabled or timezone saved)
- **THEN** `DeviceStatusCard` MUST display `result.message` instead of hardcoding `"Aceptada por el servicio push..."`

#### Scenario: User has archived credit cards in AccountsView
- **WHEN** `useAccountsViewState` computes `creditCards` and `cardsNeedingStatementConfig`
- **THEN** archived credit cards (`acc.archived === true`) MUST be excluded so header actions ("Próxima compra"/"Extractos"), statement configuration prompts, and merge candidate lists consider only active credit cards

#### Scenario: Storage throws while writing initial cross-tab guest lock request
- **WHEN** `guestLedgerLock` encounters an exception (such as `QuotaExceededError`) during or right after writing `{ choosing: true }`
- **THEN** the `finally` block MUST already be active around the initial write and MUST invoke `releaseLockKey` so no orphaned `{ choosing: true }` record blocks other tabs for 30 seconds

#### Scenario: Recovery read fails after an errored recurring post write
- **WHEN** `recurringPostWrite` catches an error from committing a recurring transaction and the subsequent `loadCommittedRecurringPost(lookup)` recovery query also throws
- **THEN** the recovery read error MUST be caught internally and the original commit error MUST be rethrown without masking it

### Requirement: Async side effects, polling, and Gemini streaming cancel cleanly without corrupting state (B2)
Timers, network requests, AI streaming responses, and toast queue polling MUST clean up on unmount or user reset, and Gemini streaming fallback MUST only run on recoverable transport/stream failures before partial output is emitted.

#### Scenario: Notification preferences form unmounts before debounce fires
- **WHEN** a user triggers the 500 ms delayed save in `useNotificationPreferencesForm` and navigates away before 500 ms elapse
- **THEN** the pending `setTimeout` MUST be cancelled via `clearTimeout` and `onSave` MUST NOT execute after unmount

#### Scenario: Transaction form unmounts during TRM fetch
- **WHEN** `useTransactionFormState` initiates `fetch(officialTrmUrl)` and unmounts or changes currency before the response resolves
- **THEN** an `AbortController` MUST abort the in-flight request and ignore `AbortError` without updating unmounted state

#### Scenario: User clears chat while a Gemini stream is in flight
- **WHEN** the user activates `handleClearChat` in `useAIChatSession` while streaming tokens are still arriving
- **THEN** the active stream MUST be invalidated/aborted and subsequent deltas or completion events from the superseded request MUST NOT repopulate the cleared chat

#### Scenario: ToastQueueController waits for active toast dismissal
- **WHEN** an unrelated accessibility status banner (such as `DeviceStatusCard` with `role="status"`) is mounted on the page
- **THEN** `ToastQueueController` MUST NOT stall waiting on generic `[role="status"]` elements and MUST support explicit cancellation/cleanup

#### Scenario: Gemini streaming fails with authentication error or after partial output
- **WHEN** `sendChatMessageStream` fails with `401`/`403`, missing API key, `429`, abort, or after emitting at least one partial text delta
- **THEN** `sendChatMessageStream` MUST propagate the error directly and MUST NOT silently call `sendChatMessage` to duplicate requests or overwrite partial output

### Requirement: Debt maintenance reuses shared ledger primitives and AI context excludes archived accounts (S1, S2)
Shared lock/decoding helpers MUST be reused across debt maintenance operations, and AI financial summaries MUST omit archived accounts.

#### Scenario: Debt maintenance executes under account operation lock
- **WHEN** `debtMaintenanceOps.ts` runs maintenance mutations over transactions and debts
- **THEN** it MUST delegate lock acquisition/release to `runWithAccountOperationLock` and transaction decoding to `requireDecodedTransaction` without duplicating lease management

#### Scenario: AI chat builds accounts overview with archived accounts present
- **WHEN** `buildAccountsOverview` in `src/lib/geminiChat/financialContext.ts` constructs context for the model and one or more accounts have `archived === true`
- **THEN** archived accounts MUST be excluded from the active accounts summary sent to the model
