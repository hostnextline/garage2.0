// The scrub's third layer, loaded ONCE per function instance (contract §12, errata 13): the street names of the region
// (data/region-streets.ts, built from OpenStreetMap by ops/generateurs/rues/build.mjs, © les contributeurs d'OpenStreetMap,
// ODbL) put in scrub.ts' memory when this module is first imported (handler.ts imports it first, so nothing is ever
// scrubbed without it). Public names only: no person, no number. `regionLoad` says how many names and how long it took
// (fix3: about 16 900 names). Owner: E1.
import { REGION_STREETS } from './data/region-streets.ts';
import { setRegionStreets } from './scrub.ts';

const t0 = performance.now();
const names = setRegionStreets(REGION_STREETS);
/** what the load did: names kept, milliseconds */
export const regionLoad: { names: number; ms: number } = { names, ms: Math.round((performance.now() - t0) * 10) / 10 };
