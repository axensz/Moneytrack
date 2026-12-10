## Context

Esta especificación diseña la remediación mínima, quirúrgica y verificable de los 16 hallazgos catalogados en `audit.md` sobre PR #96 (`feat/salary-plan-and-sdd-modularization`). Toda implementación debe obedecer simultáneamente:

- **`PRODUCT.md` y `DESIGN.md`:** Voz *confident · warm · expert* ("The Confident Ledger"), CSS-first sin librerías de animación, violeta `#7c3aed` como único tono de marca, gradientes confinados a `.btn-primary` y `.card-balance`, contraste WCAG 2.1 AA (`>= 4.5:1` texto normal / `>= 3:1` UI) en claro y oscuro, y targets táctiles `>= 44px`.
- **`eslint.config.mjs` (Clean-as-You-Code):** `LEGACY_MAX_LINES_WAIVERS = []`, Nivel 2 estricto `<= 350` SLOC para módulos nuevos/modularizados, funciones `<= 75/120` líneas, complejidad ciclomática `<= 15`, profundidad `<= 4`, parámetros `<= 4`, cero `any` y cero ciclos de importación.
- **Invariantes de ledger y seguridad:** No se alteran fórmulas de saldo (`BalanceCalculator`), autoridad de tarjeta (`Account.usedCredit`) ni el protocolo del lease compartido (`accountOperationLock`).

## Goals / Non-Goals

**Goals:**

- Cerrar los 4 bloqueantes de merge (`H1`–`H4`) antes de integrar PR #96 en `main`.
- Corregir los 6 hallazgos medios (`M1`–`M6`) para garantizar exactitud del plan salarial, integridad de los módulos extraídos, seguridad de reglas/acciones IA y conformidad WCAG 2.1 AA.
- Resolver los 3 hallazgos bajos (`B1`–`B3`) y las 3 mejoras arquitectónicas/de verificación (`S1`–`S3`) sin inflar complejidad ni introducir abstracciones innecesarias.
- Cubrir cada defecto con una prueba de regresión que falle antes del cambio y pase después.

**Non-Goals:**

- No reescribir `FinanceContext`, `useFinancialPlan` ni `AIChatBot`; cada decisión interviene exclusivamente en el módulo propietario de la causa raíz.
- No introducir nuevas dependencias ni migraciones destructivas de documentos existentes en Firestore.

---

## Decisions

### D1. Evaluación mensual de compromisos fijos pagados (`H1`)

- **Raíz del problema:** `isRecurringPaidForCycle(payment, paidRecurringIndex, referenceDate)` calcula la ventana relativa al ciclo vigente en `referenceDate`; cuando `referenceDate < dueThisMonth`, el ciclo retornado pertenece al mes anterior.
- **Decisión:** Introducir un helper puro y explícito en `src/utils/recurringDates.ts` (p. ej. `isRecurringPaidForMonth(payment, paidRecurringIndex, year, month)`) o evaluar `isRecurringPaidForCycle(payment, paidRecurringIndex, dueDate)` pasando la fecha de vencimiento del mes calendario objetivo (`dueDate = recurringDueDateForMonth(payment, year, month)`), garantizando que:
  1. Un pago hecho en el mes `M-1` perteneciente al ciclo anterior **nunca** satisface el compromiso del mes `M`.
  2. Un pago anticipado registrado explícitamente para el ciclo `M` (por `recurringCycle === "YYYY-MM"` o con fecha dentro del mes calendario `M`) **sí** cuenta como pagado en el mes `M`, incluso si se registró antes de `dueDay`.
  3. Un pago periódico anual que vence en el mes `M` usa la misma regla para la ventana del mes/año objetivo.
- **Consumidores unificados:** Tanto `summarizeFixedCommitments` (`src/utils/salarySpendingPlan.ts`) como `buildPendingRecurringItems` (`src/hooks/financialPlan/recurringForecastBuilder.ts`) deben llamar al mismo helper para evitar divergencia entre la tarjeta salarial y el pronóstico de pagos pendientes.
- **Alternativa descartada:** Cambiar la semántica global de `getCycleWindow` / `isRecurringPaidForCycle`, ya que `RecurringPaymentsView` y el monitor de recordatorios dependen de evaluar vencimiento de ciclo rodante.

