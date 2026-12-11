/** The part of the `zipcodes` package (US zip code table) this app uses. */
declare module "zipcodes" {
  export type ZipCode = { zip: string; latitude: number; longitude: number; city: string; state: string; country: string };
  export function lookup(zip: string | number): ZipCode | undefined;
  const zipcodes: { lookup: typeof lookup };
  export default zipcodes;
}
