import { randomInt } from 'node:crypto';

const CODE_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// Código legible con el mismo formato que los mocks: ORD-7KQ2M9XA, TRK-8F3KD02LQZ.
export const generateCode = (prefix, length) =>
  `${prefix}-${Array.from({ length }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('')}`;
