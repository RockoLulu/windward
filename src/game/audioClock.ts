/** Last time the clock of a context was seen to move: its value and the wall time (ms) of that. */
export interface ClockMark { t: number; at: number }

/** A context that reports "running" but whose clock stands still makes no sound (iOS after a call, a lock or a microphone change). */
export function clockStuck(mark: ClockMark, t: number, now: number, limit = 400): { mark: ClockMark; stuck: boolean } {
  if (t !== mark.t) return { mark: { t, at: now }, stuck: false };
  return { mark, stuck: now - mark.at > limit };
}
