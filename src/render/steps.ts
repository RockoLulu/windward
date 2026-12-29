/** Work that can stop and go on: it yields every few milliseconds, or whenever something is done. */
export type Steps = Generator<void, void, void>;
export const finish = (s: Steps) => { while (!s.next().done); };
/** Go on for so many milliseconds; true when done. */
export function work(s: Steps, ms: number): boolean { const end = performance.now() + ms; do if (s.next().done) return true; while (performance.now() < end); return false; }
