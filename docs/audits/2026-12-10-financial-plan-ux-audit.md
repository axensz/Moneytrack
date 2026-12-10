# Auditoría UX/UI y Propuesta de Arquitectura de Información — `view=financial-plan`

- **Fecha:** 2026-12-10
- **Alcance:** Vista `/?view=financial-plan` de MoneyTrack (`src/components/views/financial-plan/**`)
- **Fase:** Fase 1 — Diagnóstico con evidencia medible y propuesta de reordenamiento (sin cambios de código aún)
- **Fuentes de verdad verificadas:** `PRODUCT.md`, `DESIGN.md`, `app/styles/theme.css`, `app/styles/components.css`, `eslint.config.mjs` (Clean-as-You-Code Nivel 2), `AGENTS.md`
- **Entorno de medición:** Instancia activa de `next dev` en `http://localhost:3000/?view=financial-plan` con sesión real multi-mes y las **10 tarjetas activas** (incluyendo `FinancialPlanAI`). `detect.mjs` = `0` hallazgos de AI-slop; consola del navegador = `0` errores y `0` warnings.

---

## 1. Diagnóstico con evidencia medible

### 1.1 Geometría del scroll y densidad real (`1440×900` vs `375×812`)

La app utiliza un shell fijo `h-dvh` donde `document.documentElement.scrollHeight === window.innerHeight`, mientras que `main#main-content` (`flex-1 min-h-0 overflow-auto`) es el contenedor real de desplazamiento vertical (`clientHeight`: `817 px` en desktop; `750 px` en móvil, con `685 px` útiles sin la barra inferior fija `y=747..812`).

| Métrica medida en Chrome | Desktop `1440×900` | Móvil `375×812` | Lectura UX |
|---|---:|---:|---|
| Altura total (`main.scrollHeight`) | **`4.606 px`** | **`5.395 px`** | Columna única de `1.280 px` en escritorio |
| Pantallas necesarias (`scrollHeight / viewport`) | **`5,12×`** (`5,64×` área útil) | **`6,64×`** (`7,88×` área útil) | Fatiga severa de recorrido vertical |
| Tarjetas `.card` apiladas con peso visual equivalente | **`10`** | **`10`** | Todo compite al mismo nivel de urgencia |
| Tarjetas completas *above the fold* | **`1`** (+ `128 px` cortados de Card 1) | **`0`** (`PlanScoreCard` mide `720 px` y queda recortada por bottom nav + FAB) | La cifra operativa del mes ni siquiera cabe arriba |
| Cifras / KPIs numéricos (`$`, `%`, `/100`, `/25`) | **`9`** arriba / **`117`** totales | **`7`** arriba / **`117`** totales | Supera ampliamente la regla de memoria de trabajo (`≤ 4` bloques por decisión) |
| Cajas de alerta / callout (`bg-primary/5`, `destructive-muted`) | `2` arriba / **`6`** totales | `2` arriba / **`6`** totales | 2 callouts morados casi idénticos compiten dentro de la misma Tarjeta 0 |
| Pills / badges (`rounded-full`) | `1` arriba / **`4`** totales | `0` arriba / **`4`** totales | Concentrados en la Tarjeta 1 |
| Controles interactivos `< 44 px` de alto | **`3`** (`Usar sugerencia` ×3 en `34 px`) | **`0`** | Incumple piso táctil/target `>= 44 px` de `PRODUCT.md` en escritorio |
| Desbordamiento horizontal (`scrollWidth > innerWidth`) | `0 px` | `0 px` viewport (`+8 px` internos absorbidos por padding) | Sin scroll horizontal |

### 1.2 Mapa de saturación de las 10 tarjetas actuales

