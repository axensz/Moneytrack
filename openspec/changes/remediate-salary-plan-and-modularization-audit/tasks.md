## Task 1: Cerrar bloqueantes del plan de salario mensual y auto-sync [H1, H3]

- [x] 1.1 `[H1]` Agregar pruebas de regresión que fallen antes del fix en `src/__tests__/utils/salarySpendingPlan.test.ts` y pruebas de `recurringForecastBuilder`: día 1 y día 9 del mes con pago periódico mensual (`dueDay: 15`) pagado el mes anterior → debe seguir pendiente (`fixedPaidThisMonth = 0`, presente en pronóstico); pago anticipado dentro del mismo mes calendario o con `recurringCycle` del mes actual → debe contar como pagado; recurrente anual pagado el año anterior y vencido este mes → debe contar como pendiente.
- [x] 1.2 `[H1]` Implementar helper compartido de evaluación mensual (p. ej. `isRecurringPaidForMonth` en `src/utils/recurringDates.ts`) sin romper la semántica de ciclo rodante de `isRecurringPaidForCycle`.
- [x] 1.3 `[H1]` Actualizar `summarizeFixedCommitments` (`src/utils/salarySpendingPlan.ts`) y `buildPendingRecurringItems` (`src/hooks/financialPlan/recurringForecastBuilder.ts`) para usar el helper mensual compartido y verificar pruebas en verde.
- [x] 1.4 `[H3]` Agregar pruebas de concurrencia que fallen antes del fix en `src/__tests__/hooks/useAutoBudgetSync.test.ts` (y `useBudgets`): (a) mutación de `diff.fingerprint` mientras `inFlightRef` está activo debe converger automáticamente al terminar el lote en vuelo; (b) snapshot retrasado tras crear `[A, B, C, D]` nunca debe invocar `addBudget(D)` una segunda vez ni crear documentos duplicados en Firestore; (c) cambio de `sessionKey` mid-flight no debe disparar escrituras huérfanas.
- [x] 1.5 `[H3]` Refactorizar `src/hooks/useAutoBudgetSync.ts` y `src/hooks/useBudgets.ts` para re-evaluar `diffRef.current` al liberar `inFlightRef` y hacer idempotente la creación de presupuestos por categoría normalizada (ID determinista y/o registro de creaciones pendientes de reflejo en snapshot).
- [x] 1.6 `[H1, H3]` Ejecutar suite focalizada de plan salarial, pronóstico y presupuestos; confirmar cumplimiento ESLint Nivel 2 (`<= 350` SLOC).

## Task 2: Restaurar estabilidad referencial de contextos y hooks [H2]

- [x] 2.1 `[H2]` Agregar pruebas de estabilidad referencial que fallen antes del fix para `useSubscriptionState`, `useFinanceValue` y `useAccounts`: demostrar que cambios en un dominio no relacionado (p. ej. `budgets`) mantienen idénticas las referencias de `retryLoad`, `resetLifecycleFlags`, `restoreTransaction` y los 7 handlers de `useAccounts`, y que cambios reales de estado actualizan los closures sin valores obsoletos.
- [x] 2.2 `[H2]` En `src/hooks/firestore/subscriptions/useSubscriptionState.ts`, desestructurar los setters estables de `useNotificationHydrationState()` y eliminar `notificationState` de las dependencias de `retryLoad` y `resetLifecycleFlags`.
- [x] 2.3 `[H2]` En `src/hooks/useAccounts.ts`, envolver los 7 handlers CRUD (`addAccount`, `updateAccount`, `archiveAccount`, `unarchiveAccount`, `deleteAccount`, `mergeCreditCards`, `setDefaultAccount`) en `useCallback` manteniendo lecturas frescas seguras.
- [x] 2.4 `[H2]` En `src/contexts/finance/useFinanceValue.ts`, corregir dependencias de `restoreTransactionWithDebtSync` a `[debtDomain.restoreDebtPayment, txDomain.restoreTransaction]`, eliminar `eslint-disable-next-line react-hooks/exhaustive-deps` y restaurar dependencias completas en el `useMemo` (o memoizar los objetos de retorno de los sub-dominios).
- [x] 2.5 `[H2]` Ejecutar pruebas de `FinanceContext`, suscripciones Firestore y cuentas verificando 0 warnings de `react-hooks/exhaustive-deps`.

## Task 3: Endurecer privacidad, redacción S7, reglas Firestore y validación IA [H4, M4]

