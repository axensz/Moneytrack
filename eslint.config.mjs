import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

/**
 * Ratchet de deuda heredada (SPEC-10 / INV-12).
 *
 * TODAS las olas de modularización (Olas 0–4, SPEC-11) fueron completadas:
 * 0 archivos de producción superan el límite de 500 SLOC.
 * Prohibido añadir archivos nuevos a esta lista.
 */
const LEGACY_MAX_LINES_WAIVERS = [];

/**
 * Zona estricta (Nivel 2 — SPEC-10): módulos nuevos y ya modularizados.
 * Cumplen <= 350 líneas efectivas, complejidad <= 15, profundidad <= 4 y 0 `any`.
 */
const STRICT_MODULAR_TS_FILES = [
  // Ola 0 — Plan mensual de salario y sincronización de presupuestos
  "src/utils/salary/**/*.ts",
  "src/utils/salarySpendingPlan.ts",
  "src/hooks/useAutoBudgetSync.ts",
  // Ola 1 — Transacciones CRUD, Deudas y lógica del Asistente IA
  "src/hooks/firestore/useTransactionsCRUD.ts",
  "src/hooks/firestore/transactions/**/*.ts",
  "src/hooks/useDebts.ts",
  "src/hooks/debts/**/*.ts",
  "src/components/chat/chatTypes.ts",
  "src/components/chat/hooks/**/*.ts",
  // Ola 2 — Orquestación de cuentas, Notificaciones, Gemini Chat y hooks de vistas
  "src/hooks/firestore/accountOrchestration.ts",
  "src/hooks/firestore/accounts/**/*.ts",
  "src/hooks/useNotificationStore.ts",
  "src/hooks/notifications/**/*.ts",
  "src/lib/gemini.ts",
  "src/lib/geminiChat/**/*.ts",
  "src/components/views/accounts/hooks/useAccountsViewState.ts",
  "src/components/views/accounts/hooks/useAccountsActions.ts",
  "src/components/views/financial-plan/hooks/**/*.ts",
  // Ola 3 — Guest Ledger, Reconciliación, Suscripciones Firestore, Notificaciones y Formulario
  "src/utils/guestLedger.ts",
  "src/utils/guestLedgerCore/**/*.ts",
  "src/utils/ledgerReconciliation.ts",
  "src/utils/reconciliation/**/*.ts",
  "src/hooks/firestore/useFirestoreSubscriptions.ts",
  "src/hooks/firestore/subscriptions/**/*.ts",
  "src/hooks/useCurrentDeviceNotifications.ts",
  "src/hooks/deviceNotifications/**/*.ts",
  "src/components/notifications/preferences/**/*.ts",
  "src/components/shared/transactionForm/**/*.ts",
  // Ola 4 — Remanente 500–700 líneas (deuda heredada en 0)
  "src/utils/autoConfirmImport.ts",
  "src/utils/autoConfirm/**/*.ts",
  "src/hooks/useFinancialPlan.ts",
  "src/hooks/financialPlan/**/*.ts",
  "src/hooks/useAccounts.ts",
  "src/hooks/accounts/**/*.ts",
  "src/contexts/finance/**/*.ts",
  "src/services/NotificationManager.ts",
  "src/services/notifications/**/*.ts",
  "src/components/modals/reconciliation/**/*.ts",
  "src/components/appShell/**/*.ts",
];