| # | Componente actual | Desktop (`top` / alto) | Móvil (`top` / alto) | ¿Above fold? | KPIs | Problemas observados en vivo (claro + oscuro) |
|---:|---|---:|---:|---|---:|---|
| 0 | `PlanScoreCard` (`src/components/views/financial-plan/components/PlanScoreCard.tsx`) | `179` / **`576 px`** | `74` / **`720 px`** | Sí (móvil recortada por nav/FAB) | `7` | Donut de `128 px` + 4 sub-tarjetas + **2 callouts morados con bombilla** (*Tu prioridad este mes* y *Siguiente paso*) consumen toda la primera pantalla. Mantiene chevron `Minimizar` y `X` (*Cerrar plan*) heredados de cuando vivía embebido en Presupuestos. |
| 1 | `SalarySpendingPlanCard` + `SalaryPlanSections` (`SalarySpendingPlanCard.tsx`, `SalaryPlanSections.tsx`) | `772` / **`1.026 px`** | `810` / **`1.334 px`** | Solo `128 px` cortados en desktop; invisible en móvil | **`45`** | **Tarjeta monolítica (38% de todas las cifras de la vista).** Mezcla 4 sub-productos distintos: ciclo salarial, ritmo seguro semanal, reparto 4 vías, lista completa de topes por categoría y footer de auto-sync. |
| 2 | `PlanDistributionCard` + `PlanIncomeEditor` (`PlanDistributionCard.tsx`, `PlanIncomeEditor.tsx`) | `1.813` / `490 px` | `2.160` / `503 px` | No | `19` | Entierra el botón **`Editar sueldo`** a `1.813 px` (desktop) / `2.160 px` (móvil) cuando el sueldo gobierna la Tarjeta 1 y todo el plan. Barras de ancho completo estiradas a `1.240 px`. |
| 3 | `PlanRecurringForecastCard` (`PlanInsightsSections.tsx`) | `2.319` / `392 px` | `2.679` / `376 px` | No | `6` | Duplica el monto pendiente de fijos ya mostrado en Card 1. Usa `bg-gray-50 dark:bg-gray-800/50` sin tokens semánticos (contraste débil en modo oscuro), omite `font-mono tabular-nums`, y capitaliza mal `"Diciembre De 2026"`. |
| 4 | `PlanAccountInsightsCard` (`PlanInsightsSections.tsx`) | `2.728` / `286 px` | `3.071` / `429 px` | No | `9` | **Entierra una alerta crítica real** (*Riesgo de liquidez en Bancolombia: Faltan `$ 57.414,94`*) en la 4.ª pantalla de desktop / 5.ª de móvil. Filas de `1.240 px` con ~1.000 px vacíos entre etiqueta y monto. |
| 5 | `PlanDetectedSubscriptionsCard` (`PlanInsightsSections.tsx`) | `3.029` / `345 px` | `3.516` / `421 px` | No | `4` | Diagnóstico exploratorio puro con la misma prominencia visual que el plan mensual. Mismo estiramiento extremo en `1440px` (`"KFC"` a la izquierda, monto a ~1.000 px a la derecha). |
| 6 | `PlanRecommendedActionsCard` (`PlanInsightsSections.tsx`) | `3.391` / `503 px` | `3.953` / `680 px` | No | `15` | Sus 3 bloques `salaryActions` (*Aparta 20%*, *Reserva 50%*, *Reserva 30%*) duplican exactamente los ideales de Card 2. Sus 3 botones `Usar sugerencia` miden **`34 px`** de alto en desktop (`< 44 px`). |
| 7 | `PlanSavingsProjectionCard` (`PlanProjectionAndHistory.tsx`) | `3.909` / `337 px` | `4.649` / `321 px` | No | `4` | 3 columnas de `$ 0` con contraste casi imperceptible en modo oscuro (`bg-gray-800/50`), sin `font-mono tabular-nums`, y fila inferior *Uso de tarjetas (`15% sano`)* redundante con Card 4. |
| 8 | `PlanMonthlyHistoryCard` (`PlanProjectionAndHistory.tsx`) | `4.263` / `303 px` | `4.986` / `287 px` | No | `8` | Introduce un **scroll anidado** (`max-h-56 overflow-y-auto`, trampa de scroll) dentro de una página ya larga. Además `+0%` (*Ago 26*) pinta una barra verde de ~35% por la fórmula `((savingsRate + 30) / 80) * 100`. |
| 9 | `FinancialPlanAI` (`FinancialPlanAI.tsx`) | `4.582` / `87 px` | `5.289` / `71 px` | No | `0` | Queda al final tras `4.500+ px`. Usa clases fuera del sistema (`text-purple-600`, `hover:bg-purple-50`) en lugar de `text-primary-on-surface` / `bg-primary/10`. |

### 1.3 Auditoría de controles interactivos y área táctil (`>= 44 px`)