### D2. Restauración de estabilidad referencial y dependencias completas en contexto (`H2`, `B1`)

- **Decisión:**
  1. En `src/hooks/firestore/subscriptions/useSubscriptionState.ts`: desestructurar los setters estables (`setRecurringNotificationLifecycleState`, `setNotificationPreferencesState`, `setNotificationSourceSnapshots`) desde `useNotificationHydrationState()` y usarlos en `retryLoad` y `resetLifecycleFlags` en lugar del objeto contenedor `notificationState`.
  2. En `src/contexts/finance/useFinanceValue.ts`:
     - Cambiar las dependencias de `restoreTransactionWithDebtSync` de `[debtDomain, txDomain]` a `[debtDomain.restoreDebtPayment, txDomain.restoreTransaction]`.
     - Eliminar `// eslint-disable-next-line react-hooks/exhaustive-deps` del `useMemo` de `useFinanceValue`. Para cumplir con ESLint sin crear listas inmanejables, memoizar los objetos de retorno de los sub-dominios o incluir explícitamente todas las referencias de funciones y datos consumidos por `assembleCoreFields` y `assemblePlanningFields`.
  3. En `src/hooks/useAccounts.ts`: envolver los 7 handlers CRUD (`addAccount`, `updateAccount`, `archiveAccount`, `unarchiveAccount`, `deleteAccount`, `mergeCreditCards`, `setDefaultAccount`) en `useCallback` (usando ref para `accounts` donde corresponda o dependencias precisas si se requiere mantener identidad frente a lecturas frescas, sin sacrificar exactitud de lectura).
  4. En `src/components/appShell/useAppShellController.ts` y `src/components/chat/AIChatBot.tsx` (`B1`): desestructurar los métodos específicos de `modals`, `txDomain` y `session` antes de pasarlos al arreglo de dependencias de `useCallback`.
- **Invariante verificable (`INV-REF-1`):** Re-renders que cambian únicamente un dominio no relacionado (p. ej. `budgets` o `savingsGoals`) NO deben cambiar la identidad de `retryLoad`, `restoreTransaction`, ni las funciones de `useAccountDomain()` o `useTransactionDomain()`.

### D3. Concurrencia re-entrante e idempotencia en `useAutoBudgetSync` (`H3`)

- **Decisión:**
  1. **Idempotencia de creación en `useBudgets` / Firestore:** Usar un ID de documento determinista derivado de la categoría normalizada para presupuestos creados por sincronización automática (o permitir un `budgetId` determinista en `addBudget` / `setDoc` con verificación previa) **y/o** mantener en `useAutoBudgetSync` un conjunto acotado de categorías recién confirmadas (`pendingReflectionRef`) con su límite/estado comprometido hasta que el snapshot refleje el cambio o cambie `sessionKey`.
     - **Preferencia de diseño:** Combinar **ambas defensas**:
       - A nivel de escritura (`useBudgets` / `useAutoBudgetSync`): en creación automática, usar un ID determinista seguro para Firestore (p. ej. `auto_${slugHash}`) o verificar en `addBudget` + tracking en vuelo por categoría normalizada (`pendingCreatesRef: Map<normCategory, { limit, expiresAt }>`) para que, si `onSnapshot` aún no reflejó `D`, `computeBudgetSyncDiff` (o el filtro previo a `executeSync`) no vuelva a emitir `create(D)` como pendiente.
       - Mantener compatibilidad total con presupuestos creados manualmente (IDs aleatorios existentes): nunca crear un segundo documento si ya existe un presupuesto activo/inactivo con la misma categoría normalizada.
  2. **Re-evaluación tras liberación de `inFlightRef`:** En el `finally` de `executeSync`, después de liberar `inFlightRef.current = false`, comprobar si `enabled && ready && diffRef.current.hasChanges && diffRef.current.fingerprint !== lastAttemptedRef.current`. Si es así, programar una nueva iteración en un microtask o vía estado de ciclo (`syncCycle` / `isSyncing` en dependencias del `useEffect`) asegurando que cambios llegados durante una ejecución en vuelo nunca se pierdan.