- [x] 3.1 `[H4]` Agregar pruebas que fallen antes del fix verificando: (a) logout/cambio de `userId` limpia `AI_CHAT_STORAGE_KEY` y no expone historial del usuario anterior; (b) `NotificationManager` redacta `candidate.title` y `candidate.message` (`[REDACTED]`) cuando `createNotification`, `markAsRead` o `deleteNotification` fallan.
- [x] 3.2 `[H4]` Incluir `AI_CHAT_STORAGE_KEY` en `GUEST_DATA_KEYS` (`src/utils/localData.ts`), aislar las claves de historial de chat por `userId` en `src/components/chat/chatTypes.ts` / `useAIChatSession.ts` (limpiando la clave legada al migrar/cerrar sesión) y reiniciar mensajes en memoria al cambiar de usuario.
- [x] 3.3 `[H4]` Corregir `src/services/NotificationManager.ts` (líneas 100, 115, 139) para invocar `logger.error(message, error, context)` con el contexto en el 3.er parámetro.
- [x] 3.4 `[H4]` Verificar pruebas de `localData`, `useAIChatSession`, `NotificationManager` y `sanitize`.
- [x] 3.5 `[M4]` Ampliar `src/__tests__/firestore/planConfig.rules.test.ts` (meses inválidos `2026-00`, `2026-13`, `2026-99` rechazados) y agregar suite de reglas para `budgets` `allow update` (monto `<= 0`, `> 1_000_000_000`, categoría `> 100` chars, `isActive` no booleano rechazados; actualizaciones válidas aprobadas).
- [x] 3.6 `[M4]` Endurecer `firestore.rules`: regex `[0-9]{4}-(0[1-9]|1[0-2])` en `settings/planConfig` y validación completa (`category`, `isValidAmount(monthlyLimit)`, `isActive is bool`) en `budgets` `allow update`.
- [x] 3.7 `[M4]` Agregar pruebas unitarias para `parseActionFromResponse` (rechazo de JSON malformado/tipos no permitidos en `<<<ACTION>>>`) y `chatActionHandlers` (`bulk_update_category` acotado y tipado, `add_category` validado, rechazo de montos `> 1_000_000_000`).
- [x] 3.8 `[M4]` Enrutar `parseActionFromResponse` (`src/lib/geminiChat/chatActions.ts`) a través de `ACTION_CALL_PARSERS`, endurecer `bulk_update_category` y `add_category` en `src/components/chat/hooks/chatActionHandlers.ts`, y alinear `MAX_AI_AMOUNT = 1_000_000_000`.
- [x] 3.9 `[M4]` Ejecutar `npm run test:rules` con el emulador de Firestore y confirmar 100% de pruebas de reglas en verde.

## Task 4: Corregir casos borde del plan financiero y motor salarial [M1, M2, M3]

- [x] 4.1 `[M1]` Agregar prueba de zona horaria negativa (`2026-05-31 20:30` en `UTC-5`) para `useFinancialPlanViewState` y reemplazar `new Date().toISOString().slice(0, 7)` por `monthKeyOf(new Date())`.
- [x] 4.2 `[M2]` Agregar pruebas en `salarySpendingPlan.test.ts` y `payrollInference`/`payrollCycle` para: (a) `paydayOverride` explícito con historial quincenal; (b) día de pago pasado con `remainingSalaryThisMonth > 0` (no debe mostrar `"muy pronto"`); (c) `monthlySalaryBase <= 0` debe devolver `'pending'`.
- [x] 4.3 `[M2]` Implementar el soporte de `paydayOverride` quincenal en `src/utils/salary/payrollInference.ts`, flag/diferencia de fecha vencida en `src/utils/salary/payrollCycle.ts` (`resolveNextPayday`, `resolveCycleStatus`) y copia honesta en `src/components/views/financial-plan/components/SalaryPlanSections.tsx`.
- [x] 4.4 `[M2]` Ejecutar pruebas focalizadas de nómina y UI del plan salarial.
- [x] 4.5 `[M3]` Agregar pruebas en `salarySpendingPlan.test.ts` y `SalarySpendingPlanCard` para: (a) pago periódico anual en categoría variable durante su mes de vencimiento sin falso `'exceeded'`; (b) renderizado de banner de aviso cuando `isTightMonth === true`; (c) `0 < variableSpendingCap < ranked.length * minCap` cumpliendo `sum(variablePortion) <= variableSpendingCap`.
- [x] 4.6 `[M3]` Actualizar `buildCategoryAllocations` (`src/utils/salary/categoryAllocator.ts`) usando `recurringDueDateForMonth(rp, year, month)` y acotando asignaciones al tope `variableSpendingCap`; agregar banner `isTightMonth` con tokens semánticos en `src/components/views/financial-plan/components/SalarySpendingPlanCard.tsx`.
- [x] 4.7 `[M3]` Verificar pruebas del asignador de categorías y tarjeta salarial.

## Task 5: Corregir módulos extraídos y conformidad WCAG 2.1 AA [M5, M6]