| Control | Tarjeta | Rol / Etiqueta | Desktop `W×H` | Móvil `W×H` | ¿Incumple `< 44 px`? |
|---|---:|---|---:|---:|---|
| `Plan financiero Empeorando` | 0 | `button` (`aria-expanded`) | `1186×54` | `273×48` | No |
| `Cerrar plan` | 0 | `button` (`aria-label`) | `44×44` | `44×44` | No |
| `Ver plan del restante` | 1 | `button` (`aria-expanded`) | `150×44` | `150×44` | No |
| `Sincronizar presupuestos automáticamente` | 1 | `switch` | `44×44` | `44×44` | No |
| `Editar sueldo` | 2 | `button` | `94×44` | `94×44` | No |
| `Usar sugerencia` (×3 categorías) | 6 | `button` | **`116×34`** | `116×44` | **Sí en desktop (`34 px`)** |
| `Obtener consejos personalizados con IA` | 9 | `button` | `1238×45` | `325×45` | No |

### 1.4 Tabla de redundancias y fricciones de confianza detectadas

| Dato / Acción | Dónde se repite o contradice | Impacto en carga cognitiva / confianza | Resolución recomendada |
|---|---|---|---|
| **Metas 50 / 30 / 20 del sueldo** (`$ 1.866.790` / `$ 1.120.074` / `$ 746.716`) | Card 2 (`PlanDistributionCard`) y Card 6 (`salaryActions` de `PlanRecommendedActionsCard`) | Mismos 3 montos ideales mostrados dos veces en formatos distintos. | **Eliminar** el bloque estático `salaryActions` de `PlanRecommendedActionsCard` y dejar una sola fuente en `PlanDistributionCard`. |
| **Compromisos fijos pendientes** (`$ 1.008.091,99`) | Card 1 (*Fijos del mes* + *Ver plan del restante*) y Card 3 (*Por venir*) | El usuario lee el mismo número como "fijos del mes" y como "gastos programados por venir" en tarjetas separadas. | Mantener el total como métrica resumen en el Plan del mes y usar `PlanRecurringForecastCard` estrictamente como **calendario accionable de vencimientos** (sin repetir las 3 cajas resumen redundantes). |
| **Doble recomendación en el Hero** | Card 0: *Tu prioridad este mes* (arriba) y *Siguiente paso* (abajo) | Dos cajas con el mismo tinte violeta e icono `Lightbulb` dan consejos distintos (uno dice *Ajusta Educación*, el otro *recorta gastos no esenciales*). | **Fusionar en 1 sola prioridad principal** arriba; si existe un segundo foco (`nextStep`), mostrarlo como línea de contexto dentro del desglose del score. |
| **Uso de tarjetas de crédito (`15%`)** | Card 4 (*Tarjeta prioritaria: RappiCard · Uso del 15%*) y Card 7 (*Uso de tarjetas: 15% sano*) | Misma lectura repetida en dos pantallas distintas. | Conservar el detalle accionable en *Inteligencia por cuenta* y dejar *Proyección* enfocada en ahorro y fondo de emergencia. |
| **Topes por categoría vs Sugerencias de presupuesto** | Card 1 (*Topes sugeridos por categoría* + Auto-sync) y Card 6 (*Acciones recomendadas* → `Usar sugerencia`) | Dos motores de límites por categoría en extremos opuestos (`y=1.100 px` vs `y=3.600 px`). | **Co-ubicar** en la misma superficie operativa del mes, dejando clara la diferencia entre sincronización automática salarial y sugerencias puntuales a Presupuestos. |
| **Riesgo de liquidez inmediato** (`Faltan $ 57.414,94`) | Enterrado en Card 4 (`y=2.728 px`) | Es la alerta más urgente para evitar sobregiro en días, pero queda detrás de 3 pantallas. | Promover un **aviso compacto de 1 línea en Nivel 1** cuando `liquidityRisks.length > 0`, con salto directo al detalle por cuenta. |
| **Controles globales (`Editar sueldo`, `Minimizar`, `Cerrar plan`)** | `Editar sueldo` en Card 2 (`y=1.813 px`); `Minimizar` y `X` en Card 0 | Editar sueldo es una configuración global pero está escondida abajo; la `X` en Card 0 parece "descartar banner" cuando elimina la config. | Subir **`Editar sueldo`** al encabezado superior del plan. Mantener el botón de colapsar con `aria-expanded` discreto y etiquetar explícitamente el cierre del plan (preservando el `ConfirmDialog`). |
| **Deuda de tokens visuales y tipografía** | `PlanInsightsSections.tsx`, `PlanProjectionAndHistory.tsx`, `FinancialPlanAI.tsx` | Sub-paneles con `bg-gray-50 dark:bg-gray-800/50` casi invisibles sobre `--card` en modo oscuro; `text-purple-600` fuera de tokens; montos sin `font-mono tabular-nums`; precisión decimal inconsistente (`$ 630.804,8` vs `,86`). | Migrar a tokens semánticos (`bg-muted/50`, `border-border/60`, `text-foreground`, `text-primary-on-surface`), aplicar `font-mono tabular-nums` en todas las cifras y corregir capitalización (`Diciembre de 2026`). |
| **Solapamiento en móvil (`375×812`)** | Card 0 (*Siguiente paso*) | La barra inferior fija y el FAB morado del asistente IA tapan las líneas inferiores del Hero en móvil. | Compactar el Hero para que respire por encima del pliegue en `375×812` y respetar el padding inferior (`pb-24`) para el contenido final. |

