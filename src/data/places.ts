import { geoContains } from 'd3-geo';
import type { Feature, MultiPolygon, Polygon, Position as Coordinate } from 'geojson';
import { radians } from '../globe/grid';
import type { Position } from './types';

export type Place = Feature<Polygon | MultiPolygon, { name: string; rank?: number }>;
type Vector = [number, number, number];

function unitVector([longitude, latitude]: Coordinate): Vector {
  const lon = longitude * radians, lat = latitude * radians;
  return [Math.cos(lat) * Math.cos(lon), Math.cos(lat) * Math.sin(lon), Math.sin(lat)];
}

const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vector, b: Vector): Vector => [
  a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0],
];

function nearestCountry(point: Position, countries: Place[]) {
  const direction = unitVector(point);
  let best = Math.cos(50 / 6371);
  let nearest: string | null = null;
  for (const { geometry, properties } of countries) {
    const rings = geometry.type === 'Polygon' ? geometry.coordinates : geometry.coordinates.flat();
    for (const ring of rings) {
      let start = unitVector(ring[0]);
      for (const vertex of ring.slice(1)) {
        const end = unitVector(vertex);
        const normal = cross(start, end);
        let alignment = Math.max(dot(direction, start), dot(direction, end));
        // Use the great-circle projection when it falls inside the boundary segment.
        if (dot(direction, cross(normal, start)) > 0 && dot(direction, cross(end, normal)) > 0) {
          const normalComponent = dot(direction, normal) / Math.hypot(...normal);
          alignment = Math.max(alignment, Math.sqrt(Math.max(0, 1 - normalComponent ** 2)));
        }
        if (alignment >= best) {
          best = alignment;
          nearest = properties.name;
        }
        start = end;
      }
    }
  }
  return nearest;
}

export function placeName(point: Position, countries: Place[], marine: Place[]) {
  const country = countries.find((area) => geoContains(area, point));
  if (country) return country.properties.name;
  const nearby = nearestCountry(point, countries);
  if (nearby) return `Near ${nearby}`;
  return marine.find((area) => geoContains(area, point))?.properties.name ?? null;
}
