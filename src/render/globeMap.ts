/** How the pictures of the landscapes on the globe are to be read; tools/bake/globe.ts writes them, planet.ts shows them. */
/** Half the width of a picture in half widths of its region: a rim for the coasts past the edge of the chart. */
export const REACH = 1.36;
/** Height in metres as 0..1, finer near the sea, which is at 0.25. The shader has the same sum turned round. */
export const encode = (h: number) => (h < 0 ? 0.25 * (1 - Math.sqrt(Math.min(1, -h / 80))) : 0.25 + 0.75 * Math.sqrt(Math.min(1, h / 1400)));