### 1.5 Clasificación estricta de las 10 tarjetas (Jobs to be Done)

Cada tarjeta se asigna a **exactamente un nivel de prioridad**:

| Nivel JTBD | Pregunta mental del usuario | Tarjetas asignadas | Destino exacto |
|---|---|---|---|
| **Nivel 1 — Decisión inmediata del mes (*Above the fold*)** | *¿Cómo voy hoy, cuánto puedo gastar esta semana sin descuadrarme y qué requiere atención hoy?* | 1. `PlanScoreCard` *(recompuesto)*<br>2. Núcleo operativo de `SalarySpendingPlanCard` *(ritmo semanal/diario, cupo variable restante y salario restante)* | **Se mantienen arriba y se reordenan en un Hero asimétrico (`7fr / 5fr` en desktop).** La ancla tipográfica dominante pasa a ser el **Ritmo seguro de gasto / Cupo disponible del mes**, con el Score compacto (`64–72 px`) como contexto de salud, **1 sola acción prioritaria** y señal de 1 línea si existe riesgo de liquidez. |
| **Nivel 2 — Planificación y control mensual** | *¿Cómo reparto el mes, qué topes aplico a Presupuestos y qué pagos fijos vencen pronto?* | 3. Detalle de `SalarySpendingPlanCard` *(reparto 4 vías + topes por categoría + sync)*<br>4. `PlanDistributionCard` *(50/30/20 + `incomeInsight`)*<br>5. `PlanRecurringForecastCard` *(vencimientos del mes)*<br>6. `PlanRecommendedActionsCard` *(solo `recommendations`, eliminando `salaryActions`)* | **Se desacoplan del monolito, se eliminan redundancias y se organizan en layout de 2 columnas en desktop (`1440px`)** (ver Dirección A vs Dirección B). `PlanIncomeEditor` sube al encabezado global del plan. |
| **Nivel 3 — Diagnóstico profundo, histórico e IA (bajo demanda)** | *¿En qué cuenta se me escapa el dinero, qué cobros repetidos no agendé, cómo crece mi fondo y qué opina la IA?* | 7. `PlanAccountInsightsCard`<br>8. `PlanDetectedSubscriptionsCard`<br>9. `PlanSavingsProjectionCard`<br>10. `PlanMonthlyHistoryCard`<br>11. `FinancialPlanAI` | **Pasan a divulgación progresiva (pestañas dedicadas en Dirección A o acordeones con resumen de 1 línea en Dirección B).** Normalizados a tokens de `theme.css`, `font-mono tabular-nums`, sin scroll-trap en `Histórico` y con barra de `0%` corregida. |

---

## 2. Propuesta de Arquitectura de Información (2 direcciones)

### Dirección A (Recomendada) — Cockpit de decisión arriba + 3 pestañas internas por tarea

Combina una **franja ejecutiva compacta siempre visible** (Nivel 1, con una sola ancla tipográfica dominante) con **3 pestañas internas** (`Plan del mes` · `Diagnóstico` · `Proyección e IA`) que separan *operar el mes* de *diagnosticar hábitos* y *proyectar a futuro*.

#### Mapeo exacto de las 10 tarjetas en Dirección A

- **Siempre arriba (Cabecera + Hero Nivel 1):**
  - `PlanScoreCard` → **se compacta y se fusiona** en el panel derecho del Hero: anillo compacto (`68 px`), tendencia, **1 sola prioridad** (*Tu prioridad este mes*, eliminando la doble caja con *Siguiente paso*) y aviso de 1 línea si hay `liquidityRisks`. Sus 4 barras de desglose pasan a la pestaña *Diagnóstico*.
  - `SalarySpendingPlanCard` (parte superior) → **se promueve como ancla tipográfica dominante** en el panel izquierdo del Hero: *Ritmo seguro de gasto* (`$ 135.000/sem`, `~$ 19.000/día`, días restantes), *Cupo variable restante* con barra y *Restante de salario* con fecha esperada y pills de adelanto/prima.
  - `PlanIncomeEditor` → **se promueve al encabezado global** (junto al título y `Cerrar plan`), desplegándose inline debajo de la barra superior cuando el usuario pulsa `Editar sueldo`.
