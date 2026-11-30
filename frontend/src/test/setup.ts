import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';

import { reiniciarSessaoParaTestes } from '@/auth/sessao';

beforeEach(() => {
  // "Hoje" fixo: 27/11/2026 às 10h (só o Date; os timers continuam reais).
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 10, 27, 10, 0) });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  reiniciarSessaoParaTestes();
  localStorage.clear();
  sessionStorage.clear();
});
