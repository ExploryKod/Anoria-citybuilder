import { afterEach, beforeEach, expect, test } from '@jest/globals';
import db from '../../src/core/persistence/dexie/db.js';
import { describeLoseMode, getPregameLoseMode, initGameLoseMode, isLoseMode, setPregameLoseMode, useEnvLoseModeForTests, useLoseModeForTests } from '../../src/config/loseMode.js';

beforeEach(async () => {
  localStorage.clear();
  await db.gameSettings.clear();
  useLoseModeForTests(null);
  useEnvLoseModeForTests('false');
});
afterEach(() => useEnvLoseModeForTests(null));

test('the player chooses before the game whether it can be lost; the game keeps it once created', async () => {
  expect(getPregameLoseMode()).toBe(false);
  expect(() => isLoseMode()).toThrow('not loaded');

  await setPregameLoseMode(true);
  await initGameLoseMode();
  expect(isLoseMode()).toBe(true);
  expect(await describeLoseMode()).toEqual({ enabled: true, frozen: true });
  await expect(setPregameLoseMode(false)).rejects.toThrow('frozen');

  // The choice of the device is gone, the game's stays.
  localStorage.clear();
  useLoseModeForTests(null);
  await initGameLoseMode();
  expect(isLoseMode()).toBe(true);
});

test('a missing default is refused', () => {
  useEnvLoseModeForTests(null);
  expect(() => getPregameLoseMode()).toThrow('VITE_IS_LOSE_MODE');
});