const STRICT_MODULAR_TSX_FILES = [
  // Ola 0 — Plan mensual de salario
  "src/components/views/financial-plan/components/SalarySpendingPlanCard.tsx",
  "src/components/views/financial-plan/components/SalaryPlanSections.tsx",
  "src/components/views/financial-plan/components/PlanIncomeEditor.tsx",
  // Ola 1 — Asistente IA
  "src/components/chat/AIChatBot.tsx",
  "src/components/chat/components/**/*.tsx",
  // Ola 2 — Vistas de Cuentas y Plan Financiero
  "src/components/views/accounts/AccountsView.tsx",
  "src/components/views/accounts/components/AccountsDesktopLayout.tsx",
  "src/components/views/accounts/components/AccountsMobileLayout.tsx",
  "src/components/views/accounts/components/ArchivedAccountsSection.tsx",
  "src/components/views/accounts/components/AccountsModalsStack.tsx",
  "src/components/views/financial-plan/FinancialPlanView.tsx",
  "src/components/views/financial-plan/components/PlanHeroSpendingPanel.tsx",
  "src/components/views/financial-plan/components/PlanHeroSummary.tsx",
  "src/components/views/financial-plan/components/PlanSectionTabs.tsx",
  "src/components/views/financial-plan/components/PlanSetupCard.tsx",
  "src/components/views/financial-plan/components/PlanScoreCard.tsx",
  "src/components/views/financial-plan/components/PlanDistributionCard.tsx",
  "src/components/views/financial-plan/components/PlanInsightsSections.tsx",
  "src/components/views/financial-plan/components/PlanProjectionAndHistory.tsx",
  // Ola 3 — Preferencias de Notificaciones y Formulario de Transacciones
  "src/components/notifications/NotificationPreferences.tsx",
  "src/components/notifications/preferences/**/*.tsx",
  "src/components/shared/TransactionForm.tsx",
  "src/components/shared/transactionForm/**/*.tsx",
  // Ola 4 — Contexto financiero, Reconciliación y App Shell
  "src/contexts/FinanceContext.tsx",
  "src/components/modals/LedgerReconciliationModal.tsx",
  "src/components/modals/reconciliation/**/*.tsx",
  "src/AuthenticatedApp.tsx",
  "src/components/appShell/**/*.tsx",
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-empty-object-type": "off",
      "react/no-unescaped-entities": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/static-components": "off",
    },
  },
  // Nivel 1 — Bloqueo global anti-regresión en producción (src/ y app/, sin tests).
  {
    files: ["src/**/*.{ts,tsx}", "app/**/*.{ts,tsx}"],
    ignores: ["src/__tests__/**", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    rules: {
      "max-lines": ["error", { max: 500, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["warn", { max: 80, skipBlankLines: true, skipComments: true }],
      "complexity": ["warn", { max: 15 }],
      "max-depth": ["warn", 4],
      "max-params": ["warn", 4],
    },
  },
  // Nivel 2A — Zona estricta para lógica/hooks modularizados (.ts).
  {
    files: STRICT_MODULAR_TS_FILES,
    rules: {
      "max-lines": ["error", { max: 350, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 75, skipBlankLines: true, skipComments: true }],
      "complexity": ["error", { max: 15 }],
      "max-depth": ["error", 4],
      "max-params": ["error", 4],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  // Nivel 2B — Zona estricta para componentes modularizados (.tsx).
  {
    files: STRICT_MODULAR_TSX_FILES,
    rules: {
      "max-lines": ["error", { max: 350, skipBlankLines: true, skipComments: true }],
      "max-lines-per-function": ["error", { max: 120, skipBlankLines: true, skipComments: true }],
      "complexity": ["error", { max: 15 }],
      "max-depth": ["error", 4],
      "max-params": ["error", 4],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  // Nivel 3 — Waivers temporales de deuda heredada (0 archivos tras Ola 4).
  ...(LEGACY_MAX_LINES_WAIVERS.length > 0
    ? [{
        files: LEGACY_MAX_LINES_WAIVERS,
        rules: {
          "max-lines": ["warn", { max: 500, skipBlankLines: true, skipComments: true }],
        },
      }]
    : []),
  // Pruebas automatizadas: sin límites de función/complejidad; aviso suave al pasar 900 líneas.
  {
    files: ["src/__tests__/**/*.{ts,tsx}", "**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"],
    rules: {
      "max-lines": ["warn", { max: 900, skipBlankLines: true, skipComments: true }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "coverage/**",
    "next-env.d.ts",
    // Prototipos estáticos de diseño (no se compilan ni se envían):
    "design-system/**",
    // Worktrees de git: copias del repo (a veces con build output en out/); no lintear.
    ".worktrees/**",
    // Worktrees y ajustes locales de Claude Code (copias del repo: no lintear).
    ".claude/**",
    // Skills/herramientas locales de agentes; no forman parte del producto.
    ".agents/**",
    ".codex/**",
    // Salidas temporales locales de reconciliación o scripts ad-hoc.
    ".tmp/**",
    // Paquete backend aislado: tiene su propio lint/typecheck (functions/).
    "functions/**",
  ]),
]);

export default eslintConfig;
