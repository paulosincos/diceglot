// The time limit of a roll in the Worker.
//
// Safeguard S37 (docs/safeguards.md): a roll runs in a Web Worker and has 3 seconds. A roll that takes
// longer is stopped by terminating the Worker, which is the only way to stop a loop of the engine
// that does not give control back, and a new Worker is made for the next roll.

/** How long a roll may take, in milliseconds. The page passes this, and no other number, to `withTimeout`. */
export const ROLL_TIMEOUT_MS = 3000;

/** The part of a `Worker` that `withTimeout` uses, so a test can give it a made-up one. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  terminate(): void;
  addEventListener(type: 'message', listener: (event: { data: unknown }) => void): void;
  addEventListener(type: 'error', listener: (event: { message?: string }) => void): void;
}

/** What `withTimeout` gives back for each request. */
export type Timed<Response> =
  | { kind: 'response'; response: Response }
  | { kind: 'timeout' }
  | { kind: 'crashed'; message: string };

/**
 * Makes a function that sends a request to a Worker and waits `ms` for the answer. `start` makes the Worker, and
 * is called again after a timeout or a crash, when the old one was terminated. Requests wait for each other, so the
 * time of one never includes the wait for another.
 *
 * The Worker answers each request with `{ id, response }`; `id` is the number the request was sent with.
 */
export function withTimeout<Request, Response>(
  start: () => WorkerLike,
  ms: number,
): (request: Request) => Promise<Timed<Response>> {
  let worker: WorkerLike | null = null;
  // What waits for the answer of the Worker that is alive, if anything.
  let waiting = null as { id: number; settle: (answer: Timed<Response>) => void } | null;
  let counter = 0;
  let tail: Promise<unknown> = Promise.resolve();

  const make = (): WorkerLike => {
    const made = start();
    // One pair of listeners for the life of the Worker. Answers of a Worker that was terminated are ignored.
    made.addEventListener('message', (event) => {
      const data = event.data as { id?: number; response?: Response };
      const pending = waiting;
      if (worker === made && pending && pending.id === data.id) pending.settle({ kind: 'response', response: data.response as Response });
    });
    made.addEventListener('error', (event) => {
      if (worker === made) waiting?.settle({ kind: 'crashed', message: event.message ?? 'The worker failed.' });
    });
    return made;
  };

  const run = (request: Request): Promise<Timed<Response>> =>
    new Promise((resolve) => {
      const current = (worker ??= make());
      const id = ++counter;
      const timer = setTimeout(() => settle({ kind: 'timeout' }), ms);
      const settle = (answer: Timed<Response>): void => {
        clearTimeout(timer);
        waiting = null;
        // After a timeout or a crash the Worker is ended, and a new one is made at once, ready for the next request.
        if (answer.kind !== 'response') {
          current.terminate();
          worker = make();
        }
        resolve(answer);
      };
      waiting = { id, settle };
      current.postMessage({ id, request });
    });

  return (request) => {
    const result = tail.then(() => run(request));
    tail = result.catch(() => undefined);
    return result;
  };
}
