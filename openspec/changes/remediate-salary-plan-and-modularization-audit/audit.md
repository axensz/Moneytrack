# Auditoría técnica integral — PR #96 (Plan de salario mensual y modularización Olas 0–4)

- Fecha de corte: 2026-12-09
- Rama auditada: `feat/salary-plan-and-sdd-modularization`
- Commits auditados: `91565cb` y `be4203a` (base `main` en `d637d87`, 148 archivos modificados)
- Veredicto de auditoría: **Requiere cambios** (4 bloqueantes de merge H1–H4 + 6 hallazgos medios M1–M6 + 3 bajos B1–B3 + 3 sugerencias S1–S3)

## 1. Línea base ejecutable verificada

| Verificación | Resultado | Detalle observado |
| --- | --- | --- |
| `npm run typecheck` | PASS (exit 0) | 0 errores de TypeScript |
| `npx eslint .` | PASS (exit 0) | 0 errores; 202 warnings en 120 archivos legados/tests/`.tmp/` (**0 warnings** en los 148 archivos modificados del PR) |
| `npm run test:run` | PASS (exit 0) | 206 archivos aprobados / 6 omitidos (212); 2.145 tests aprobados / 132 omitidos (2.277). Los 6 archivos omitidos (incluido `src/__tests__/firestore/planConfig.rules.test.ts`) requieren `FIRESTORE_EMULATOR_HOST` (`npm run test:rules`) |
| `npm run build` | PASS (exit 0) | Next.js 16.4.5 Turbopack; `scripts/inject-sw-version.mjs` muta `public/sw.js` con el SHA del commit |
| `npm audit --audit-level=low` | PASS (exit 0) | 0 vulnerabilidades en root |
| `npm --prefix functions audit --audit-level=low` | PASS (exit 0) | 0 vulnerabilidades en `functions/` |
| Grafo AST de importaciones (`src/` + `app/`, 368 archivos) | PASS | 0 ciclos de importación (ni de valores ni de tipos) |

---

## 2. Hallazgos de severidad Alta (Bloqueantes antes de merge a `main`)

### H1 `[Bug]` — Compromisos fijos mensuales marcados falsamente como pagados por el pago del mes anterior

- **Origen:** Introducido en PR #96 (Ola 0) y replicado/extraído en Ola 4.
- **Ubicación exacta:**
  - `src/utils/salarySpendingPlan.ts:183-209` (`summarizeFixedCommitments`, línea 197)
  - `src/hooks/financialPlan/recurringForecastBuilder.ts:17-26` (`buildPendingRecurringItems`, línea 24)
  - `src/utils/recurringDates.ts:261-285` (`getCycleWindow` / `isRecurringPaidForCycle`)
- **Diagnóstico (causa → efecto):**
  - Ambas funciones invocan `isRecurringPaidForCycle(payment, paidRecurringIndex, referenceDate)` pasando la fecha actual (`referenceDate` / `now`).
  - En `getCycleWindow`, cuando `referenceDate` es anterior al vencimiento del mes en curso (`referenceDate < dueThisMonth`), la ventana de ciclo retrocede al **ciclo del mes anterior** `[due_{M-1}, due_M)`.
  - En consecuencia, todo pago periódico mensual con `dueDay > referenceDate.getDate()` que se haya pagado puntualmente el mes anterior da `true` como "ya pagado".
  - **Efecto:** El día 1 de cualquier mes, prácticamente el 100% de los compromisos fijos del mes nuevo se suman a `fixedPaidThisMonth` en lugar de `fixedPendingThisMonth`, reduciendo falsamente la reserva `remainingSalaryBreakdown.forPendingFixed`, inflando el disponible para gasto variable y ocultando compromisos venideros en `PlanRecurringForecastCard`.
- **Reproducción mínima:** Mes `2026-06`, fecha de referencia `2026-06-01`, pago periódico mensual con `dueDay: 15` por `500.000 COP` con una única transacción pagada en `2026-05-15`. Resultado actual: `fixedPaidThisMonth = 500.000`, `fixedPendingThisMonth = 0`, ausente del pronóstico pendiente de junio. Resultado esperado: `fixedPaidThisMonth = 0`, `fixedPendingThisMonth = 500.000`, presente en el pronóstico pendiente de junio.

