# remediate-salary-plan-and-modularization-audit

Especificación dirigida por contrato (SDD / OpenSpec) para remediar los **16 hallazgos** (4 Altos, 6 Medios, 3 Bajos y 3 Sugerencias arquitectónicas/de verificación) detectados en la auditoría técnica independiente sobre la rama `feat/salary-plan-and-sdd-modularization` (PR #96, commits `91565cb` y `be4203a` respecto a `main` en `d637d87`).

## Artefactos del cambio

- `audit.md` — Catálogo completo y trazable de los 16 hallazgos con evidencia de código, causa raíz, condición de reproducción e impacto.
- `proposal.md` — Problema de confianza/usabilidad, alcance, capacidades nuevas y no-objetivos explícitos.
- `design.md` — Decisiones técnicas (`D1`–`D12`), invariantes, cumplimiento con `PRODUCT.md`/`DESIGN.md`/ESLint Nivel 2 (`<= 350` SLOC) y estrategia de despliegue seguro (`firestore.rules` antes de cliente).
- `specs/salary-plan-and-budget-sync/spec.md` — Requisitos y escenarios verificables para **H1, H3, M1, M2, M3**.
- `specs/context-stability-and-module-integrity/spec.md` — Requisitos y escenarios verificables para **H2, M5, B1, B2, S1, S2**.
- `specs/security-privacy-and-rules-hardening/spec.md` — Requisitos y escenarios verificables para **H4, M4**.
- `specs/design-system-accessibility-and-hygiene/spec.md` — Requisitos y escenarios verificables para **M6, B3, S3**.
- `tasks.md` — Plan de ejecución test-first dividido en 7 bloques verificables de forma independiente.

## Matriz de trazabilidad de bugs

| ID | Severidad | Categoría | Origen | Capacidad / Spec | Tareas |
| --- | --- | --- | --- | --- | --- |
| **H1** | Alta | Bug | PR #96 (Ola 0 / Ola 4) | `salary-plan-and-budget-sync` | Task 1.1–1.3 |
| **H2** | Alta | Regresión / Rendimiento | PR #96 (Olas 3–4) + pre-existente | `context-stability-and-module-integrity` | Task 2.1–2.5 |
| **H3** | Alta | Bug / Concurrencia | PR #96 (Ola 0) | `salary-plan-and-budget-sync` | Task 1.4–1.6 |
| **H4** | Alta | Seguridad / Privacidad | Pre-existente (arrastrado Olas 1/4) | `security-privacy-and-rules-hardening` | Task 3.1–3.4 |
| **M1** | Media | Bug | PR #96 (Ola 2) | `salary-plan-and-budget-sync` | Task 4.1 |
| **M2** | Media | Bug | PR #96 (Ola 0) | `salary-plan-and-budget-sync` | Task 4.2–4.4 |
| **M3** | Media | Bug | PR #96 (Ola 0) | `salary-plan-and-budget-sync` | Task 4.5–4.7 |
| **M4** | Media | Seguridad | PR #96 (Ola 0) + pre-existente | `security-privacy-and-rules-hardening` | Task 3.5–3.9 |
| **M5** | Media | Bug / Mantenibilidad | Pre-existente + PR #96 (Ola 4) | `context-stability-and-module-integrity` | Task 5.1–5.4 |
| **M6** | Media | UI-A11y | PR #96 (Olas 0–2) + pre-existente | `design-system-accessibility-and-hygiene` | Task 5.5–5.9 |
| **B1** | Baja | Rendimiento | PR #96 (Olas 1–2) | `context-stability-and-module-integrity` | Task 6.1 |
| **B2** | Baja | Mantenibilidad / Rendimiento | Pre-existente (arrastrado Olas 1/2/4) | `context-stability-and-module-integrity` | Task 6.2–6.6 |
| **B3** | Baja | Mantenibilidad | Pre-existente + PR #96 | `design-system-accessibility-and-hygiene` | Task 6.7–6.9 |
| **S1** | Sugerencia | Arquitectura | PR #96 (Ola 3) | `context-stability-and-module-integrity` | Task 6.10 |
| **S2** | Sugerencia | Arquitectura / Bug menor | Pre-existente (Ola 4) | `context-stability-and-module-integrity` | Task 6.11 |
| **S3** | Sugerencia | Testing / Build | Pre-existente + PR #96 | `design-system-accessibility-and-hygiene` | Task 7.1–7.5 |
