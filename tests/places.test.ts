import { readFileSync } from 'node:fs';
import { geoArea, geoContains } from 'd3-geo';
import type { FeatureCollection, Polygon, MultiPolygon } from 'geojson';
import { expect, test } from 'vitest';
import type { Position } from '../src/data/types';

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
