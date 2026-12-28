import { txt } from '../ui/lang.ts';
import { ASHARA, OASIS, desertLand, making, salt } from './desertLand.ts';
import { fbm, lerp, smooth, vnoise } from './landform.ts';
import { course, isle, land, strip, type Realm } from './realm.ts';

/** Every place here is made up. The open sea lies to the west and south-west. */
export const desert: Realm = {
  region: {
    id: 'desert', name: txt('Desert coast'), blurb: txt('Dunes that run down into the sea, a gorge of red rock, and an oasis behind it all.'), seabed: -45, rough: 1.1, shape: desertLand, quay: [7.5, 260], sun: [24, 4, 12.3],
    islands: [
      land('Tamesh', 1120, -2780, 420, 9), land('Singing Dunes', -3950, -3350, 1100, 62), land('Halfmoon', -3320, -2850, 380, 12), land('Ashara', OASIS.x, OASIS.z - 330, 520, 6), land('Red Tables', 3150, -2500, 900, 240), land('Redgate', 4215, -1890, 260, 14), land('White Pan', 4650, 2150, 900, 1), land('Nacre', 4420, 3420, 420, 8), land('Long Spit', 2190, 3480, 300, 3), land('Heron Spit', 3250, 4830, 300, 3), land('Kessim', -3330, 2300, 420, 120), land('Palm Cay', -900, 3400, 240, 3), land('Turtle Bank', 600, 4060, 240, 3),
      isle('The Needle', 1630, -1737, 16, 9, 1.1, 0.5, 0), isle('The Thimble', 1570, -1803, 16, 8, 1.1, 0.2, 0), isle('The Camels', -2050, -1720, 62, 17, 2.1, 0.35, 0), isle('Anvil Rock', 1850, 1420, 62, 24, 1.3, 1.1, 0), isle('Little Kessim', -2560, 3120, 95, 30, 1.4, 0.6, 0), isle('Tern Rock', -4550, -250, 55, 9, 1.5, 0.2, 0),
    ],
    harbours: [['Tamesh', 'Tamesh', 3.2], ['Halfmoon Landing', 'Halfmoon', 3.1], ['Redgate', 'Redgate', 3.54], ['Nacre', 'Nacre', 4.3], ['Kessim', 'Kessim', 1.25]],
    lights: [['Anvil Light', 'Anvil Rock', 4.6, 10], ['Camels Light', 'The Camels', 3.1, 8], ['Kessim Light', 'Little Kessim', 2.6, 12], ['Tern Rock Light', 'Tern Rock', 4.7, 5], ['Turtle Bank Light', 'Turtle Bank', 3.1, 1.3]],
  },
  stead: 'caribbean', bank: 45,
  ways: { iala: 'A', fairways: [
    { name: 'Redgate Entrance', pts: [[1480, -260, 100, 13], [2050, -350, 85, 12], [2420, -450, 70, 11]] },
    { name: 'The Gorge', pts: [[2420, -450, 70, 11], [2800, -640, 50, 9.5], [3250, -560, 42, 9.3], [3650, -820, 46, 9.3], [3980, -1230, 55, 9.3]], to: 'Redgate', quiet: true },
    { name: 'Nacre Pass', pts: [[700, 4850, 130, 14], [1350, 4640, 110, 13], [1950, 4370, 80, 11], [2470, 4170, 62, 9.5], [2980, 4020, 60, 9], [3500, 3830, 60, 9]], to: 'Nacre' },
    { name: 'Cay Passage', pts: [[-420, 4850, 120, 14], [-330, 4200, 95, 12], [-90, 3560, 80, 11], [-60, 2950, 90, 12], [60, 1560, 120, 14]] },
    { name: 'Tamesh', pts: [[720, -1480, 100, 13], [980, -1960, 75, 10]], to: 'Tamesh' },
    { name: 'Halfmoon', pts: [[-2750, -1500, 100, 13], [-3200, -2060, 75, 10]], to: 'Halfmoon Landing' },
    { name: 'Kessim', pts: [[-2300, 1750, 100, 14]], to: 'Kessim', quiet: true },
  ], cardinals: [['south', -2050, -1560], ['west', 1690, 1420], ['west', -4730, -250]] },
  broad: (x, z) => fbm(x, z, 900, 671, 2),
  // Coral has grown up along the edges of the deep, bank behind bank.
  bed: (x, z, s, h, c, open, big) => {
    const q = 0.9 * big + 0.4 * vnoise(x / 240, z / 240, 673) + 0.5 * smooth(480, 40, c) - 0.3 - 1.6 * (1 - open) - 0.9 * smooth(1700, 900, z), k = smooth(-0.1, 0.12, q);
    return k > 0 ? Math.max(h, lerp(Math.min(h, -12), -Math.min(1.5 + 0.8 * vnoise(x / 55, z / 55, 675), 0.5 + 0.03 * s), k)) : h;
  },
  strips: [strip('Ashara', ASHARA.x, ASHARA.z, 75, 6.5, 0.002, -1), strip('White Pan', 4350, 2250, 100, 1.5, 0, 1)], course: course(-1500, -300, 88),
  traffic: {
    lanes: {
      coast: [[-13500, -900], [-6200, -1300], [-3500, -1250], [-1200, -900], [500, -900], 'Tamesh'],
      gorge: [[-9500, 1900], [-5300, 900], [-1500, 500], [600, -100], 'Redgate Entrance'],
      south: [[-900, 13500], [-600, 6000], 'Cay Passage', [100, 700], [-500, -700], [-2900, -1500], [-5600, -1700], [-13500, -2600]],
      outer: [[-7000, -13500], [-6300, -3500], [-6200, 0], [-6500, 3500], [-7400, 13500]],
    }, ships: [['coaster', 0.5, ['outer']], ['feeder', 0.5, ['outer']], ['yacht', 0.5, ['south']]],
  },
  weathers: ['sandstorm'], cycle: ['fair', 'light', 'fair', 'fresh', 'fair', 'sandstorm', 'light', 'fair', 'fresh', 'fair'], dry: 1.25,
  // The land heats up through the morning and draws the air in from the sea until the sun is low.
  breeze: (h) => 0.58 + 0.68 * smooth(8.5, 15, h) * smooth(21.5, 17.5, h),
  waters: [], yellow: {
    'Tamesh': [[1079, -2248], [1129, -2241], [1012, -2302]],
    'Halfmoon Landing': [[-3316, -2509], [-3388, -2556], [-3366, -2507]],
    'Redgate': [[4116, -1681], [4160, -1657], [4071, -1754]],
    'Nacre': [[3988, 3598], [4004, 3646], [3968, 3552]],
    'Kessim': [[-2899, 2167], [-2910, 2118], [-2924, 2249]],
  },
  cover: ({ x, z, h, slope }) => {
    const m = making(x, z), o = Math.hypot(x - OASIS.x, z - OASIS.z), green = smooth(OASIS.green, OASIS.green * 0.7, o);
    return { kind: m < -0.35 ? 'rock' : green > 0.4 && slope < 0.3 ? 'grass' : salt(x, z) > 0.5 || h < 2.4 && slope < 0.22 ? 'beach' : 'scrub', wood: 0 };
  },
};