- **Invariante verificable (`INV-SYNC-1`):** Un cambio de salario o transacción durante una sincronización activa siempre converge al estado final sin acción manual, y un retraso arbitrario de `onSnapshot` nunca produce dos documentos de presupuesto para la misma categoría normalizada.

### D4. Aislamiento del historial del chat IA y redacción obligatoria S7 en `NotificationManager` (`H4`)

- **Decisión:**
  1. **Privacidad del historial IA (S2):**
     - Agregar `AI_CHAT_STORAGE_KEY` (`'moneytrack_ai_chat_history_v1'`) a `GUEST_DATA_KEYS` en `src/utils/localData.ts` para que `clearLocalGuestData()` y el flujo de logout lo limpien siempre.
     - Cambiar el almacenamiento del chat IA a claves aisladas por sesión/usuario (`moneytrack_ai_chat_history_v1:${userId ?? 'guest'}`), limpiar la clave legada sin namespace en la migración/logout, y reiniciar el estado en memoria de `useAIChatSession` cuando cambie `userId`.
  2. **Redacción S7 en `NotificationManager.ts`:**
     - Corregir las llamadas de las líneas 100, 115 y 139 a la firma real `logger.error(message, error, context)`:
       - `logger.error('Failed to create notification', error, { notification: candidate });`
       - `logger.error('Failed to mark notification as read', error, { notificationId });`
       - `logger.error('Failed to delete notification', error, { notificationId });`
     - Verificar mediante prueba unitaria que `candidate.title` y `candidate.message` salen redactados (`[REDACTED]`) por `sanitizeContext()`.

### D5. Correcciones de precisión y casos borde del motor salarial (`M1`, `M2`, `M3`)

- **M1 (Zona horaria local):** En `src/components/views/financial-plan/hooks/useFinancialPlanViewState.ts:140`, reemplazar `new Date().toISOString().slice(0, 7)` por `monthKeyOf(new Date())`.
- **M2 (Quincena, fecha pasada e ingreso `<= 0`):**
  1. `payrollInference.ts`: cuando `isBiweekly === true` y existe `paydayOverride`, anclar el calendario quincenal al `paydayOverride` respetando el segundo pago (p. ej., si `paydayOverride <= 15`, `[paydayOverride, clampPayday(paydayOverride + 15)]`; si `paydayOverride > 15`, `[clampPayday(paydayOverride - 15), paydayOverride]`, normalizado y ordenado sin duplicados) y establecer `typicalPayday = paydayOverride`.
  2. `payrollCycle.ts` y `SalaryPlanSections.tsx`: exponer explícitamente si la fecha de pago esperada del ciclo ya pasó (`isPaydayOverdue: boolean` o `daysUntilPayday < 0` sin truncar a `0` en la capa de presentación) para mostrar una copia honesta (p. ej. `"Esperado alrededor del X (pendiente de registro)"`) en lugar de `"(muy pronto)"`.
  3. `payrollCycle.ts`: en `resolveCycleStatus`, cuando `monthlySalaryBase <= 0`, retornar `'pending'` en lugar de `'completed'`.
- **M3 (Recurrentes anuales, `isTightMonth` y desbordamiento de `minCap`):**
  1. `categoryAllocator.ts`: en `buildCategoryAllocations`, incluir todo pago periódico activo cuyo vencimiento caiga en el mes en curso usando `recurringDueDateForMonth(rp, year, month) !== null` (cubriendo tanto `monthly` como `yearly` vencidos este mes) en lugar de `rp.frequency !== 'monthly'`.
  2. `SalarySpendingPlanCard.tsx`: renderizar un aviso contextual con tokens semánticos (`bg-warning-soft` / `text-warning`) cuando `salaryPlan.isTightMonth === true`, explicando que los compromisos fijos del mes cubren o superan el ingreso salarial base y por ello no hay margen variable asignable.
  3. `categoryAllocator.ts`: cuando `variableSpendingCap > 0` pero `variableSpendingCap < ranked.length * minCap`, reducir progresivamente el número de categorías financiadas (priorizando las de mayor peso/necesidad) o escalar el piso efectivo a `Math.min(minCap, roundToStep(variableSpendingCap / selected.length, roundStep))` y ajustar residuales de modo que `sum(variablePortion) <= variableSpendingCap` se cumpla como invariante matemática (`INV-ALLOC-1`).

