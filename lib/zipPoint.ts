/**
 * Where a US zip code is, for distances between zips. The point is the middle
 * of the zip's area, so a distance between two zips is good to a mile or two,
 * not door to door.
 *
 * Server only: the zip table is a few megabytes.
 */
import zipcodes from "zipcodes";

export type Point = [lat: number, lng: number];

/** Three decimals is about 100 yards, far finer than a zip's middle is worth. */
const round = (n: number) => Math.round(n * 1000) / 1000;

export function zipPoint(zip: string): Point | null {
  if (!/^\d{5}$/.test(zip)) return null;
  const z = zipcodes.lookup(zip);
  if (!z || !Number.isFinite(z.latitude) || !Number.isFinite(z.longitude)) return null;
  return [round(z.latitude), round(z.longitude)];
}