- **Pestaña 1 — `Plan del mes` (activa por defecto):**
  - `SalarySpendingPlanCard` (parte operativa) → **se mantiene en columna principal (`7fr`)**: *Cómo repartir tu mes* (4 bloques + `Ver plan del restante`), *Topes sugeridos por categoría* y footer de *Sincronizar presupuestos*.
  - `PlanRecurringForecastCard` → **pasa a columna lateral (`5fr`)** como lista de vencimientos (sin duplicar los 3 KPIs que ya resume el reparto).
  - `PlanRecommendedActionsCard` → **se depura y pasa a columna lateral (`5fr`)** debajo de vencimientos: se eliminan los 3 `salaryActions` duplicados y quedan solo las sugerencias accionables con botón `Usar sugerencia` (`min-h-11`).
- **Pestaña 2 — `Diagnóstico` (muestra contador discreto si hay riesgos de liquidez o suscripciones):**
  - `PlanDistributionCard` (50/30/20 + banner `incomeInsight`) + *Desglose del Score* (4 dimensiones + `nextStep`) → **columna izquierda (`6fr`)**.
  - `PlanAccountInsightsCard` + `PlanDetectedSubscriptionsCard` → **columna derecha (`6fr`)**.
- **Pestaña 3 — `Proyección e IA`:**
  - `PlanSavingsProjectionCard` (sin la fila repetida de uso de tarjetas) + `PlanMonthlyHistoryCard` (sin `max-h-56`, barra `0%` corregida) → **columna izquierda (`7fr`)**.
  - `FinancialPlanAI` (normalizado a tokens de marca, si `isGeminiConfigured() && hasConsent`) → **columna derecha (`5fr`)**.

#### Diagrama de layout — Dirección A (`1440px` y `375px`)

```text
DESKTOP 1440×900 (max-w-7xl, ~1.250 px totales en tab por defecto → ~1,4 pantallas)
┌──────────────────────────────────────────────────────────────────────────────────┐
│ Plan financiero · Empeorando          [Editar sueldo] [Minimizar ⌃] [Cerrar plan]│
│ (si showIncomeEditor → <PlanIncomeEditor /> inline aquí, visible desde cualquier)│
├──────────────────────────────────────────────┬───────────────────────────────────┤
│ HERO IZQ (7fr) — ANCLA DOMINANTE             │ HERO DER (5fr) — SALUD Y FOCO     │
│ Ritmo seguro de gasto    Líquido: $630.805   │ [Anillo 68px: 13/100 · Crítico]   │
│ $ 135.000 /sem  (~$ 19.000/día · 22 días)    │                                   │
│ Cupo variable: $ 425.560 de $ 1.374.488 69%  │ ● Tu prioridad este mes           │
│ ████████████████░░░░░                        │   Ajusta $ 595.466 en Educación   │
│ ──────────────────────────────────────────── │                                   │
│ Restante salario: $ 3.033.580 · 26 dic       │ ▲ Alerta: Bancolombia (-$57.415)  │
│ [Adelantos $700k] [Prima aparte $2,01M]      │   Ver en Diagnóstico →            │
├──────────────────────────────────────────────┴───────────────────────────────────┤
│ [ ● Plan del mes ]   [ Diagnóstico (5) ]   [ Proyección e IA ]    (role=tablist) │
├──────────────────────────────────────────────┬───────────────────────────────────┤
│ COL PRINCIPAL (7fr)                          │ COL LATERAL (5fr)                 │
│ Cómo repartir tu mes  [Ver plan restante ⌄]  │ Gastos programados del mes        │
│ [Fijos] [Variable] [Tarjetas] [Ahorro]       │ ▲ ICETEX · 5d vencidos  $235.472  │
│                                              │ ○ Claro · en 4 días     $113.101  │
│ Topes sugeridos por categoría                │ ○ SmartFit · en 6 días   $89.000  │
│ Alimentación ████████░░  $560k ($129k/sem)   │ +4 pagos más este mes             │
│ Compras      ██████████  $290k ($67k/sem)    ├───────────────────────────────────┤
│ Transporte   ███░░░░░░░  $240k ($55k/sem)    │ Sugerencias para Presupuestos     │
│ ──────────────────────────────────────────── │ Educación · $500k [Usar sugerencia]│
│ [Switch] Sincronizar auto   [Al día / Sync]  │ Otros · $180k     [Usar sugerencia]│
└──────────────────────────────────────────────┴───────────────────────────────────┘

MÓVIL 375×812 (1 columna lineal, ~1.800 px en tab por defecto → ~2,2 pantallas)
┌──────────────────────────────────┐
│ Plan financiero · Empeorando [⋯] │  ← Editar sueldo / Minimizar / Cerrar plan
├──────────────────────────────────┤
│ ANCLA: Ritmo seguro de gasto     │
│ $ 135.000 /sem (~$ 19.000/día)   │
│ Cupo: $ 425.560 / $ 1.374.488    │
│ Salario restante: $ 3.033.580    │
├──────────────────────────────────┤
│ [13/100 Crítico] Prioridad mes   │
│ ▲ Liquidez Bancolombia (-$57k) → │
├──────────────────────────────────┤
│ [Plan mes] [Diagnóst.] [Proy/IA] │  ← targets >= 44px
├──────────────────────────────────┤
│ Cómo repartir tu mes (2×2)       │
│ Topes sugeridos + Auto-sync      │
│ Gastos programados (top 3)       │
│ Sugerencias Presupuestos (44px)  │
└──────────────────────────────────┘
```

