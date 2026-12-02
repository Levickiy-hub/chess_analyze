import { createHash } from 'node:crypto';

export function username(value) {
  const name = String(value ?? '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9_-]{2,50}$/.test(name))
    throw new Error('Username: от 2 до 50 латинских букв, цифр, _ или -.');
  return name;
}

export const digest = (text) => createHash('sha256').update(text).digest('hex');