### D6. Endurecimiento de `firestore.rules` y validación de acciones IA (`M4`)

- **Firestore Rules (despliegue seguro reglas-antes-de-cliente):**
  1. `firestore.rules:1028` (`settings/planConfig`): cambiar la regex de `startMonth` a `'[0-9]{4}-(0[1-9]|1[0-2])'`, alineada con `usePlanConfig.ts:21`.
  2. `firestore.rules:815-819` (`budgets` `allow update`): exigir las mismas invariantes que `create`:
     - `request.resource.data.category is string && request.resource.data.category.size() > 0 && request.resource.data.category.size() <= 100`
     - `isValidAmount(request.resource.data.monthlyLimit)`
     - `request.resource.data.isActive is bool`
- **Validación de acciones IA:**
  1. `src/lib/geminiChat/chatActions.ts:318-330`: en `parseActionFromResponse`, enrutar el objeto parseado por el mismo registro validado `ACTION_CALL_PARSERS` (validando `type` permitido y esquema de `data`) en lugar de `as ChatAction`; si falla validación, descartar la acción y registrar advertencia sin exponer el payload crudo sensible.
  2. `src/components/chat/hooks/chatActionHandlers.ts`:
     - Alinear `MAX_AI_AMOUNT = 1_000_000_000` con `firestore.rules` (`isValidAmount`).
     - En `bulk_update_category`: validar que `transactionIds` sea un arreglo no vacío acotado (p. ej. `<= 100` elementos), que cada elemento sea un `string` no vacío y que `category` sea string no vacío `<= 100`.
     - En `add_category`: validar `name` (string no vacío tras `trim()`, `<= 100` chars) y `categoryType` (`'income' | 'expense'`).

### D7. Correcciones en módulos extraídos (`M5`)

1. `DeviceStatusCard.tsx:206-222`: renderizar `result.message` en `DeviceResultMessage` cuando `result.kind === 'success'` (con fallback seguro solo si `message` viene vacío), conservando los mensajes reales producidos por `deviceActions.ts`.
2. `useAccountsViewState.ts:103-106`: filtrar `!acc.archived` al construir `creditCards` para que tarjetas archivadas no activen acciones de cabecera, avisos de extracto ni candidatos a unificación.
3. `guestLedgerLock.ts:145-172`: iniciar el bloque `try { ... } finally { releaseLockKey(...) }` **antes** del primer `writeRequest(request)` para garantizar limpieza de `{ choosing: true }` ante cualquier fallo de `storage.setItem` (p. ej. `QuotaExceededError`).
4. `recurringPostWrite.ts:284-290`: envolver `await loadCommittedRecurringPost(lookup)` en un `try/catch` interno que ignore el error de lectura de recuperación y relance el `error` original del commit, igualando el patrón de `create`/`update`/`restore`/`recurringLink`.

### D8. Conformidad WCAG 2.1 AA y sistema de diseño (`M6`, `B3`)

- **Contraste (`DESIGN.md`):**
  - Reemplazar `bg-primary text-primary-foreground` por `bg-primary-solid text-primary-foreground` en `RepairPlanPreviewSection.tsx:157`.
  - Reemplazar `text-primary` sobre superficies `card`/`muted` por `text-primary-on-surface` en `ReconciliationSections.tsx` (`:229,240,277`), `ChatActionCard.tsx` (`:29,74`), `ChatComposer.tsx` (`:38`), `ChatMarkdown.tsx` (`:204`), `PlanScoreCard.tsx` (`:147,196`) y `PlanDistributionCard.tsx` (`:146`).
- **Semántica HTML y ARIA:**
  - Envolver pares `<dt>`/`<dd>` en `<dl>` en `ReconciliationSections.tsx:153-158,197-220`.
  - Asociar cada `<label>` con `htmlFor` y su `<input>` con `id` (usando `useId()`) en `PlanSetupCard.tsx:49-67`.
  - Añadir `aria-pressed={isSelected}` a los botones de tipo en `TransactionTypeAndTargetFields.tsx:46-79`.
  - Añadir `type="button"` y `aria-expanded={open}` a `TokenBadge` en `ChatMarkdown.tsx:166-173`, y `type="button"` a `DuplicateWarningBanner` en `TransactionForm.tsx:160-173`.