#### Pros, contras e impacto en pruebas (Dirección A)
- **Pros:** Reducción más drástica de carga cognitiva y scroll inicial (**−72% desktop**, **−66% móvil**); cada pestaña responde a un único *Job to be Done*; elimina el conflicto visual entre las metas teóricas 50/30/20 y el plan operativo semanal del salario; coherente con `TabNavigation` de MoneyTrack y `reference/product.md`.
- **Contras / Contrato de tests:** Como *Distribución mensual* y *Proyección de ahorro* viven en pestañas secundarias (no montadas en el render inicial), 3–4 pruebas en `src/__tests__/components/budgetsViewPlanActions.test.tsx` deberán hacer clic en la pestaña correspondiente antes de consultar esos textos (preservando el 100% de la lógica financiera y el comportamiento de `aria-expanded`, `Cerrar plan` y `hideBalances`).

---

### Dirección B — Resumen ejecutivo unificado + Bento asimétrico (Nivel 2) + 3 acordeones con resumen vivo (Nivel 3)

Mantiene todo el plan en una **única ruta vertical sin sub-pestañas**, aplicando jerarquía de 3 capas: Hero asimétrico arriba (Nivel 1), Bento 2 columnas abierto para control mensual (Nivel 2) y 3 acordeones nativos (`aria-expanded`) cerrados por defecto con *preview* numérico de 1 línea para Nivel 3.

#### Mapeo exacto de las 10 tarjetas en Dirección B

- **Nivel 1 (siempre abierto arriba):** Mismo Hero asimétrico `7fr / 5fr` que Dirección A (`SalarySpendingPlanCard` núcleo + `PlanScoreCard` compacto + 1 prioridad + aviso de liquidez) y `Editar sueldo` en la cabecera global.
- **Nivel 2 (abierto por defecto en Bento `7fr / 5fr`):**
  - Izquierda (`7fr`): Reparto mensual + Topes sugeridos por categoría + Sincronización automática.
  - Derecha (`5fr`): `PlanDistributionCard` (versión compacta 50/30/20) + `PlanRecurringForecastCard` (lista compacta) + `PlanRecommendedActionsCard` (solo sugerencias `Usar sugerencia`, sin `salaryActions`).
- **Nivel 3 (3 secciones colapsables cerradas por defecto con resumen de 1 línea):**
  1. `Diagnóstico por cuenta y suscripciones` *(preview: `1 riesgo de liquidez · 4 cobros repetidos`)* → `PlanAccountInsightsCard` + `PlanDetectedSubscriptionsCard` + desglose 4 dimensiones del Score.
  2. `Proyección de ahorro e histórico` *(preview: `Fondo: 0,1 meses · Prom: -$ 315.498/mes`)* → `PlanSavingsProjectionCard` + `PlanMonthlyHistoryCard`.
  3. `Consejos personalizados con IA` *(preview: `Analizar este mes con Gemini`)* → `FinancialPlanAI` (si está configurado).

#### Diagrama de layout — Dirección B (`1440px` y `375px`)

