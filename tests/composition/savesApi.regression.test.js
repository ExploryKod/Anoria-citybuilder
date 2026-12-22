import { jest } from '@jest/globals';
import { ServerUnreachable, lastReachability, whoAmI } from '../../src/composition/savesApi.js';

const store = () => {
  const held = new Map();
  return { getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, String(value)), removeItem: (key) => held.delete(key) };
};

describe('a site with no server behind nginx', () => {
  beforeEach(() => {
    globalThis.sessionStorage = store();
    globalThis.localStorage = store();
  });

  it('takes the web page nginx answers as an absent server, not as a refusal to show the player', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    globalThis.fetch = async () => new Response('<html><h1>404 Not Found</h1></html>', { status: 404, headers: { 'content-type': 'text/html' } });

    await expect(whoAmI()).rejects.toThrow(ServerUnreachable);
    expect(lastReachability()).toBe(false);
    warn.mockRestore();
  });
});
