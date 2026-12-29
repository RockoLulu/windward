import { each } from './realms.ts';
import type { RegionId } from './world.ts';

/** Ships by what they do. None of them is a real ship. */
export type ShipKind = 'feeder' | 'coaster' | 'ropax' | 'express' | 'island' | 'carferry' | 'yacht' | 'work' | 'dhow' | 'fisher';
export interface ShipSpec {
  loa: number; beam: number; draft: number;
  /** Height of the bulk that takes the wind, metres. */
  air: number;
  /** Knots at sea; in narrow water and off harbours they go slower. */
  kn: number;
  /** Height of the waves it makes at that speed, metres. */
  wash: number;
  /** Notes of the horn, Hz: the longer the ship the deeper. */
  horn: number[];
  /** How many looks there are. */
  looks: number;
}
/** Metres from an anchor to the middle of the ship that lies to it. */
export const swing = (loa: number) => loa * 0.5 + 45;
export const SHIPS: Record<ShipKind, ShipSpec> = {
  feeder: { loa: 148, beam: 23, draft: 8, air: 27, kn: 15, wash: 0.3, horn: [98, 124], looks: 3 },
  coaster: { loa: 88, beam: 13, draft: 5.2, air: 12, kn: 11, wash: 0.2, horn: [131, 165], looks: 3 },
  ropax: { loa: 172, beam: 27, draft: 6.3, air: 30, kn: 18, wash: 0.36, horn: [87, 110, 131], looks: 2 },
  express: { loa: 122, beam: 19, draft: 4.9, air: 22, kn: 15, wash: 0.3, horn: [110, 139, 165], looks: 2 },
  island: { loa: 38, beam: 8.4, draft: 2.6, air: 9, kn: 13, wash: 0.24, horn: [233, 294], looks: 2 },
  carferry: { loa: 66, beam: 14, draft: 3.4, air: 13, kn: 12, wash: 0.18, horn: [165, 208], looks: 2 },
  yacht: { loa: 62, beam: 11, draft: 3.4, air: 15, kn: 13, wash: 0.28, horn: [196, 247, 294], looks: 3 },
  work: { loa: 13.5, beam: 4.5, draft: 1.7, air: 4, kn: 8.5, wash: 0.13, horn: [311], looks: 3 },
  // Wooden boats under a lateen sail; against the wind they furl it and start the engine.
  dhow: { loa: 25, beam: 6.8, draft: 2.3, air: 12, kn: 7.5, wash: 0.13, horn: [262], looks: 3 },
  fisher: { loa: 11.5, beam: 3.1, draft: 1, air: 6, kn: 5.5, wash: 0.06, horn: [392], looks: 3 },
};

/** Points [x, z, half width of the water used] or the name of a waterway from sea to harbour, with a minus from harbour to sea. */
export type Way = (string | [x: number, z: number, half?: number])[];
export interface Plan {
  /** Tracks from horizon to horizon; ships use them both ways and keep to starboard. */
  lanes: Record<string, Way>;
  /** Kind, ships an hour, and the lanes they take in turn. */
  ships: [kind: ShipKind, perHour: number, lanes: string[]][];
  /** Ferries to and fro between two landings of their own. A landing is so many metres along the shore from a harbour's quay, to the left seen from the sea. */
  shuttles?: { kind: ShipKind; from: [harbour: string, along: number]; to: [harbour: string, along: number]; via: Way }[];
  /** Riding to an anchor. */
  anchored?: [kind: ShipKind, x: number, z: number][];
}