### H2 `[Regresión / Rendimiento]` — Ruptura de estabilidad referencial en `FinanceContext`, `useFirestoreSubscriptions` y `useAccounts`

- **Origen:** Regresión introducida en PR #96 (Olas 3 y 4) + defecto pre-existente en `useAccounts`.
- **Ubicación exacta:**
  - `src/contexts/finance/useFinanceValue.ts:99-108` (`restoreTransactionWithDebtSync`) y `:245-289` (`useMemo` con `eslint-disable-next-line react-hooks/exhaustive-deps`)
  - `src/hooks/firestore/subscriptions/useSubscriptionState.ts:189-211` (`retryLoad` y `resetLifecycleFlags`)
  - `src/hooks/useAccounts.ts:85-123` (`addAccount`, `updateAccount`, `archiveAccount`, `unarchiveAccount`, `deleteAccount`, `mergeCreditCards`, `setDefaultAccount`)
- **Diagnóstico (causa → efecto):**
  1. `useFinanceValue.ts:107`: las dependencias de `restoreTransactionWithDebtSync` cambiaron de `[restoreDebtPayment, restoreTransaction]` (en `d637d87`) a `[debtDomain, txDomain]`, dos objetos literales nuevos en cada render. La identidad del callback cambia en cada render, invalida el `useMemo` de la línea 245 (dependencia en línea 287), dispara `store.setSnapshot(value)` y rompe `shallowEqual` para todos los consumidores de `useTransactionDomain()`.
  2. `useSubscriptionState.ts:197,211`: `retryLoad` y `resetLifecycleFlags` cambiaron sus dependencias de `[userId]` a `[userId, notificationState]`, donde `notificationState` es un objeto literal recién creado en cada render de `useNotificationHydrationState()`. `retryLoad` cambia de referencia en cada snapshot, invalidando `useFinanceValue` (línea 264) y re-renderizando a todos los consumidores de `useFinanceStatus()`.
  3. `useFinanceValue.ts:247`: el comentario `eslint-disable-next-line react-hooks/exhaustive-deps` oculta la omisión de ~30 callbacks de dominio (`addAccount`, `updateAccount`, `deleteAccount`, `archiveAccount`, `unarchiveAccount`, `mergeCreditCards`, `setDefaultAccount`, `getAccountBalance`, `getCreditUsed`, `getTransactionCountForAccount`, `addBudget`, `updateBudget`, `deleteBudget`, `registerDebtPayment`, `addTransaction`, `updateTransaction`, etc.) del arreglo de dependencias del `useMemo`. Hoy el bug queda enmascarado porque los puntos 1 y 2 invalidan el `useMemo` en cada render; corregir 1 y 2 sin restaurar las dependencias completas introducirá **closures obsoletos** (stale closures) en las operaciones CRUD.
  4. `useAccounts.ts:85-123`: los 7 handlers CRUD son funciones flecha inline sin `useCallback`, por lo que `useAccountDomain()` falla `shallowEqual` en cada actualización del contexto.

### H3 `[Bug / Concurrencia]` — Condiciones de carrera en `useAutoBudgetSync`: pérdida silenciosa de cambios en vuelo y duplicación de presupuestos en Firestore

- **Origen:** Introducido en PR #96 (Ola 0).
- **Ubicación exacta:**
  - `src/hooks/useAutoBudgetSync.ts:112-156` (`executeSync` y `useEffect`)
  - `src/hooks/useBudgets.ts:74-94` (`addBudget` usa `addDoc` con ID aleatorio y dedupe basado solo en el snapshot local `budgets.some(...)`)
- **Diagnóstico (causa → efecto):**
  1. **Pérdida silenciosa de cambios en vuelo:** Si `diff.fingerprint` cambia mientras `inFlightRef.current === true` (p. ej., el usuario modifica el ingreso declarado o entra una transacción en mitad del lote de sincronización), el `useEffect` (línea 148) retorna temprano por `inFlightRef.current`. Al terminar `executeSync`, el bloque `finally` limpia `inFlightRef.current = false` y llama `setIsSyncing(false)`, pero ni `isSyncing` está en las dependencias del efecto ni `finally` re-evalúa `diffRef.current`. El nuevo `diff` queda sin sincronizar indefinidamente.
  2. **Duplicación de documentos de presupuesto en Firestore:** `executeSync` registra `lastAttemptedRef.current = FP_ABCD` y ejecuta `addBudget` secuencialmente para `A, B, C, D`. Como `onSnapshot` entrega cada creación de forma asíncrona, si `finally` libera `inFlightRef` antes de que el snapshot refleje el último presupuesto `D`, el nuevo `diff` solo contiene `D` con fingerprint `FP_D !== FP_ABCD`. El `useEffect` vuelve a disparar `executeSync('auto')` e invoca `addBudget(D)` una segunda vez mientras el estado local `budgets` aún no contiene `D`, creando un documento duplicado con ID aleatorio distinto en Firestore.