- [x] 5.1 `[M5]` En `DeviceStatusCard.tsx`, renderizar `result.message` para `kind === 'success'` y cubrir con prueba RTL para desactivación y cambio de zona horaria.
- [x] 5.2 `[M5]` En `useAccountsViewState.ts`, filtrar `!acc.archived` al derivar `creditCards` y añadir prueba verificando que tarjetas archivadas no muestran acciones de cabecera, avisos de extracto ni opciones de unificación.
- [x] 5.3 `[M5]` En `guestLedgerLock.ts`, mover `try { ... } finally { releaseLockKey(...) }` antes del primer `writeRequest` y probar fallo `QuotaExceededError` sin bloqueo huérfano de 30 s.
- [x] 5.4 `[M5]` En `recurringPostWrite.ts`, envolver `loadCommittedRecurringPost(lookup)` en `try/catch` para preservar el error original del commit y agregar prueba de fallo doble (commit + recovery read).
- [x] 5.5 `[M6]` Corregir contraste dark mode en `RepairPlanPreviewSection.tsx` (`bg-primary-solid`) y en `ReconciliationSections.tsx`, `ChatActionCard.tsx`, `ChatComposer.tsx`, `ChatMarkdown.tsx`, `PlanScoreCard.tsx` y `PlanDistributionCard.tsx` (`text-primary-on-surface`).
- [x] 5.6 `[M6]` Corregir semántica HTML/ARIA: envolver `<dt>`/`<dd>` en `<dl>` (`ReconciliationSections.tsx`), asociar `htmlFor`/`id` (`PlanSetupCard.tsx`), añadir `aria-pressed` (`TransactionTypeAndTargetFields.tsx`), `type="button"` + `aria-expanded` (`ChatMarkdown.tsx` `TokenBadge`) y `type="button"` (`TransactionForm.tsx` `DuplicateWarningBanner`).
- [x] 5.7 `[M6]` Elevar targets táctiles a `>= 44px` en `AIChatBot.tsx`, `ChatComposer.tsx`, `ChatActionCard.tsx`, `PreferenceControls.tsx` (`SwitchInput`), `TransactionForm.tsx` (`DuplicateWarningBanner`) y `SalaryPlanSections.tsx` ("Ver plan del restante").
- [x] 5.8 `[M6]` Añadir pruebas RTL/a11y verificando etiquetas asociadas, `<dl>`, `aria-pressed`, `aria-expanded`, `type="button"` y clases de contraste/tamaño.
- [x] 5.9 `[M5, M6]` Confirmar cumplimiento de ESLint Nivel 2 (`<= 350` SLOC) en todos los archivos editados.

## Task 6: Limpieza de rendimiento, ciclo de vida asíncrono, tokens y arquitectura [B1, B2, B3, S1, S2]

- [x] 6.1 `[B1]` Desestructurar métodos estables en `useAppShellController.ts` y `AIChatBot.tsx` en lugar de depender de objetos literales (`modals`, `txDomain`, `session`).
- [x] 6.2 `[B2]` Limpiar el `setTimeout` de guardado diferido en `useNotificationPreferencesForm.ts` al re-disparar o desmontar (con prueba de desmontaje temprano).
- [x] 6.3 `[B2]` Añadir `AbortController` al `fetch(officialTrmUrl)` en `useTransactionFormState.ts` (con prueba de aborto al desmontar).
- [x] 6.4 `[B2]` Invalidar/abortar streams en vuelo al ejecutar `handleClearChat` en `useAIChatSession.ts` (con prueba de deltas tardíos ignorados).
- [x] 6.5 `[B2]` Acotar el selector de `ToastQueueController.ts` a elementos de toast reales (sin capturar banners `[role="status"]`) y agregar cancelación limpia (con prueba unitaria).
- [x] 6.6 `[B2]` Restringir el fallback de `sendChatMessageStream` en `src/lib/gemini.ts` para no reintentar ante 401/403/429/abort/clave faltante ni tras emitir deltas parciales (con pruebas unitarias).
- [x] 6.7 `[B3]` Migrar colores crudos Tailwind/hex a tokens semánticos de `app/styles/theme.css` en `TransactionForm.tsx`, `TransactionOptionalSections.tsx`, `PlanProjectionAndHistory.tsx` y `notificationDeliveryHelpers.ts`.
- [x] 6.8 `[B3]` Retirar `export` de helpers y tipos internos no consumidos fuera de su archivo (empezando por `deviceActions.ts` y módulos extraídos en Olas 1–4).
- [x] 6.9 `[B3]` Agregar `".tmp/**"` a `globalIgnores` en `eslint.config.mjs`.
- [x] 6.10 `[S1]` Refactorizar `src/hooks/debts/debtMaintenanceOps.ts` para reutilizar `runWithAccountOperationLock` y `requireDecodedTransaction` sin alterar el comportamiento atómico.
- [x] 6.11 `[S2]` Filtrar cuentas con `archived === true` en `buildAccountsOverview` (`src/lib/geminiChat/financialContext.ts`) y añadir prueba unitaria.

