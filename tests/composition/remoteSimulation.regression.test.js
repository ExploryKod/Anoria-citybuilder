import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { createRemoteSimulation } from '../../src/composition/remoteSimulation.js';

/** A server whose first connection dies when the day is asked. */
function fakeServer() {
  const received = [];
  let connections = 0;
  class FakeSocket {
    constructor() {
      this.number = (connections += 1);
      queueMicrotask(() => this.onopen());
    }

    send(text) {
      const { type } = JSON.parse(text);
      received.push(`${this.number}:${type}`);
      if (type === 'advance' && this.number === 1) return queueMicrotask(() => this.onclose());
      const reply = { resume: { type: 'ready', version: 1, limits: { messageBytes: 1024 } },open: { type: 'snapshot', turn: 4 }, advance: { type: 'diff', turn: 5 } }[type];
      return queueMicrotask(() => this.onmessage({ data: JSON.stringify(reply) }));
    }

    close() {}
  }
  return { FakeSocket, received };
}

describe('the days computed by the server', () => {
  const realSocket = globalThis.WebSocket;
  afterEach(() => {
    jest.useRealTimers();
    globalThis.WebSocket = realSocket;
  });

  it('reconnects after a lost connection, sends the game again and writes the day once', async () => {
    jest.useFakeTimers({ doNotFake: ['performance', 'queueMicrotask'] });
    const { FakeSocket, received } = fakeServer();
    globalThis.WebSocket = FakeSocket;
    const applyDay = jest.fn();
    const onLost = jest.fn();
    const remote = createRemoteSimulation({
      url: 'ws://test',
      session: { load: () => ({ pseudo: 'demo' }) },
      readGame: async () => ({ hamletId: 'h' }),
      watch: { changed: () => false, reset: () => {}, applying: (work) => work() },
      applyDay,
      onLost,
      onSize: () => {},
    });

    const played = remote.advance({ turn: 5, hamletId: 'h', opensMonth: false });
    await jest.runAllTimersAsync();

    expect((await played).day.turn).toBe(5);
    expect(received).toEqual(['1:resume', '1:open', '1:advance', '2:resume', '2:open', '2:advance']);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(applyDay).toHaveBeenCalledTimes(1);
  });
});
