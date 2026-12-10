## ADDED Requirements

### Requirement: AI chat financial history is isolated per user and cleared on logout (H4)
MoneyTrack MUST NOT leak persisted AI conversation history across authenticated users or guest sessions on a shared browser, and MUST clear persisted chat history as part of local session cleanup (S2).

#### Scenario: Authenticated user logs out on a shared device
- **WHEN** User A has persisted AI chat messages containing balances, debts, or actions in `localStorage` and signs out
- **THEN** `AI_CHAT_STORAGE_KEY` (both legacy global and user-scoped keys) MUST be removed during logout/local cleanup
- **THEN** User B signing in on the same browser MUST see a fresh chat session with zero messages from User A

#### Scenario: User switches between guest mode and authenticated account
- **WHEN** the active `userId` changes in `useAIChatSession`
- **THEN** chat history MUST be loaded exclusively from the key scoped to the active `userId` (or guest scope) and in-memory messages from the prior session MUST be cleared immediately

### Requirement: Notification error logging preserves S7 sensitive-field redaction (H4)
`NotificationManager` MUST pass contextual objects as the third (`context`) argument to `logger.error(message, error, context)` so `logger.ts` and `errorReporter.ts` execute `sanitizeContext()` on sensitive fields before emitting to `console.error` or external telemetry.

#### Scenario: Creating, marking read, or deleting a notification throws an error
- **WHEN** `NotificationManager.createNotification`, `markAsRead`, or `deleteNotification` catches an error
- **THEN** `logger.error` MUST be called with `(message, error, context)` where `context` is the third argument
- **THEN** sensitive notification fields (`title`, `message`) inside `context` MUST be redacted to `[REDACTED]` before reaching production logs or error reporters

### Requirement: Firestore rules validate planConfig calendar months and budget updates strictly (M4)
`firestore.rules` MUST reject out-of-range calendar months in `users/{uid}/settings/planConfig` and enforce full create-parity field validation on `users/{uid}/budgets/{budgetId}` updates.

#### Scenario: Client attempts to write an invalid month to settings/planConfig
- **WHEN** an authenticated owner writes `startMonth: "2026-00"` or `startMonth: "2026-13"` or `startMonth: "2026-99"` to `users/{uid}/settings/planConfig`
- **THEN** Firestore rules MUST deny the write
- **THEN** valid months matching `[0-9]{4}-(0[1-9]|1[0-2])` MUST continue to be allowed

#### Scenario: Client attempts to update a budget with invalid amount, oversized category, or non-boolean isActive
- **WHEN** an authenticated owner updates `users/{uid}/budgets/{budgetId}` with `monthlyLimit <= 0`, `monthlyLimit > 1_000_000_000`, `category.size() > 100`, or non-boolean `isActive`
- **THEN** Firestore rules MUST deny the update
- **THEN** valid budget updates (including `useAutoBudgetSync` updates) MUST be allowed

### Requirement: AI chat action parsing and execution validate schemas and monetary limits strictly (M4)
Both structured tool calls and text fallback markers (`<<<ACTION>>>...<<<END_ACTION>>>`) MUST pass through strict schema validation, and action handlers MUST enforce bounded collections and the same monetary cap as `firestore.rules`.

#### Scenario: Gemini returns a malformed or unallowed action inside text markers
- **WHEN** `parseActionFromResponse` parses a `<<<ACTION>>>...<<<END_ACTION>>>` block containing an unknown action type, missing required fields, or wrong field types
- **THEN** `parseActionFromResponse` MUST validate the parsed payload through `ACTION_CALL_PARSERS` and discard invalid actions instead of casting `as ChatAction`
- **THEN** any warning logged MUST NOT expose raw financial text in production logs

#### Scenario: AI proposes bulk category update, category creation, or excessive monetary amount
- **WHEN** `chatActionHandlers` evaluates `bulk_update_category`, `add_category`, or a monetary transaction action
- **THEN** `bulk_update_category` MUST reject empty, non-array, oversized (`> 100` IDs), or non-string `transactionIds` and invalid `category` names
- **THEN** `add_category` MUST reject blank/oversized `name` (`> 100` chars) or `categoryType` outside `['income', 'expense']`
- **THEN** `MAX_AI_AMOUNT` MUST equal `1_000_000_000`, matching `isValidAmount` in `firestore.rules`