### H4 `[Seguridad / Privacidad]` — Fuga de historial financiero del chat IA entre sesiones en `localStorage` y bypass de redacción S7 en `NotificationManager`

- **Origen:** Pre-existente, arrastrado durante las extracciones de Olas 1 y 4.
- **Ubicación exacta:**
  - `src/components/chat/chatTypes.ts:3,86-113` (`AI_CHAT_STORAGE_KEY = 'moneytrack_ai_chat_history_v1'`)
  - `src/utils/localData.ts:13-26` (`GUEST_DATA_KEYS`) y `src/components/appShell/useAppShellController.ts:52`
  - `src/services/NotificationManager.ts:99-141` (líneas 100, 115, 139) frente a `src/utils/logger.ts:33-38,82-87`, `src/lib/errorReporter.ts:47-53` y `src/utils/sanitize.ts:15-20`
- **Diagnóstico (causa → efecto):**
  1. **Historial IA sin aislamiento ni borrado en logout (viola S2):** `AI_CHAT_STORAGE_KEY` persiste hasta 24 mensajes con saldos, deudas, transacciones y acciones confirmadas bajo una clave global sin namespace de usuario que **no está incluida** en `GUEST_DATA_KEYS` ni se limpia al cerrar sesión o cambiar de cuenta. En un dispositivo compartido, el usuario B lee la conversación financiera del usuario A al abrir el asistente.
  2. **Bypass de redacción S7 en `logger.error`:** `NotificationManager.ts:100` llama `logger.error('Failed to create notification', { notification: candidate, error })` (y líneas 115 y 139 hacen lo mismo con `{ notificationId, error }`). El segundo parámetro de `logger.error(message, error?, context?)` es el objeto `error`, **no** `context`. Tanto `logger.ts` como `errorReporter.ts` solo aplican `sanitizeContext()` al **tercer argumento (`context`)**. En consecuencia, `candidate.title` y `candidate.message` (ambas claves en `SENSITIVE_KEYS` con montos, nombres de deudas o pagos) llegan sin redactar a `console.error` en producción y a la telemetría externa de errores.

---

## 3. Hallazgos de severidad Media

### M1 `[Bug]` — Desfase UTC vs hora local en `setupForm.startMonth`

- **Origen:** PR #96 (Ola 2).
- **Ubicación exacta:** `src/components/views/financial-plan/hooks/useFinancialPlanViewState.ts:139-142` (contraste con `src/hooks/useFinancialPlan.ts:140`).
- **Diagnóstico:** `setupForm.startMonth` se inicializa con `new Date().toISOString().slice(0, 7)` (UTC), mientras `useFinancialPlan` utiliza `monthKeyOf(new Date())` (hora local). En zonas negativas como Colombia (`UTC-5`), el último día de cualquier mes a partir de las 19:00 hora local, `startMonth` propone por defecto el mes siguiente (futuro), filtrando todas las transacciones actuales y enviando el plan recién creado directamente a `PlanInsufficientDataCard`.

### M2 `[Bug]` — `paydayOverride` ignorado en nómina quincenal, fecha pasada rotulada como "muy pronto" y `monthlySalaryBase <= 0` marcado `'completed'`

- **Origen:** PR #96 (Ola 0).
- **Ubicación exacta:**
  - `src/utils/salary/payrollInference.ts:190-202` (`inferCadence`)
  - `src/utils/salary/payrollCycle.ts:131-178` (`resolveNextPayday`, `resolveCycleStatus`)
  - `src/components/views/financial-plan/components/SalaryPlanSections.tsx:19-32` (`getPaydayHint`)