/** Which ships sail where, and how often. A region without an entry has none. */
export const TRAFFIC: Partial<Record<RegionId, Plan>> = {
  sweden: {
    lanes: {
      east: [[12500, 900], [6200, 0], 'Fyrskärsleden', [300, -250], [-600, 500], '-Sista Skärsleden', [-5900, 1750], [-12500, 2600]],
      north: [[400, -12500], [-150, -5900], 'Norra leden', [-350, -500], [150, 700], '-Utöleden', [-500, 5900], [-300, 12500]],
      sound: [[1200, -9500], [1500, -5900], 'Norrösundet', [560, -700], [900, 300], '-Rödkobbsleden', [2300, 5850], [2600, 9500]],
      outer: [[8200, -13500], [6300, -4200], [6200, 0], [6500, 4200], [8400, 13500]],
    },
    ships: [['feeder', 0.5, ['east', 'outer']], ['ropax', 1, ['outer', 'east']], ['coaster', 1, ['north', 'east', 'outer']], ['island', 4, ['sound', 'east', 'north']], ['yacht', 0.5, ['sound', 'east']], ['work', 3, ['sound', 'north', 'east']]],
  },
  norway: {
    lanes: {
      sound: [[-13500, 600], [-7000, 300], [-5300, 350], [-4300, 420], [-3500, 1000, 110], [-2500, 940, 95], [-1700, 1010, 110], [-700, 500], [600, -500], [1400, -1200], [2500, -1250, 200], [3400, -1060, 140], [3900, -1080, 140], [4250, -1370, 130], [4700, -1720, 130], [5200, -1730, 130], [6000, -1580, 130], [6500, -1630, 130], [13500, -1700]],
      north: [[-13500, -900], [-7000, -1300], [-5200, -1900], [-4000, -2060, 180], [-3400, -2310, 140], [-2900, -2620, 130], [-1800, -2890, 130], [-900, -2830, 80], [-160, -2790, 80], [60, -2300, 110], [-40, -1400], [-500, 100], [-1100, 850, 150], [-1700, 1010, 110], [-2500, 940, 95], [-3500, 1000, 110], [-4300, 420], [-5300, 350], [-7000, 300], [-13500, 600]],
    },
    ships: [['express', 1, ['sound', 'north']], ['coaster', 1.5, ['north', 'sound']], ['yacht', 0.5, ['north', 'sound']], ['work', 4, ['sound', 'north']]],
    shuttles: [{ kind: 'carferry', from: ['Storøy Brygge', -130], to: ['Nesvik', 130], via: [[-800, -800], [900, -350]] }],
  },
  denmark: {
    lanes: {
      east: [[5500, -13500], [4500, -7000], [3700, -5350], 'Klintø Rende', [900, -300], [900, 300], '-Stenrev Dyb', [1300, 5500], [800, 6200], [500, 12500]],
      west: [[-600, 12500], [-900, 6300], [-1500, 5600], 'Rågeø Løb', [-300, 300], [600, -400], '-Klintø Rende', [3700, -5350], [4500, -7000], [5500, -13500]],
      flats: [[-2400, -9500], [-2350, -6200], [-2150, -5500], 'Halmø Løb', [400, -500], [700, 400], '-Stenrev Dyb', [1300, 5500], [800, 6200], [500, 9500]],
    },
    ships: [['ropax', 0.5, ['east']], ['coaster', 2, ['east', 'west']], ['yacht', 0.5, ['east', 'west']], ['work', 4, ['flats', 'west', 'east']]],
  },
  caribbean: {
    lanes: {
      north: [[-13500, -6500], [-6200, -5400], [-3000, -5000], [-2200, -4760, 110], [-1300, -4290, 70], [0, -4250, 60], [900, -4300, 70], [1700, -4560, 100], [2300, -5000], [3000, -5900], [4500, -6900], [13500, -8500]],
      outer: [[7500, -13500], [6500, -3500], [6400, 0], [6900, 3000], [7600, 13500]],
      loaf: [[-9500, -6300], [-5500, -5000], [-3500, -4850], 'Sugar Loaf Channel', [200, -400], [900, 500], '-Candela Passage', [1900, 5700], [2100, 9500]],
      reef: [[9500, 1100], [5900, 800], 'Booby Passage', [700, 100], [100, 700], 'The Cut', [700, 5000], [1000, 9500]],
    },
    ships: [['feeder', 1.5, ['outer', 'north']], ['coaster', 1, ['north', 'outer']], ['yacht', 3, ['loaf', 'reef']], ['island', 2, ['reef', 'loaf']], ['work', 3, ['loaf', 'reef']]],
    anchored: [['yacht', 1250, -1050], ['yacht', -1250, -950]],
  },
  mediterranean: {
    lanes: {
      coast: [[-13500, -900], [-6200, -1150], [-2600, -1050], [-900, -950], [900, -1050], [2500, -1350], [3500, -1500, 160], [4300, -1620, 150], [5200, -1750], [6300, -2400], [13500, -3600]],
      south: [[-5000, 13500], [-3200, 6600], [-900, 4700], [-600, 3000], [-100, 1300], [600, -100], [1500, -1000], [2500, -1350], [3500, -1500, 160], [4300, -1620, 150], [5200, -1750], [6300, -2400], [13500, -3600]],
      isles: [[-9500, -1900], [-5800, -1300], [-2400, -700], [-700, 600], [900, 2400], [2300, 2900], [4300, 2300], [5600, 1400], [9500, 900]],
    },
    ships: [['feeder', 1.5, ['coast', 'south']], ['ropax', 1, ['south', 'coast']], ['yacht', 3, ['isles', 'coast']], ['island', 1.5, ['isles', 'south']], ['coaster', 1, ['coast']], ['work', 3, ['isles']]],
    anchored: [['yacht', 650, -1700], ['yacht', 2350, 500], ['yacht', 2830, -2020]],
  },
  ...each('traffic'),
};
