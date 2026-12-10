// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc, Timestamp, updateDoc } from 'firebase/firestore';
import { afterAll, afterEach, beforeAll, describe, it } from 'vitest';

const PROJECT_ID = 'demo-moneytrack';
const OWNER_ID = 'owner';
const OTHER_ID = 'stranger';

let testEnv: RulesTestEnvironment;

const planConfigRef = (actorId: string, ownerId = OWNER_ID) =>
  doc(
    testEnv.authenticatedContext(actorId).firestore(),
    'users',
    ownerId,
    'settings',
    'planConfig',
  );

const describeWithFirestoreEmulator = process.env.FIRESTORE_EMULATOR_HOST
  ? describe
  : describe.skip;

describeWithFirestoreEmulator('settings/planConfig rules contract (SPEC-9)', () => {
  beforeAll(async () => {
    testEnv = await initializeTestEnvironment({
      projectId: PROJECT_ID,
      firestore: {
        rules: readFileSync(resolve(process.cwd(), 'firestore.rules'), 'utf8'),
      },
    });
  });

  afterEach(async () => {
    await testEnv.clearFirestore();
  });

  afterAll(async () => {
    await testEnv.cleanup();
  });

  it('permite guardar configuración básica y campos opcionales válidos (autoSyncBudgets + payday)', async () => {
    await assertSucceeds(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
      }),
    );

    await assertSucceeds(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        autoSyncBudgets: true,
        payday: 26,
      }),
    );
  });

  it('rechaza autoSyncBudgets no booleano', async () => {
    await assertFails(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        autoSyncBudgets: 'si',
      }),
    );
  });

  it('rechaza payday fuera de 1..31 o decimal', async () => {
    await assertFails(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        payday: 0,
      }),
    );
    await assertFails(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        payday: 32,
      }),
    );
    await assertFails(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        payday: 15.5,
      }),
    );
  });

  it('rechaza campos desconocidos y escritura de terceros', async () => {
    await assertFails(
      setDoc(planConfigRef(OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
        extraField: true,
      }),
    );
    await assertFails(
      setDoc(planConfigRef(OTHER_ID, OWNER_ID), {
        startMonth: '2026-06',
        declaredIncome: 3_733_580,
      }),
    );
  });

  it('M4: rechaza startMonth con meses fuera de 01..12 (2026-00, 2026-13, 2026-99)', async () => {
    for (const invalidMonth of ['2026-00', '2026-13', '2026-99']) {
      await assertFails(
        setDoc(planConfigRef(OWNER_ID), {
          startMonth: invalidMonth,
          declaredIncome: 3_733_580,
        }),
      );
    }
  });

  it('M4: endurece budgets allow update exigiendo categoría acotada, monthlyLimit válido e isActive booleano', async () => {
    const budgetRef = doc(
      testEnv.authenticatedContext(OWNER_ID).firestore(),
      'users',
      OWNER_ID,
      'budgets',
      'cat_alimentacion_1',
    );

    await assertSucceeds(
      setDoc(budgetRef, {
        category: 'Alimentación',
        monthlyLimit: 500_000,
        isActive: true,
        createdAt: Timestamp.now(),
      }),
    );

    await assertSucceeds(
      updateDoc(budgetRef, { monthlyLimit: 650_000, isActive: false }),
    );

    await assertFails(updateDoc(budgetRef, { monthlyLimit: 0 }));
    await assertFails(updateDoc(budgetRef, { monthlyLimit: -100 }));
    await assertFails(updateDoc(budgetRef, { monthlyLimit: 1_000_000_001 }));
    await assertFails(updateDoc(budgetRef, { category: 'x'.repeat(101) }));
    await assertFails(updateDoc(budgetRef, { isActive: 'true' }));
  });
});
