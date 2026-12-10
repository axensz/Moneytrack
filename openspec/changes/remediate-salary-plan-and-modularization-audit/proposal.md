## Why

La rama `feat/salary-plan-and-sdd-modularization` (PR #96) introduce el plan automático de salario mensual y culmina la modularización Clean-as-You-Code (Olas 0–4) con 0 ciclos de importación, 0 errores de tipo y 0 warnings en los 148 archivos modificados. Sin embargo, la auditoría técnica independiente (`audit.md`) demostró que existen defectos de confianza, exactitud financiera, privacidad, rendimiento y accesibilidad que impiden fusionar a `main` en el estado actual:

- **Exactitud financiera del plan mensual (H1, H3, M1, M2, M3):** Al inicio del mes, los compromisos fijos mensuales ya pagados el mes anterior se reportan falsamente como pagados en el mes actual (dejando `fixedPendingThisMonth` en `0 COP` y sub-reservando el salario restante); `useAutoBudgetSync` puede descartar cambios en vuelo o crear presupuestos duplicados en Firestore; en `UTC-5` después de las 19:00 del último día del mes, el asistente de inicio propone un mes futuro; las reglas de quincena, fecha pasada, ingreso `<= 0`, recurrentes anuales en categorías variables y meses ajustados (`isTightMonth`) muestran estados engañosos.
- **Estabilidad de contexto y regresiones de modularización (H2, M5, B1, B2, S1, S2):** La extracción de `useFinanceValue` y `useSubscriptionState` rompió la estabilidad referencial que protege el `ExternalStore` con `shallowEqual`, ocultó ~30 dependencias faltantes bajo `eslint-disable` (riesgo inmediato de stale closures) y convivió con handlers sin memoizar en `useAccounts`, además de bugs puntuales en `DeviceStatusCard`, `useAccountsViewState`, `guestLedgerLock`, `recurringPostWrite`, timers/streams sin cancelación y cuentas archivadas visibles en el contexto de IA.
- **Seguridad y privacidad (H4, M4):** El historial del chat IA se persiste en una clave global de `localStorage` no depurada al cerrar sesión (fuga entre usuarios en dispositivos compartidos), `NotificationManager` pasa el contexto al 2.º argumento de `logger.error` evadiendo la redacción S7 de datos sensibles, `firestore.rules` acepta meses inválidos en `planConfig.startMonth` y omite validación en `budgets.update`, y el parser fallback de acciones IA carece de validación estricta.
- **Accesibilidad y sistema de diseño (M6, B3, S3):** Varios componentes nuevos y extraídos incumplen WCAG 2.1 AA en modo oscuro (`bg-primary`, `text-primary` sobre superficies), usan `<dt>`/`<dd>` fuera de `<dl>`, omiten `htmlFor`/`aria-pressed`/`type="button"`/`aria-expanded`, exponen botones `< 44px` y mantienen colores crudos fuera de `app/styles/theme.css`.

## What Changes

- **Plan de salario mensual y sincronización automática de presupuestos (`H1`, `H3`, `M1`, `M2`, `M3`):**
  - Evaluar el estado pagado de compromisos fijos mensuales y del pronóstico contra la fecha de vencimiento del mes calendario en curso (sin emparejar pagos del ciclo anterior).
  - Hacer `useAutoBudgetSync` re-entrante ante cambios durante una sincronización en vuelo e idempotente en creación/actualización de presupuestos para impedir duplicados en Firestore.
  - Usar `monthKeyOf(new Date())` en `setupForm.startMonth`, definir y aplicar `paydayOverride` en cadencia quincenal, distinguir fechas de pago pasadas en la copia UI, retornar `'pending'` cuando `monthlySalaryBase <= 0`, incluir recurrentes anuales que vencen en el mes en `recurringByNormCat`, mostrar banner claro cuando `isTightMonth === true` y acotar `minCap` para que la suma de límites nunca exceda `variableSpendingCap`.
- **Estabilidad referencial e integridad de módulos extraídos (`H2`, `M5`, `B1`, `B2`, `S1`, `S2`):**
  - Restaurar referencias estables en `useSubscriptionState`, `useFinanceValue` (eliminando el `eslint-disable` y declarando dependencias completas o memoizando sub-dominios), `useAccounts`, `useAppShellController` y `AIChatBot`.
  - Corregir `DeviceResultMessage` (`result.message`), filtrar `!acc.archived` en `useAccountsViewState` y `buildAccountsOverview`, envolver desde el primer `writeRequest` el `try/finally` de `guestLedgerLock`, proteger `loadCommittedRecurringPost` en `recurringPostWrite`, limpiar timers/fetches/streams/toast polling, acotar el fallback de `sendChatMessageStream` y reutilizar `runWithAccountOperationLock`/`requireDecodedTransaction` en `debtMaintenanceOps`.
- **Seguridad, privacidad y reglas de Firestore (`H4`, `M4`):**
  - Incluir `AI_CHAT_STORAGE_KEY` en `GUEST_DATA_KEYS`, aislar/limpiar el historial por `userId` al cerrar o cambiar sesión, y corregir las llamadas a `logger.error` en `NotificationManager` para pasar el contexto en el 3.er argumento y activar la redacción S7.
  - Endurecer `firestore.rules` (`startMonth` `01..12` y validación completa en `budgets` `allow update`), ampliar pruebas en emulador, validar `parseActionFromResponse` con `ACTION_CALL_PARSERS`, validar `bulk_update_category`/`add_category` y alinear `MAX_AI_AMOUNT = 1_000_000_000`.
- **Sistema de diseño, accesibilidad WCAG 2.1 AA e higiene (`M6`, `B3`, `S3`):**
  - Reemplazar tokens de bajo contraste por `bg-primary-solid` y `text-primary-on-surface`, corregir `<dl>`/`<dt>`/`<dd>`, añadir `htmlFor`/`id`, `aria-pressed`, `aria-expanded`, `type="button"` y garantizar targets táctiles `>= 44px`.
  - Migrar colores crudos a tokens de `app/styles/theme.css`, podar exportaciones internas innecesarias, agregar `.tmp/**` a `eslint.config.mjs` y asegurar el gate de `npm run test:rules` en CI e higiene de `public/sw.js`.

### Non-Goals explícitos

- No se agregan nuevas dependencias de runtime ni de desarrollo.
- No se introducen librerías de animación (se mantiene CSS-first conforme a `PRODUCT.md` y `DESIGN.md`).
- No se rediseña la navegación, el layout general móvil/escritorio ni las fórmulas contables del libro mayor (`BalanceCalculator`, `Account.usedCredit`).
- No se agregan Cloud Functions ni cambios al backend de notificaciones o ingesta Android.
- No se relajan los límites de ESLint Clean-as-You-Code (`LEGACY_MAX_LINES_WAIVERS = []`, Nivel 2 `<= 350` SLOC).

## Capabilities

### New Capabilities

- `salary-plan-and-budget-sync`: Define la exactitud mensual de compromisos fijos, la concurrencia e idempotencia de `useAutoBudgetSync`, la coherencia horaria local y todos los casos borde del motor salarial (`H1`, `H3`, `M1`, `M2`, `M3`).
- `context-stability-and-module-integrity`: Define la estabilidad referencial del store de `FinanceContext` y sus hooks de dominio, la integridad de módulos extraídos, cancelación segura de efectos asíncronos y limpieza arquitectónica (`H2`, `M5`, `B1`, `B2`, `S1`, `S2`).
- `security-privacy-and-rules-hardening`: Define el aislamiento del historial del chat IA, la redacción obligatoria de logs S7, las reglas estrictas de Firestore para `planConfig` y `budgets`, y la validación tipada de acciones IA (`H4`, `M4`).
- `design-system-accessibility-and-hygiene`: Define el cumplimiento WCAG 2.1 AA de contraste, semántica HTML/ARIA, targets táctiles `>= 44px`, tokens semánticos de `DESIGN.md`, higiene de lint/exports y verificación en emulador/CI (`M6`, `B3`, `S3`).

### Modified Capabilities

Ninguna. Los contratos vigentes en `openspec/specs/ai-overlay-operability/spec.md` y `openspec/specs/responsive-shell-fit/spec.md` se preservan intactos; los ajustes de contraste, targets táctiles y aislamiento de sesión del chat refuerzan sin alterar sus requisitos existentes.

## Impact

- **Escritorio y móvil:** Los cambios de copia, estado `isTightMonth`, contraste WCAG AA, ARIA y targets `>= 44px` aplican de forma compartida a ambos breakpoints sin alterar la estructura de navegación ni los flujos móviles existentes.
- **Datos y persistencia:**
  - `localStorage`: limpieza y aislamiento por usuario de `moneytrack_ai_chat_history_v1`, más hardening del lock de `guestLedgerLock`.
  - Firestore: reglas endurecidas en `users/{uid}/settings/planConfig` y `users/{uid}/budgets/{budgetId}` (despliegue compatible reglas-antes-de-cliente) e idempotencia de escritura de presupuestos por categoría normalizada o control en vuelo.
- **Dependencias:** Ninguna dependencia añadida, actualizada ni eliminada.
- **Verificación:** Suites unitarias y RTL enfocadas, suite completa `npm run test:run`, reglas reales en emulador `npm run test:rules`, `npm run typecheck`, `npx eslint .`, `npm run build` y revisión visual/a11y en Chrome (claro/oscuro, 375 px y escritorio).
