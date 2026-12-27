/** What stands on the land where somebody flies low. Only the pictures know, because they plant and build; without them nothing stands anywhere. */
export interface Standing { /** Height of its top above the sea, metres. */ top: number; kind: 'tree' | 'house' }
export const standing: { look: ((x: number, z: number) => Standing | null) | null } = { look: null };