```text
DESKTOP 1440×900 (~1.800 px abiertos inicialmente → ~2,0 pantallas)
┌─────────────────────────────────────────────────────────────────────────┐
│ Cabecera global: Plan financiero   [Editar sueldo] [Minimizar] [Cerrar] │
├──────────────────────────────────────────┬──────────────────────────────┤
│ HERO IZQ (7fr): Ritmo semanal + Salario  │ HERO DER (5fr): Score + Foco │
├──────────────────────────────────────────┼──────────────────────────────┤
│ BENTO IZQ (7fr)                          │ BENTO DER (5fr)              │
│ Cómo repartir tu mes (4 bloques)         │ Distribución 50/30/20        │
│ Topes sugeridos por categoría            │ Gastos programados (top 3)   │
│ Auto-sync presupuestos                   │ Sugerencias (Usar sugerencia)│
├──────────────────────────────────────────┴──────────────────────────────┤
│ ▸ Diagnóstico por cuenta y suscripciones · 1 alerta · 4 repetidos       │
│ ▸ Proyección de ahorro e histórico       · Fondo 0,1 m · 7 meses        │
│ ▸ Consejos personalizados con IA         · Generar con Gemini           │
└──────────────────────────────────────────┴──────────────────────────────┘

MÓVIL 375×812 (~2.550 px abiertos inicialmente → ~3,1 pantallas)
Hero operativo → Score/Prioridad → Reparto/Topes/Sync → 50/30/20 →
Programados → Sugerencias → [3 acordeones colapsados con resumen]
```

### Comparativa y recomendación

| Criterio | Actual | Dirección A (Recomendada) | Dirección B |
|---|---:|---:|---:|
| Scroll inicial Desktop `1440×900` | `4.606 px` (`5,12×`) | **`~1.250 px` (`~1,4×`)** | `~1.800 px` (`~2,0×`) |
| Scroll inicial Móvil `375×812` | `5.395 px` (`6,64×`) | **`~1.800 px` (`~2,2×`)** | `~2.550 px` (`~3,1×`) |
| Tarjetas compitiendo en pantalla inicial | `10` | **`3–4` bloques jerarquizados** | `6` bloques + `3` barras colapsadas |
| Claridad mental en móvil (`375px`) | Baja | **Alta (1 tarea por pestaña)** | Media (Nivel 2 sigue sumando ~1.800 px) |
| Fricción para encontrar 50/30/20 | 3 pantallas de scroll | 1 clic (`Diagnóstico`) | Visible en el Bento |
| Impacto en tests existentes | — | Ajustar navegación de tab en 3–4 tests de `budgetsViewPlanActions.test.tsx` | Ajustar apertura de acordeón en 1 test (`1.176.470,5`) |

**Recomendación: Dirección A.** En móvil (`375×812`, contexto principal de uso frecuente según `PRODUCT.md`), la Dirección B deja todavía > 3 pantallas desplegadas porque combina el plan salarial con el 50/30/20 y los programados en la misma vista; la **Dirección A** corta el recorrido en ~70%, evita mezclar dos marcos mentales distintos (*topes semanales del salario* vs *regla histórica 50/30/20*) y respeta el lenguaje nativo de pestañas y baja carga cognitiva de MoneyTrack (*"The Confident Ledger"*).

---

## 3. Referencias de Mobbin

Sorry, the Mobbin MCP isn't working right now: the tool refused the request because Mobbin MCP requires a paid plan (`https://mobbin.com/pricing`). Siguiendo las reglas de uso, no se reintentó ni se fabricaron referencias de aplicaciones de memoria. Todas las decisiones de diseño se fundamentan en evidencia medida en vivo sobre MoneyTrack, `PRODUCT.md`, `DESIGN.md` y las guías de producto y carga cognitiva de `impeccable` (`reference/product.md`), `design-taste-frontend` y `redesign-existing-projects`.

---

## 4. Plan de ejecución quirúrgico (pendiente de confirmación)

Cumple estrictamente `eslint.config.mjs` Nivel 2 (`<= 350` SLOC, `max-lines-per-function <= 120`, `complexity <= 15`, `max-depth <= 4`, `max-params <= 4`, `0 any`), CSS-first con tokens de `app/styles/theme.css`, sin alterar fórmulas en `useFinancialPlan` ni `salarySpendingPlan`.

