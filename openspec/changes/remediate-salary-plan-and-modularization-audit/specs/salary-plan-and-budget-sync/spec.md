## ADDED Requirements

### Requirement: Monthly fixed commitments evaluate paid status against the current calendar month (H1)
The salary spending plan (`summarizeFixedCommitments`) and recurring forecast (`buildPendingRecurringItems`) MUST evaluate whether a recurring payment due in calendar month `M` has been paid for month `M` itself, and MUST NOT treat a prior-month cycle payment as satisfying the upcoming obligation of month `M`.

#### Scenario: Day 1 of a new month with last month's recurring payment paid
- **WHEN** `referenceDate` is `2026-06-01`, an active monthly recurring payment has `dueDay: 15` and amount `500.000 COP`, and the only paid linked transaction occurred on `2026-05-15`
- **THEN** `summarizeFixedCommitments` MUST count `fixedPaidThisMonth` as `0` and `fixedPendingThisMonth` as `500.000 COP`
- **THEN** `remainingSalaryBreakdown.forPendingFixed` MUST reserve those `500.000 COP`
- **THEN** `buildPendingRecurringItems` MUST include the payment in the pending forecast for June 2026

#### Scenario: Early payment made inside the current calendar month before due day
- **WHEN** `referenceDate` is `2026-06-05`, a monthly recurring payment has `dueDay: 15`, and a paid transaction linked to that payment was recorded on `2026-06-03` (or with `recurringCycle: "2026-06"`)
- **THEN** both `summarizeFixedCommitments` and `buildPendingRecurringItems` MUST classify the June commitment as paid (`fixedPendingThisMonth = 0` for that item and excluded from pending forecast)

#### Scenario: Yearly recurring payment due in the current month
- **WHEN** an active yearly recurring payment falls due in the current calendar month `M` and was last paid in year `Y - 1`
- **THEN** it MUST be treated as pending for month `M` until a paid transaction satisfies the current year/month cycle

### Requirement: Auto-budget synchronization converges without dropping changes or duplicating budgets (H3)
`useAutoBudgetSync` and `useBudgets` MUST guarantee that changes arriving while a sync batch is in flight eventually synchronize, and that asynchronous Firestore `onSnapshot` delivery lag MUST NOT create duplicate budget documents for the same normalized category.

#### Scenario: Salary or transaction changes while a sync batch is in flight
- **WHEN** `useAutoBudgetSync` has `inFlightRef.current === true` for fingerprint `FP_1` and a state update produces a new `diff.fingerprint === FP_2` before `executeSync` resolves
- **THEN** once `executeSync` exits its `finally` block for the active session, the hook MUST detect `FP_2 !== FP_1` and trigger a follow-up synchronization automatically without requiring manual intervention

#### Scenario: Firestore snapshot lags behind newly created budgets
- **WHEN** `executeSync` creates budgets `[A, B, C, D]` and `inFlightRef` releases before `onSnapshot` reflects budget `D` in the local `budgets` array
- **THEN** `useAutoBudgetSync` and/or `useBudgets` MUST NOT invoke a second `addDoc` that creates a duplicate Firestore document for normalized category `D`
- **THEN** both authenticated and guest modes MUST converge to exactly one budget document per normalized category

#### Scenario: Session changes mid-flight
- **WHEN** `sessionKey` changes (e.g. user logout/switch) while a sync batch is executing
- **THEN** stale callbacks MUST NOT re-trigger synchronization or mutate budgets for the new session

### Requirement: Financial plan setup defaults to the local calendar month (M1)
`useFinancialPlanViewState` MUST compute the default `setupForm.startMonth` using the user's local timezone via `monthKeyOf(new Date())`, matching `useFinancialPlan`.

#### Scenario: User opens plan setup late at night on the last day of a month in a negative UTC offset
- **WHEN** local time is `2026-05-31 20:30` in `UTC-5` (which is `2026-06-01 01:30Z` in UTC)
- **THEN** `setupForm.startMonth` MUST default to `"2026-05"` rather than `"2026-06"`
- **THEN** saving the plan MUST include transactions from May 2026 instead of routing to `PlanInsufficientDataCard`

### Requirement: Payroll inference and cycle status handle biweekly overrides, overdue paydays, and zero salary truthfully (M2)
The payroll engine (`payrollInference`, `payrollCycle`) and its UI (`SalaryPlanSections`) MUST honor explicit `paydayOverride` for biweekly payrolls, distinguish an overdue expected payday from an upcoming one, and never mark a zero-income cycle as completed.

#### Scenario: User sets an explicit payday override on a biweekly payroll history
- **WHEN** historical income is inferred as biweekly and `planConfig.payday` is explicitly configured (e.g., `payday = 30` or `payday = 10`)
- **THEN** `inferCadence` MUST incorporate `paydayOverride` into the biweekly `paydays` pair and `typicalPayday` instead of discarding the user's override

#### Scenario: Expected payday in the current month has already passed while salary remains pending
- **WHEN** `remainingSalaryThisMonth > 0` and `referenceDate` is strictly after the expected payday in the current month
- **THEN** the cycle result MUST expose that the expected payday has passed and `SalaryPlanSections` MUST render honest pending/overdue copy instead of `"(muy pronto)"`

#### Scenario: Monthly salary base is zero or negative
- **WHEN** `monthlySalaryBase <= 0`
- **THEN** `resolveCycleStatus` MUST return `'pending'` and MUST NOT return `'completed'`

### Requirement: Category allocation handles yearly recurring expenses, tight months, and small caps consistently (M3)
`buildCategoryAllocations` and `SalarySpendingPlanCard` MUST stay mathematically consistent with `summarizeFixedCommitments`, expose tight-month states explicitly, and never emit allocations whose sum exceeds `variableSpendingCap`.

#### Scenario: Yearly recurring payment shares a variable category in its due month
- **WHEN** an active yearly recurring payment (e.g., vehicle insurance under `"Transporte"`) is due in the current calendar month and has been paid
- **THEN** `buildCategoryAllocations` MUST include that due yearly recurring amount in `recurringByNormCat` via `recurringDueDateForMonth(rp, year, month)` so the category limit accounts for the due expense and does not falsely flag `'exceeded'`

#### Scenario: Fixed commitments equal or exceed the monthly salary base
- **WHEN** `salaryPlan.isTightMonth === true` and `variableSpendingCap === 0`
- **THEN** `SalarySpendingPlanCard` MUST render a clear semantic warning banner explaining why there is no variable spending margin this month rather than showing silent `0 COP` limits

#### Scenario: Positive variable cap is smaller than candidate count times minimum category cap
- **WHEN** `0 < variableSpendingCap < ranked.length * minCap` (for example, `20.000 COP` across 5 candidate categories with `minCap = 5.000 COP`)
- **THEN** the sum of `variablePortion` across returned `categoryAllocations` MUST NOT exceed `variableSpendingCap`