- **Diagnóstico:**
  1. Cuando `isBiweekly === true`, `inferCadence` calcula `paydays` desde medianas históricas e ignora por completo el `paydayOverride` configurado explícitamente por el usuario.
  2. Cuando `remainingSalaryThisMonth > 0` y `referenceDate` ya superó el día de pago esperado en el mes actual, `resolveNextPayday` retorna una fecha pasada con `daysUntilPayday: 0`, y `SalaryPlanSections` muestra `"Esperado alrededor del X (muy pronto)"` para una fecha que ya pasó.
  3. `resolveCycleStatus` retorna `'completed'` cuando `monthlySalaryBase <= 0`, presentando un ciclo salarial vacío como si ya estuviera completado al 100%.

### M3 `[Bug]` — Pagos periódicos anuales en categorías variables producen falso "excedido", `isTightMonth` carece de UI y `variableSpendingCap` pequeño desborda el tope por `minCap`

- **Origen:** PR #96 (Ola 0).
- **Ubicación exacta:**
  - `src/utils/salary/categoryAllocator.ts:210-234` (piso `minCap` y ajuste residual) y `:292-297` (`recurringByNormCat`)
  - `src/components/views/financial-plan/components/SalarySpendingPlanCard.tsx:132-210` (ausencia de visualización de `salaryPlan.isTightMonth`)
  - `src/utils/salary/macroAllocation.ts:85-87` (cálculo de `isTightMonth`)
- **Diagnóstico:**
  1. `summarizeFixedCommitments` descuenta del `variableSpendingCap` los pagos periódicos **anuales** que vencen este mes, pero `buildCategoryAllocations` filtra `rp.frequency !== 'monthly'` al sumar recurrentes al `monthlyLimit` de cada categoría, mientras `spentThisMonth` usa `totalAmount` (que sí incluye la transacción anual). La categoría queda falsamente en estado `'exceeded'`.
  2. `salaryPlan.isTightMonth` se calcula cuando los compromisos fijos igualan o superan la base salarial, pero `SalarySpendingPlanCard` no lo renderiza (muestra límites en `0 COP` sin explicación).
  3. Cuando `0 < variableSpendingCap < ranked.length * minCap` (por ejemplo `< 25.000 COP` repartidos en 5 categorías), el piso `minCap` hace que la suma de asignaciones supere `variableSpendingCap` porque el ajuste residual se omite cuando `adjusted < minCap`.

### M4 `[Seguridad]` — Brechas de validación en `firestore.rules` (`startMonth`, `budgets.update`) y fallback de acciones IA sin validar

- **Origen:** PR #96 (Ola 0 en `planConfig`) + pre-existente en `budgets.update` y parser de acciones IA.
- **Ubicación exacta:**
  - `firestore.rules:815-819` (`budgets` `allow update`) y `:1024-1035` (`settings/planConfig`)
  - `src/lib/geminiChat/chatActions.ts:318-330` (`parseActionFromResponse`)
  - `src/components/chat/hooks/useAIChatSession.ts:130-131`
  - `src/components/chat/hooks/chatActionHandlers.ts:30-37,219-281`
- **Diagnóstico:**
  1. `firestore.rules:1028` valida `startMonth` con `[0-9]{4}-[0-9]{2}`, aceptando meses inválidos como `2026-00` o `2026-99` (a diferencia de `usePlanConfig.ts:21`, que exige `0[1-9]|1[0-2]`).
  2. `firestore.rules:815-819` (`budgets` `allow update`) no valida `isValidAmount(monthlyLimit)`, `category.size() <= 100` ni `isActive is bool` — brecha crítica ahora que `useAutoBudgetSync` actualiza presupuestos automáticamente.
  3. `parseActionFromResponse` realiza `JSON.parse(actionMatch[1]) as ChatAction` sin validación de esquema y se usa como fallback en `useAIChatSession.ts:130`.
  4. `chatActionHandlers.ts` no valida longitud máxima ni tipos de elementos de `bulk_update_category` ni `name`/`categoryType` de `add_category`, y declara `MAX_AI_AMOUNT = 999_999_999_999` frente al máximo real de `firestore.rules` (`1_000_000_000`).

### M5 `[Bug / Mantenibilidad]` — Defectos puntuales en módulos extraídos (`DeviceStatusCard`, `useAccountsViewState`, `guestLedgerLock`, `recurringPostWrite`)

