import { geoArea } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, GeometryObject, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry } from 'geojson';
import { CELLS, type Grid } from '../globe/grid';
import type { Position, RegistryData } from './types';
import { placeName, type Place } from './places';

declare const __DATA_VERSION__: string;

export const dataAsset = (path: string) => {
  const url = import.meta.env.BASE_URL + 'data/' + path.replace(/^\/?(?:data\/)?/, '');
  return __DATA_VERSION__ ? `${url}?v=${__DATA_VERSION__}` : url;
};

async function response(path: string, cache: RequestCache = 'default') {
  const value = await fetch(dataAsset(path), { cache });
  if (!value.ok) throw new Error(`Could not load ${path} (HTTP ${value.status}).`);
  return value;
}

async function json<T>(path: string, cache?: RequestCache): Promise<T> {
  return (await response(path, cache)).json();
}

async function inflate(path: string, cache: RequestCache) {
  const bytes = await (await response(path, cache)).arrayBuffer();
  const signature = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  // Some static servers announce .gz files as HTTP gzip, which fetch already decodes.
  if (signature[0] !== 0x1f || signature[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export function loadRegistry(cache?: RequestCache) {
  return json<RegistryData>('registry.json', cache);
}

function loadGridBytes(cache: RequestCache) {
  return Promise.all([inflate('coverage.u32.gz', cache), inflate('land.u8.gz', cache)] as const);
}

async function checkedGrid({ coverage: metadata }: RegistryData, [coverageBytes, landBytes]: Awaited<ReturnType<typeof loadGridBytes>>) {
  if (!metadata || coverageBytes.byteLength !== CELLS * 4 || landBytes.byteLength !== CELLS) return null;
  const subtle = globalThis.crypto?.subtle;
  if (subtle && typeof metadata === 'object') {
    const hashes = await Promise.all([coverageBytes, landBytes].map(async (bytes) => {
      const hash = await subtle.digest('SHA-256', bytes);
      return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
    }));
    if (hashes[0] !== metadata.grid_raw_sha256 || hashes[1] !== metadata.land_raw_sha256) return null;
  }
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const coverage = new Uint32Array(coverageBytes);
  if (!littleEndian) {
    const view = new DataView(coverageBytes);
    for (let i = 0; i < coverage.length; i++) coverage[i] = view.getUint32(i * 4, true);
  }
  return { coverage, land: new Uint8Array(landBytes) };
}

export async function loadCoverage(registry: RegistryData): Promise<{ registry: RegistryData; grid: Grid }> {
  const grid = await checkedGrid(registry, await loadGridBytes('default'));
  if (grid) return { registry, grid };

  const [fresh, bytes] = await Promise.all([loadRegistry('reload'), loadGridBytes('reload')]);
  const freshGrid = await checkedGrid(fresh, bytes);
  if (!freshGrid) throw new Error('Coverage data does not match the registry.');
  return { registry: fresh, grid: freshGrid };
}

type Shape = Feature<Geometry> | FeatureCollection<Geometry>;
interface Places { countries: Place[]; marine: Place[] }
type World = Topology<Record<string, GeometryObject<GeoJsonProperties>>>;
interface Coasts { coarse: Shape; fine: Shape }

function shape(world: World, name: string): Shape {
  return feature(world, world.objects[name]);
}

export async function loadCoasts(): Promise<Coasts> {
  const coarseWorld = await json<World>('land.topo.json');
  const names = Object.keys(coarseWorld.objects);
  const first = names.find((name) => name.includes('110')) ?? names[0];
  const fine = names.find((name) => name.includes('50'));
  const coarse = shape(coarseWorld, first);
  return { coarse, fine: fine ? shape(coarseWorld, fine) : coarse };
}

let placeData: Promise<Places> | undefined;
function loadPlaces(): Promise<Places> {
  return placeData ??= Promise.all([
    json<World>('countries.topo.json'),
    json<FeatureCollection<Place['geometry'], Place['properties']>>('marine.geojson'),
  ]).then(([countries, marine]) => ({
    countries: (feature(countries, countries.objects.countries as GeometryCollection).features as Place[]),
    marine: marine.features.map((item) => ({ item, area: geoArea(item) }))
      .sort((a, b) => (b.item.properties.rank ?? 0) - (a.item.properties.rank ?? 0) || a.area - b.area)
      .map(({ item }) => item),
  })).catch((error) => {
    placeData = undefined;
    throw error;
  });
}

export async function placeAt(point: Position): Promise<string | null> {
  const places = await loadPlaces();
  return placeName(point, places.countries, places.marine);
}

export async function loadSites(path: string): Promise<Position[]> {
  const value = await json<Position[] | { type: string; features?: Feature<Geometry>[]; points?: Position[] }>(path);
  const points = Array.isArray(value) ? value : value.points ?? value.features?.flatMap(({ geometry }) =>
    geometry.type === 'Point' ? [geometry.coordinates as Position] : []) ?? [];
  return points.slice(0, 50_000).filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
}

export type { Coasts, Shape };
