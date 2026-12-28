import type { SwimmerKind } from './swimmers.ts';

export interface WhaleKind { kind: SwimmerKind; odds: number; depth: number; v: number; /** Blowhole from the nose; height and width of the blow, forward lean. */ hole: number; blow: [number, number, number]; fluke: boolean; breach: number; breaths: [number, number]; gap: number }
export const HUMP: WhaleKind = { kind: 'humpback', odds: 1, depth: 15, v: 2.1, hole: 0.17, blow: [3.4, 1.5, 0], fluke: true, breach: 0.5, breaths: [3, 5], gap: 9 };
export const MINKE: WhaleKind = { kind: 'minke', odds: 1, depth: 13, v: 2.9, hole: 0.15, blow: [1.5, 0.4, 0], fluke: false, breach: 0.12, breaths: [3, 5], gap: 7 };