## Task 7: Verificación integral, CI de reglas y validación visual [S3]

- [x] 7.1 `[S3]` Verificar/actualizar el workflow de CI (`.github/workflows/*`) para asegurar que `npm run test:rules` corre con el emulador de Firestore en cada PR.
- [x] 7.2 `[S3]` Verificar higiene de `scripts/inject-sw-version.mjs` / `public/sw.js` en builds de verificación locales para no dejar cambios sucios involuntarios.
- [x] 7.3 Ejecutar puertas completas: `npm run typecheck`, `npx eslint .` (0 errores y 0 warnings en archivos tocados), `npm run test:run`, `npm run test:rules`, `npm run build` y `npm audit --audit-level=low` + `npm --prefix functions audit --audit-level=low`.
- [x] 7.4 Verificar 0 ciclos de importación en `src/` + `app/` y reconstruir el grafo `code-review-graph` si aplica.
- [x] 7.5 Realizar verificación proporcional en Chrome (modo claro y oscuro, móvil `375px` y escritorio `1440px`) sobre `FinancialPlanView` (`SalarySpendingPlanCard`, `PlanSetupCard`, `isTightMonth`), `AIChatBot`, `AccountsView`, `LedgerReconciliationModal`, `NotificationPreferences` y `TransactionForm`, comprobando contraste WCAG AA, targets `>= 44px`, foco por teclado y 0 errores de consola.

  Evidencia 2026-12-09:
  - `.github/workflows/nextjs.yml` ya ejecuta `npm run test:notifications:emulator` (que corre `npm run test:rules:run` en el emulador Firestore) y `npx --no-install next build` en cada PR. Se añadió `npm run build:verify` (`next build`) en `package.json` para builds locales sin mutar `public/sw.js`.
  - `npm run typecheck`: PASS (0 errores).
  - `npx eslint .`: PASS (0 errores; warnings globales reducidos de 202 a 198, 0 warnings en todos los archivos modificados).
  - `npm run test:run`: PASS (212 archivos aprobados / 6 omitidos de emulador; **2.180 tests aprobados**, 0 fallos, incluyendo nueva regresión de foco en `BaseModal`).
  - Emulador Firestore (`firebase emulators:exec --only firestore --project demo-moneytrack "npm run test:rules:run"` con JBR 21): PASS (**6/6 archivos, 134/134 tests de reglas aprobados**).
  - `npm run build:verify`: PASS (Next.js 16.4.5 Turbopack, `public/sw.js` limpio).
  - `npm audit --audit-level=low` (root y `functions/`): 0 vulnerabilidades.
  - Grafo AST de importaciones (368 archivos de producción): 0 ciclos de valores y 0 ciclos de tipos.
  - `git diff --check`: PASS (exit 0).
  - Verificación en Chrome (Task 7.5, modo invitado descartable, `1440×900` y `375×812`, claro y oscuro): PASS. Se detectaron y remediaron 5 hallazgos en vivo antes de cerrar:
    1. `app/styles/utilities.css`: regla desktop `:where(button...) { min-height: 24px }` envuelta en `@layer base` para no pisar `min-h-11` (`44px`) de Tailwind v4 (`Ver plan del restante` `150.3×44px`, switch auto-sync `44×44px`).
    2. `src/components/modals/BaseModal.tsx`: `useModalA11y` activado con `isOpen && rendered`, corrigiendo foco inicial y *focus trap* (`Tab`/`Shift+Tab`/`Escape`) en modales montados de forma persistente (`TransactionForm`).
    3. `SalaryPlanSections.tsx` y `SalarySpendingPlanCard.tsx`: pistas neutras `bg-foreground/15` (barra `0%`) y `bg-foreground/20` (switch OFF) en modo oscuro.
    4. Sustitución de clases inexistentes `bg-warning-soft`/`bg-info-soft` por `bg-warning-muted`/`bg-info-muted` (banner `"Mes ajustado"`: `6.37:1` en oscuro y `4.84:1` en claro).
    5. `TransactionsFilters.tsx`: añadidos `id`/`name` (`transactions-search`) al buscador (0 errores de consola, 0 warnings, 0 issues DevTools, 0px overflow horizontal). Nota de alcance: `NotificationPreferences` y `AIChatBot` requieren sesión autenticada y `LedgerReconciliationModal` está oculto del menú, por lo que su verificación combinó inspección de cascada CSS en vivo + pruebas RTL/unitarias.