- **Origen:** Pre-existentes arrastrados en Olas 2–4 + omisión en extracción de Ola 4 (`recurringPostWrite`).
- **Ubicación exacta:**
  - `src/components/notifications/preferences/DeviceStatusCard.tsx:206-222` frente a `src/hooks/deviceNotifications/deviceActions.ts:53-122`
  - `src/components/views/accounts/hooks/useAccountsViewState.ts:103-106`
  - `src/utils/guestLedgerCore/guestLedgerLock.ts:145-172`
  - `src/hooks/firestore/transactions/recurringPostWrite.ts:284-290`
- **Diagnóstico:**
  1. `DeviceResultMessage` ignora `result.message` cuando `result.kind === 'success'`, imprimiendo siempre `"Aceptada por el servicio push..."` incluso tras desactivar notificaciones o actualizar la zona horaria.
  2. `useAccountsViewState` deriva `creditCards` sin filtrar `!acc.archived`; las tarjetas archivadas conservan visibles las acciones de encabezado ("Próxima compra"/"Extractos"), disparan avisos de configuración de extracto y aparecen como candidatas a unificación.
  3. En `guestLedgerLock.ts:145-158`, el bloque `try ... finally { releaseLockKey }` comienza *después* de escribir `{ choosing: true }` y el ticket; si `writeRequest` lanza (p. ej. `QuotaExceededError`), queda un registro huérfano con `choosing: true` que bloquea a otras pestañas durante 30 s.
  4. En `recurringPostWrite.ts:284-290`, la lectura de recuperación `loadCommittedRecurringPost(lookup)` dentro del `catch` carece de `try/catch` (a diferencia de los demás writers), enmascarando el error original del commit si falla la lectura de recuperación.

### M6 `[UI-A11y]` — Incumplimientos WCAG 2.1 AA de contraste en modo oscuro, HTML inválido (`<dt>`/`<dd>`), controles sin etiqueta/ARIA y targets táctiles `< 44px`

- **Origen:** PR #96 (Olas 0–2) + componentes refactorizados.
- **Ubicación exacta:**
  - **Contraste (viola `DESIGN.md`):**
    - `src/components/modals/reconciliation/RepairPlanPreviewSection.tsx:157`: `bg-primary text-primary-foreground` (`4.23:1` en oscuro → requiere `bg-primary-solid`).
    - `src/components/modals/reconciliation/ReconciliationSections.tsx:229,240,277`, `src/components/chat/components/ChatActionCard.tsx:29,74`, `src/components/chat/components/ChatComposer.tsx:38`, `src/components/chat/components/ChatMarkdown.tsx:204`, `src/components/views/financial-plan/components/PlanScoreCard.tsx:147,196`, `src/components/views/financial-plan/components/PlanDistributionCard.tsx:146`: uso de `text-primary` sobre superficies `card`/`muted` (`~3.1–4.0:1` en oscuro → requiere `text-primary-on-surface`).
  - **Semántica HTML y ARIA:**
    - `src/components/modals/reconciliation/ReconciliationSections.tsx:153-158,197-220`: `<dt>`/`<dd>` anidados en `<div>` en lugar de `<dl>` (falla WCAG 1.3.1 / axe `dlitem`).
    - `src/components/views/financial-plan/components/PlanSetupCard.tsx:49-67`: `<label>` sin `htmlFor`/`id` asociados a sus inputs.
    - `src/components/shared/transactionForm/TransactionTypeAndTargetFields.tsx:46-79`: botones de selección de tipo sin `aria-pressed`.
    - `src/components/chat/components/ChatMarkdown.tsx:166-173`: `TokenBadge` sin `type="button"` ni `aria-expanded`.
    - `src/components/shared/TransactionForm.tsx:160-173`: `DuplicateWarningBanner` sin `type="button"`.
  - **Targets táctiles `< 44px` (viola `PRODUCT.md`):**
    - `src/components/chat/AIChatBot.tsx:78-93` (acciones del encabezado del chat)
    - `src/components/chat/components/ChatComposer.tsx:73-80` (botón de envío)
    - `src/components/chat/components/ChatActionCard.tsx:173-188` (botones de confirmar/cancelar acción)
    - `src/components/notifications/preferences/PreferenceControls.tsx:21-37` (`SwitchInput` de 24 px de altura)
    - `src/components/shared/TransactionForm.tsx:160-173` (`DuplicateWarningBanner`)
    - `src/components/views/financial-plan/components/SalaryPlanSections.tsx:165-173` (botón "Ver plan del restante")