- **Targets táctiles `>= 44px` (`PRODUCT.md`):**
  - Garantizar área interactiva mínima `min-h-11 min-w-11` (o `min-h-[44px]`) en controles de encabezado de `AIChatBot.tsx`, botón enviar de `ChatComposer.tsx`, botones de acción de `ChatActionCard.tsx`, `SwitchInput` de `PreferenceControls.tsx` (manteniendo el riel visual de 24 px dentro de un botón/hit-area de 44 px), `DuplicateWarningBanner` de `TransactionForm.tsx` y "Ver plan del restante" en `SalaryPlanSections.tsx`.
- **Tokens semánticos e higiene (`B3`):**
  - Migrar colores crudos Tailwind/hex a tokens semánticos de `app/styles/theme.css` en `TransactionForm.tsx`, `TransactionOptionalSections.tsx`, `PlanProjectionAndHistory.tsx` y `notificationDeliveryHelpers.ts`.
  - Retirar `export` de helpers y tipos internos no consumidos fuera de su módulo (~35 símbolos, empezando por `deviceActions.ts`).
  - Añadir `".tmp/**"` a `globalIgnores` en `eslint.config.mjs`.

### D9. Ciclo de vida seguro de efectos asíncronos y streaming (`B2`)

1. `useNotificationPreferencesForm.ts:166-168`: almacenar el ID del `setTimeout` en un ref y ejecutar `clearTimeout` al re-disparar o desmontar.
2. `useTransactionFormState.ts:109-129`: crear un `AbortController` en el `useEffect` de `fetch(officialTrmUrl)` y abortarlo en el cleanup, ignorando `AbortError`.
3. `useAIChatSession.ts:89-145`: mantener un contador de generación (`sessionEpochRef`) y un `AbortController` para streaming; `handleClearChat` incrementa la época y aborta cualquier stream en vuelo para impedir que deltas rezagados reescriban una conversación recién limpiada.
4. `ToastQueueController.ts:26-34`: acotar el selector al contenedor específico de toasts (p. ej. `[data-sonner-toast]` / contenedor del toaster, no el genérico `[role="status"]`) y exponer un mecanismo de cancelación/limpieza con límite de iteraciones.
5. `src/lib/gemini.ts:155-160`: en `sendChatMessageStream`, ejecutar el fallback no-streaming **únicamente** cuando no se haya emitido ningún delta parcial (`!hasEmittedDelta`) y el error corresponda a fallo de transporte/endpoint streaming (nunca ante errores de autenticación `401`/`403`, falta de API key, aborto del usuario o `429`/cuota).

### D10. Limpieza arquitectónica y contexto IA (`S1`, `S2`)

1. `src/hooks/debts/debtMaintenanceOps.ts`: reemplazar la lógica manual de lease y decodificación por `runWithAccountOperationLock` y `requireDecodedTransaction`, reduciendo duplicación y manteniendo el mismo comportamiento atómico.
2. `src/lib/geminiChat/financialContext.ts:67-89`: excluir cuentas con `account.archived === true` en `buildAccountsOverview` para que la IA no razone sobre cuentas archivadas como si estuvieran activas.

### D11. Verificación en CI e higiene de build (`S3`)

1. Asegurar que el flujo de CI ejecute `npm run test:rules` con el emulador de Firestore (cubriendo las 132 pruebas de reglas, incluido `planConfig.rules.test.ts` y las nuevas pruebas de `budgets.update`).
2. Documentar o desacoplar la inyección de versión del Service Worker (`scripts/inject-sw-version.mjs`) para que los builds de verificación locales puedan correr sin ensuciar `public/sw.js` (o documentar el comando de build sin mutación / restauración automática en scripts de verificación).

### D12. Plan de despliegue seguro

- Los cambios en `firestore.rules` (`planConfig.startMonth` y `budgets.update`) son retrocompatibles con todos los documentos válidos creados por el cliente actual. Desplegar `firestore.rules` **antes** (o junto con) el nuevo cliente tras verificar `npm run test:rules` en verde.
- Rollback sin migración destructiva: todos los cambios son client-side o de validación estricta en reglas sin alterar el esquema almacenado en Firestore.
