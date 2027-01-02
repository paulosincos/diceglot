// A reporter of `node --test` that gives how many tests each file has, as JSON. `scripts/coverage.mjs` reads it.
import { basename } from 'node:path';

export default async function* countTests(events) {
  const counts = {};
  for await (const { type, data } of events) {
    // A skipped test is a test too, as in the count of Node.
    if ((type === 'test:pass' || type === 'test:fail') && data.file && data.details?.type !== 'suite') counts[basename(data.file)] = (counts[basename(data.file)] ?? 0) + 1;
  }
  yield JSON.stringify(counts);
}
