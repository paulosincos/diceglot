/**
 * The time limit of a roll in the playground (`playground/src/timeout.ts`), with a Worker that is made up.
 *
 * Safeguard S37 (docs/safeguards.md): a roll has 3 seconds in a Worker, and a roll that takes longer is stopped
 * (the Worker is terminated and a new one is made).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { ROLL_TIMEOUT_MS, withTimeout } from '../playground/src/timeout.ts';
import type { WorkerLike } from '../playground/src/timeout.ts';

/** A Worker that answers each request with `reply(request)`, or never when `reply` is `null`. */
class FakeWorker implements WorkerLike {
  terminated = false;
  readonly posted: unknown[] = [];
  private onMessage: ((event: { data: unknown }) => void)[] = [];
  private onError: ((event: { message?: string }) => void)[] = [];
  private readonly reply: ((request: unknown) => unknown) | null;
  constructor(reply: ((request: unknown) => unknown) | null) {
    this.reply = reply;
  }
  postMessage(message: unknown): void {
    this.posted.push(message);
    if (!this.reply || this.terminated) return;
    const { id, request } = message as { id: number; request: unknown };
    const response = this.reply(request);
    setImmediate(() => this.onMessage.forEach((listener) => listener({ data: { id, response } })));
  }
  terminate(): void {
    this.terminated = true;
  }
  addEventListener(type: 'message' | 'error', listener: (event: never) => void): void {
    if (type === 'message') this.onMessage.push(listener as (event: { data: unknown }) => void);
    else this.onError.push(listener as (event: { message?: string }) => void);
  }
  /** Gives an answer by hand, as a Worker that is late would. */
  deliver(id: number, response: unknown): void {
    this.onMessage.forEach((listener) => listener({ data: { id, response } }));
  }
  crash(message: string): void {
    this.onError.forEach((listener) => listener({ message }));
  }
}

test('a Worker that answers in time gives its response, and the same Worker is kept', async () => {
  const made: FakeWorker[] = [];
  const roll = withTimeout<string, string>(() => made[made.push(new FakeWorker((request) => `got ${String(request)}`)) - 1], 1000);
  assert.deepEqual(await roll('a'), { kind: 'response', response: 'got a' });
  assert.deepEqual(await roll('b'), { kind: 'response', response: 'got b' });
  assert.equal(made.length, 1);
  assert.equal(made[0].terminated, false);
});

test('a Worker that never answers is terminated at the time limit, and another one is made', async () => {
  const made: FakeWorker[] = [];
  const roll = withTimeout<string, string>(
    () => made[made.push(new FakeWorker(made.length === 0 ? null : (request) => `got ${String(request)}`)) - 1],
    30,
  );
  const started = Date.now();
  assert.deepEqual(await roll('slow'), { kind: 'timeout' });
  assert.ok(Date.now() - started >= 25, 'it waited for the time limit');
  assert.equal(made[0].terminated, true);
  assert.equal(made.length, 2, 'a new Worker was made');
  assert.deepEqual(await roll('next'), { kind: 'response', response: 'got next' });
  assert.equal(made.length, 2);
});

test('a Worker that fails is terminated and replaced, and the message is kept', async () => {
  const made: FakeWorker[] = [];
  const roll = withTimeout<string, string>(() => made[made.push(new FakeWorker(null)) - 1], 1000);
  const pending = roll('x');
  await new Promise((resolve) => setImmediate(resolve));
  made[0].crash('boom');
  assert.deepEqual(await pending, { kind: 'crashed', message: 'boom' });
  assert.equal(made[0].terminated, true);
  assert.equal(made.length, 2);
});

test('requests wait for each other, so the time of one does not include the wait for another', async () => {
  const made: FakeWorker[] = [];
  const roll = withTimeout<number, number>(() => made[made.push(new FakeWorker((request) => (request as number) * 2)) - 1], 1000);
  const answers = await Promise.all([roll(1), roll(2), roll(3)]);
  assert.deepEqual(answers.map((a) => (a.kind === 'response' ? a.response : null)), [2, 4, 6]);
  assert.deepEqual(made[0].posted.map((m) => (m as { id: number }).id), [1, 2, 3]);
});

test('an answer for an old request is ignored', async () => {
  const made: FakeWorker[] = [];
  const roll = withTimeout<string, string>(() => made[made.push(new FakeWorker(null)) - 1], 20);
  assert.deepEqual(await roll('a'), { kind: 'timeout' });
  // The first Worker was terminated, so a late answer from it must not settle the next request.
  const next = roll('b');
  made[0].deliver(2, 'late');
  assert.deepEqual(await next, { kind: 'timeout' });
  // An answer with the wrong id, from the Worker that is alive, is ignored too.
  const third = roll('c');
  made[2].deliver(99, 'wrong');
  assert.deepEqual(await third, { kind: 'timeout' });
});

test('Safeguard S37: the time limit is 3 seconds, and the page passes that constant and no other number', () => {
  assert.equal(ROLL_TIMEOUT_MS, 3000);
  const main = readFileSync(new URL('../playground/src/main.ts', import.meta.url), 'utf8');
  const calls = [...main.matchAll(/withTimeout\b[^(]*\(([\s\S]*?)\n\);/g)];
  assert.equal(calls.length, 1, 'main.ts calls withTimeout once');
  assert.match(calls[0][1], /,\s*ROLL_TIMEOUT_MS,?\s*$/);
  assert.doesNotMatch(calls[0][1], /\b\d{3,}\b/, 'no other number of milliseconds');
});
