import { describe, expect, test } from 'bun:test';
import { hashPassword, timingSafeEqual, verifyPassword } from '../apps/platform/api/src/lib/auth';

describe('password hashing', () => {
  test('a hash verifies its own password and nothing else', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored).toMatch(/^pbkdf2\$100000\$[0-9a-f]{32}\$[0-9a-f]{64}$/);
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(await verifyPassword('correct horse battery stapl', stored)).toBe(false);
  });

  test('the same password hashes differently each time (random salt)', async () => {
    expect(await hashPassword('pw')).not.toBe(await hashPassword('pw'));
  });

  test('an unknown scheme never verifies', async () => {
    expect(await verifyPassword('pw', 'plain$pw')).toBe(false);
  });
});

describe('timingSafeEqual', () => {
  test('compares by content and length', () => {
    expect(timingSafeEqual('abc', 'abc')).toBe(true);
    expect(timingSafeEqual('abc', 'abd')).toBe(false);
    expect(timingSafeEqual('abc', 'abcd')).toBe(false);
  });

  test('two empty strings are not a match', () => {
    expect(timingSafeEqual('', '')).toBe(false);
  });
});
