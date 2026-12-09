// @vitest-environment node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';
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
});
