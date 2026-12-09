'use client';

/**
 * FinanceContext — Contexto de datos financieros derivados
 *
 * ARQUITECTURA:
 * FirestoreProvider (datos crudos + CRUD Firestore)
 *   └── FinanceProvider (datos derivados vía ExternalStore)
 *         └── Vistas (consumen vía useFinance() o selectores de dominio)
 */

import React, { createContext, useContext, useLayoutEffect, useRef } from 'react';
import { createStore, useStoreSelector, type ExternalStore } from './financeStore';
import type { FinanceContextValue, RecurringStats } from './finance/financeContextTypes';
import { useFinanceValue } from './finance/useFinanceValue';

export type { FinanceContextValue, RecurringStats };

const FinanceStoreContext = createContext<ExternalStore<FinanceContextValue> | null>(null);

interface FinanceProviderProps {
  userId: string | null;
  children: React.ReactNode;
}

export function FinanceProvider({ userId, children }: FinanceProviderProps) {
  const value = useFinanceValue(userId);
  const storeRef = useRef<ExternalStore<FinanceContextValue> | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createStore(value);
  }
  const store = storeRef.current;
  useLayoutEffect(() => {
    store.setSnapshot(value);
  }, [value, store]);

  return (
    <FinanceStoreContext.Provider value={store}>
      {children}
    </FinanceStoreContext.Provider>
  );
}

export function useFinanceStore(): ExternalStore<FinanceContextValue> {
  const store = useContext(FinanceStoreContext);
  if (!store) {
    throw new Error('useFinance debe usarse dentro de un <FinanceProvider>');
  }
  return store;
}

const identitySelector = (s: FinanceContextValue): FinanceContextValue => s;

export function useFinance(): FinanceContextValue {
  return useStoreSelector(useFinanceStore(), identitySelector, Object.is);
}