---

## 4. Hallazgos de severidad Baja y Sugerencias

### B1 `[Rendimiento]` — Objetos literales inestables como dependencias de `useCallback`

- **Ubicación:** `src/components/appShell/useAppShellController.ts:182-185,288-293` (`modals`, `txDomain`) y `src/components/chat/AIChatBot.tsx:182-195` (`session`).
- **Diagnóstico:** Varios `useCallback` dependen del objeto contenedor completo retornado por un custom hook en lugar de los métodos estables desestructurados, recreando callbacks en cada render del shell o del chat.

### B2 `[Mantenibilidad / Rendimiento]` — Timers, peticiones y streams sin cancelación + fallback demasiado amplio en streaming Gemini

- **Ubicación:**
  - `src/components/notifications/preferences/useNotificationPreferencesForm.ts:166-168`: `setTimeout(() => onSave(), 500)` sin `clearTimeout` en cleanup/desmontaje.
  - `src/components/shared/transactionForm/useTransactionFormState.ts:109-129`: `fetch(officialTrmUrl)` sin `AbortController`.
  - `src/components/chat/hooks/useAIChatSession.ts:89-145`: un stream en vuelo no se invalida ni cancela cuando el usuario ejecuta `handleClearChat`.
  - `src/services/notifications/ToastQueueController.ts:26-34`: hace polling sobre el selector global `[role="status"]` (captura banners de accesibilidad como `DeviceStatusCard`) y carece de cancelación explícita.
  - `src/lib/gemini.ts:155-160`: `sendChatMessageStream` cae a `sendChatMessage` ante *cualquier* error, incluso ante 401/403, clave faltante o después de haber emitido deltas parciales.

### B3 `[Mantenibilidad]` — Colores crudos fuera de `theme.css`, sobre-exportación de helpers internos y `.tmp/**` omitido en ESLint

- **Ubicación:**
  - Colores crudos Tailwind/hex: `src/components/shared/TransactionForm.tsx:73-145`, `src/components/shared/transactionForm/TransactionOptionalSections.tsx:166-257`, `src/components/views/financial-plan/components/PlanProjectionAndHistory.tsx:146-159`, `src/services/notifications/notificationDeliveryHelpers.ts:103-107`.
  - ~35 helpers/tipos de props internos exportados innecesariamente (p. ej. `src/hooks/deviceNotifications/deviceActions.ts:31-169`).
  - `eslint.config.mjs:164-182`: falta `.tmp/**` en `globalIgnores` (genera 3 warnings falsos en `.tmp/reconcile-2026-09-29/`).

### S1 `[Arquitectura]` — Reutilización de helpers compartidos en `debtMaintenanceOps.ts`

- **Ubicación:** `src/hooks/debts/debtMaintenanceOps.ts:126-194,261-314`.
- **Diagnóstico:** Duplica manualmente adquisición/liberación de lease y decodificación de transacciones en lugar de reutilizar `runWithAccountOperationLock` y `requireDecodedTransaction`.

### S2 `[Arquitectura / Bug menor]` — Cuentas archivadas incluidas en contexto IA (`buildAccountsOverview`)

- **Ubicación:** `src/lib/geminiChat/financialContext.ts:67-89`.
- **Diagnóstico:** `buildAccountsOverview` no excluye cuentas con `archived === true`, exponiendo cuentas retiradas como si fueran activas en el resumen enviado al modelo.

### S3 `[Testing / Build]` — Cobertura CI de reglas Firestore (`npm run test:rules`) e higiene de `public/sw.js` en builds locales

- **Ubicación:** `package.json` (`test:rules`, `build`), `scripts/inject-sw-version.mjs`, `.github/workflows/*`, `src/__tests__/firestore/planConfig.rules.test.ts`.
- **Diagnóstico:** Los 132 tests de reglas Firestore (incluido `planConfig.rules.test.ts`) se omiten en `npm run test:run` sin `FIRESTORE_EMULATOR_HOST`; CI debe garantizar su ejecución. Además, `npm run build` ensucia `public/sw.js` en el working tree local al inyectar el hash de commit.
