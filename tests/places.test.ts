import { readFileSync } from 'node:fs';
import { geoArea, geoContains } from 'd3-geo';
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson';
import { expect, test } from 'vitest';
import type { Position } from '../src/data/types';
import { placeName, type Place } from '../src/data/places';

test('uses the closest country boundary within 50 km, then the marine area', () => {
  const area = (name: string, left: number, bottom: number, right: number, top: number): Place => ({
    type: 'Feature', properties: { name },
    geometry: { type: 'Polygon', coordinates: [[[left, bottom], [left, top], [right, top], [right, bottom], [left, bottom]]] },
  });
  const mainland = area('Mainland', 170, -5, 179.8, 5);
  const island = area('Island', -178, -0.5, -177.9, 0.5);
  const sea = area('Sea', -180, -4, -170, 4);
  expect(placeName([175, 0], [island, mainland], [sea])).toBe('Mainland');
  expect(placeName([-179.9, 0], [island, mainland], [sea])).toBe('Near Mainland');
  expect(placeName([-179, 0], [island, mainland], [sea])).toBe('Sea');
});

test('bundled Natural Earth polygons identify a sea and preserve polar ring winding', () => {
  const marine: FeatureCollection<Polygon | MultiPolygon, { name: string }> =
    JSON.parse(readFileSync('src/data/marine.geojson', 'utf8'));
  const places: [Position, string][] = [
    [[-140, -22], 'South Pacific Ocean'],
    [[-37, 26], 'North Atlantic Ocean'],
    [[88, 15], 'Bay of Bengal'],
    [[123, 17], 'Philippine Sea'],
    [[30, 72], 'Barents Sea'],
    [[0, -65], 'Southern Ocean'],
  ];
  expect(marine.features.every((area) => geoArea(area) < 2 * Math.PI)).toBe(true);
  for (const [point, name] of places) {
    expect(marine.features.find((area) => geoContains(area, point))?.properties.name).toBe(name);
  }
});
