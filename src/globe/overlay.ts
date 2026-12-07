import { geoDistance, geoEquirectangular, geoGraticule, geoOrthographic, geoPath } from 'd3-geo';
import type { GeoPermissibleObjects, GeoProjection } from 'd3-geo';
import { runsWatch, type Position, type Watch } from '../data/types';
import type { Coasts } from '../data/load';
import type { View } from '../state';
import type { Frame } from './renderer';
import { radians, SINGLE, wrap } from './grid';

export interface Pin { city: string; point: Position; watches: Watch[] }
export interface HitPin extends Pin { x: number; y: number; radius: number }
export interface SitePoints { positions: Position[]; vectors: Float32Array }
export const HQ_COLOR = '#7fe6bc';
const graticule = geoGraticule().step([30, 30]).stepMajor([30, 30])();
const earth: GeoPermissibleObjects = { type: 'Sphere' };

export function projectionFor(frame: Frame, view: View, flat: boolean): GeoProjection {
  const projection = flat
    ? geoEquirectangular().rotate([-view.center[0], 0]).center([0, view.center[1]])
    : geoOrthographic().rotate([-view.center[0], -view.center[1]]).clipAngle(90);
  return projection.translate([frame.width / 2, frame.height / 2]).scale(frame.radius).precision(flat ? 1 : 0.45);
}

export function pick(frame: Frame, view: View, flat: boolean, x: number, y: number): Position | null {
  if (!flat && Math.hypot(x - frame.width / 2, y - frame.height / 2) > frame.radius) return null;
  if (flat && Math.abs((y - frame.height / 2) / frame.radius / radians - view.center[1]) > 90) return null;
  const point = projectionFor(frame, view, flat).invert?.([x, y]);
  return point?.every(Number.isFinite) ? point : null;
}

export function pinsFor(watches: Watch[]): Pin[] {
  const pins = new Map<string, Pin>();
  for (const watch of watches) {
    for (const operator of watch.operators) {
      const hq = operator.hq;
      if (!hq || !runsWatch(operator)) continue;
      const key = `${hq.city}, ${hq.country}`;
      const pin = pins.get(key) ?? { city: hq.city, point: [hq.lon, hq.lat], watches: [] };
      if (!pin.watches.includes(watch)) pin.watches.push(watch);
      pins.set(key, pin);
    }
  }
  return [...pins.values()];
}

export function prepareSites(positions: Position[]): SitePoints {
  const vectors = new Float32Array(positions.length * 3);
  for (let i = 0; i < positions.length; i++) {
    const [lon, lat] = positions[i];
    const cosLat = Math.cos(lat * radians);
    vectors[i * 3] = cosLat * Math.cos(lon * radians);
    vectors[i * 3 + 1] = cosLat * Math.sin(lon * radians);
    vectors[i * 3 + 2] = Math.sin(lat * radians);
  }
  return { positions, vectors };
}

export function overlay(
  context: CanvasRenderingContext2D, frame: Frame, view: View, flat: boolean, moving: boolean,
  coasts: Coasts | null, pins: Pin[], sites: SitePoints[], soloCells: Position[], arc: [Position, Position] | null,
): HitPin[] {
  const projection = projectionFor(frame, view, flat);
  const path = geoPath(projection, context);
  const stroke = (shape: GeoPermissibleObjects, color: string, width: number) => {
    context.beginPath();
    path(shape);
    context.strokeStyle = color;
    context.lineWidth = width;
    context.stroke();
  };
  const visible = (point: Position) => flat || geoDistance(view.center, point) <= Math.PI / 2;
  const project = (point: Position) => visible(point) ? projection(point) : null;
  stroke(graticule, '#90a9d934', 0.75);
  if (coasts) stroke(moving ? coasts.coarse : coasts.fine, '#91b5e092', 0.75);
  if (!flat) stroke(earth, '#7faaf6a6', 1.15);

  const dots = (positions: Position[], color: string, radius: number) => {
    context.fillStyle = color;
    context.beginPath();
    for (const position of positions) {
      const point = project(position);
      if (!point) continue;
      const [x, y] = point;
      if (x >= 0 && y >= 0 && x <= frame.width && y <= frame.height) {
        context.moveTo(x + radius, y);
        context.arc(x, y, radius, 0, Math.PI * 2);
      }
    }
    context.fill();
  };
  dots(soloCells, SINGLE, 1.4);
  if (sites.length) drawSites(context, frame, view.center, flat, sites);
  if (arc) {
    context.setLineDash([5, 4]);
    stroke({ type: 'LineString', coordinates: arc }, HQ_COLOR, 1.6);
    context.setLineDash([]);
  }

  const hitPins: HitPin[] = [];
  for (const pin of pins) {
    const point = project(pin.point);
    if (!point) continue;
    const [x, y] = point;
    if (x < 0 || y < 0 || x > frame.width || y > frame.height) continue;
    const radius = 4 + Math.min(7, Math.sqrt(pin.watches.length) * 1.6);
    context.beginPath();
    context.arc(x, y, radius, 0, Math.PI * 2);
    context.fillStyle = HQ_COLOR;
    context.fill();
    context.strokeStyle = '#272031';
    context.lineWidth = 1.4;
    context.stroke();
    hitPins.push({ ...pin, x, y, radius });
  }
  const probe = view.probe && project(view.probe);
  if (probe) {
    const [x, y] = probe;
    context.beginPath();
    context.arc(x, y, 8, 0, Math.PI * 2);
    context.fillStyle = '#0a0f1a55';
    context.fill();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      context.moveTo(x + dx * 11, y + dy * 11);
      context.lineTo(x + dx * 17, y + dy * 17);
    }
    context.strokeStyle = '#e6f2ff';
    context.lineWidth = 1.5;
    context.stroke();
  }
  return hitPins;
}

function drawSites(context: CanvasRenderingContext2D, frame: Frame, [lon, lat]: Position, flat: boolean, sites: SitePoints[]) {
  const { width, height, radius } = frame;
  const halfWidth = width / 2, halfHeight = height / 2;
  const dotRadius = 1.15;
  const dot = (x: number, y: number) => {
    if (x < 0 || y < 0 || x > width || y > height) return;
    context.moveTo(x + dotRadius, y);
    context.arc(x, y, dotRadius, 0, Math.PI * 2);
  };
  context.fillStyle = '#9cc9ffa0';
  context.beginPath();
  if (flat) {
    const scale = radius * radians;
    for (const { positions } of sites) {
      for (const [longitude, latitude] of positions) dot(halfWidth + wrap(longitude - lon) * scale, halfHeight + (lat - latitude) * scale);
    }
  } else {
    // Rotate cached unit vectors into the camera's east, north and forward axes.
    const sinLon = Math.sin(lon * radians), cosLon = Math.cos(lon * radians);
    const sinLat = Math.sin(lat * radians), cosLat = Math.cos(lat * radians);
    for (const { vectors } of sites) {
      for (let i = 0; i < vectors.length; i += 3) {
        const x = vectors[i], y = vectors[i + 1], z = vectors[i + 2];
        const forward = x * cosLon + y * sinLon;
        if (forward * cosLat + z * sinLat < 0) continue;
        dot(halfWidth + radius * (y * cosLon - x * sinLon), halfHeight + radius * (forward * sinLat - z * cosLat));
      }
    }
  }
  context.fill();
}