### Lote 1 — Cabecera global, Hero ejecutivo (Nivel 1) y contenedor de arquitectura
- **Archivos:**
  - `src/components/views/financial-plan/FinancialPlanView.tsx`: cabecera global con `Editar sueldo` / `Minimizar` / `Cerrar plan`, Hero asimétrico y navegación por pestañas (Dirección A) o acordeones (Dirección B).
  - `src/components/views/financial-plan/components/PlanHeroSummary.tsx` *(nuevo)*: Hero asimétrico `7fr / 5fr` (ancla dominante de ritmo semanal + salario restante a la izquierda; anillo compacto del Score + 1 prioridad + señal de 1 línea de liquidez a la derecha).
  - `src/components/views/financial-plan/components/PlanScoreCard.tsx`: extraer/exportar `ScoreBreakdownCard` limpia para Nivel 2/3 y eliminar la duplicidad *Tu prioridad* vs *Siguiente paso*.
  - `src/components/views/financial-plan/PlanSkeleton.tsx`: alinear el esqueleto a la nueva silueta del Hero.
  - `eslint.config.mjs`: registrar cualquier archivo `.tsx` nuevo en `STRICT_MODULAR_TSX_FILES`.

### Lote 2 — Desacople operativo (Nivel 2), limpieza de redundancias y targets `>= 44 px`
- **Archivos:**
  - `src/components/views/financial-plan/components/SalarySpendingPlanCard.tsx` y `SalaryPlanSections.tsx`: separar el bloque operativo (*Reparto + Topes + Auto-sync*) del Hero, preservando `isTightMonth`, `isPaydayOverdue`, switch `min-h-11 min-w-11` y etiquetas con `< 7 días`.
  - `src/components/views/financial-plan/components/PlanDistributionCard.tsx`: retirar `Editar sueldo` duplicado (ya vive en cabecera global); conservar `incomeInsight` con target `>= 44 px`.
  - `src/components/views/financial-plan/components/PlanInsightsSections.tsx`: eliminar `salaryActions` duplicados de `PlanRecommendedActionsCard`, subir `Usar sugerencia` a `min-h-11`, migrar `bg-gray-50 dark:bg-gray-800/50` y `text-gray-*` a tokens semánticos (`bg-muted/50`, `text-foreground`, `border-border/60`), añadir `font-mono tabular-nums`, corregir `"Diciembre De 2026"` y compactar `PlanRecurringForecastCard`.
  - `src/components/views/financial-plan/hooks/financialPlanViewHelpers.ts` y `useFinancialPlanViewState.ts`: limpiar `salaryActions` si deja de usarse y añadir estado de pestaña/sección activa.

### Lote 3 — Nivel 3 (Proyección, Histórico e IA), pruebas y verificación en Chrome
- **Archivos:**
  - `src/components/views/financial-plan/components/PlanProjectionAndHistory.tsx`: migrar a tokens semánticos para contraste AA en modo oscuro, añadir `font-mono tabular-nums`, quitar fila redundante de uso de tarjetas, eliminar scroll anidado `max-h-56` y corregir barra de `0%` en `PlanMonthlyHistoryCard`.
  - `src/components/views/financial-plan/components/FinancialPlanAI.tsx`: migrar `purple-600`/`purple-50` a `text-primary-on-surface` / `bg-primary/10` y asegurar `min-h-11` en recarga.
  - `src/__tests__/components/budgetsViewPlanActions.test.tsx` y `src/__tests__/components/salaryPlanEdgeCases.test.tsx`: actualizar navegación de pestañas/acordeones y ampliar cobertura para `hideBalances`, `isTightMonth`, navegación por teclado y targets `>= 44 px`.

### Criterios de verificación obligatorios al cierre
1. **Pruebas y estáticos:**
   - `npx vitest run src/__tests__/components/salaryPlanEdgeCases.test.tsx src/__tests__/components/budgetsViewPlanActions.test.tsx src/__tests__/hooks/useFinancialPlan.test.ts src/__tests__/utils/salarySpendingPlan.test.ts`
   - `npm run lint`
   - `npx tsc --noEmit`
2. **Validación medible en Chrome (`1440×900` y `375×812`, claro y oscuro):**
   - `main.scrollHeight` inicial `<= 1.500 px` (`<= 1,7×`) en desktop y `<= 2.200 px` (`<= 2,7×`) en móvil (Dirección A).
   - Ancla operativa visible *above the fold* sin solapamiento con bottom nav ni FAB de IA.
   - `0` botones o switches `< 44 px` en desktop y móvil.
   - `0` errores de consola, contraste WCAG 2.1 AA en claro y oscuro, navegación por teclado (`ArrowLeft`/`ArrowRight` en tabs o `Enter`/`Space` en acordeones) y soporte completo de `hideBalances`.
