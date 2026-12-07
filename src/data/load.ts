import { geoArea, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, GeometryObject, Topology } from 'topojson-specification';
import type { Feature, FeatureCollection, GeoJsonProperties, Geometry, MultiPolygon, Polygon } from 'geojson';
import { CELLS, type Grid } from '../globe/grid';
import type { Position, RegistryData } from './types';

export const asset = (path: string) => import.meta.env.BASE_URL + path.replace(/^\/+/, '');
export const dataAsset = (path: string) => asset('data/' + path.replace(/^data\//, ''));

async function response(path: string) {
  const value = await fetch(dataAsset(path));
  if (!value.ok) throw new Error(`Could not load ${path} (HTTP ${value.status}).`);
  return value;
}

async function json<T>(path: string): Promise<T> {
  return (await response(path)).json();
}

async function inflate(path: string) {
  const bytes = await (await response(path)).arrayBuffer();
  const signature = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  // Some static servers announce .gz files as HTTP gzip, which fetch already decodes.
  if (signature[0] !== 0x1f || signature[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).arrayBuffer();
}

export function loadRegistry() {
  return json<RegistryData>('registry.json');
}

export async function loadGrid(): Promise<Grid> {
  const [coverageBytes, landBytes] = await Promise.all([inflate('coverage.u32.gz'), inflate('land.u8.gz')]);
  if (coverageBytes.byteLength !== CELLS * 4 || landBytes.byteLength !== CELLS) {
    throw new Error('The coverage grid has the wrong dimensions.');
  }
  const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;
  const coverage = new Uint32Array(coverageBytes);
  if (!littleEndian) {
    const view = new DataView(coverageBytes);
    for (let i = 0; i < coverage.length; i++) coverage[i] = view.getUint32(i * 4, true);
  }
  return { coverage, land: new Uint8Array(landBytes) };
}

type Shape = Feature<Geometry> | FeatureCollection<Geometry>;
type Place = Feature<Polygon | MultiPolygon, { name: string; rank?: number }>;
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

export async function loadFineCoast(): Promise<Shape> {
  const land = await json<World>('land-50m.topo.json');
  return shape(land, 'land');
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
  return places.countries.find((area) => geoContains(area, point))?.properties.name
    ?? places.marine.find((area) => geoContains(area, point))?.properties.name
    ?? null;
}

export async function loadSites(path: string): Promise<Position[]> {
  const value = await json<Position[] | { type: string; features?: Feature<Geometry>[]; points?: Position[] }>(path);
  const points = Array.isArray(value) ? value : value.points ?? value.features?.flatMap(({ geometry }) =>
    geometry.type === 'Point' ? [geometry.coordinates as Position] : []) ?? [];
  return points.slice(0, 50_000).filter((point) => Number.isFinite(point[0]) && Number.isFinite(point[1]));
}

export type { Coasts, Shape };
