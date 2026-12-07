import type { Position, Watch } from '../data/types';

export const WIDTH = 1440;
export const HEIGHT = 720;
export const CELLS = WIDTH * HEIGHT;
export const STEP = 0.25;
// Watches per cell, 1 to 6+: viridis 0.35 to 1.0. Lightness rises and hue turns at every step. Keep in step with shader.frag.
export const RAMP = ['#2f6c8e', '#23898e', '#24aa83', '#58c765', '#a8db34', '#fde725'];
export const UNWATCHED = '#ffb454';
export const OCEAN = '#0c1424';
export const LAND = '#1a2740';
export const SINGLE = '#64edff';
export const PREVIEW = '#fa8fd4';

export interface Grid {
  coverage: Uint32Array;
  land: Uint8Array;
}

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
export const wrap = (lon: number) => lon >= -180 && lon < 180 ? lon : ((lon + 180) % 360 + 360) % 360 - 180;
export const radians = Math.PI / 180;

export function cellAt(lon: number, lat: number): number {
  const col = clamp(Math.floor((lon + 180) / STEP), 0, WIDTH - 1);
  const row = clamp(Math.floor((90 - lat) / STEP), 0, HEIGHT - 1);
  return row * WIDTH + col;
}

export function positionAt(cell: number): Position {
  return [(cell % WIDTH + 0.5) * STEP - 180, 90 - (Math.floor(cell / WIDTH) + 0.5) * STEP];
}

export function watchBit(watch: Watch): number {
  return watch.footprint.bit == null || watch.meta || watch.footprint.fidelity === 'planned' || watch.service?.state === 'planned'
    ? 0 : (1 << watch.footprint.bit) >>> 0;
}

export function pauseYear(watch: Watch): number | null {
  return watch.service?.state === 'paused' && watch.service.since ? Number(watch.service.since.slice(0, 4)) : null;
}

export function lastOperatingYear(watch: Watch): number {
  const end = watch.ended == null
    ? watch.last_verified?.year ?? (watch.successor ? -Infinity : Infinity)
    : watch.ended - (watch.successor ? 1 : 0);
  return Math.min(end, (pauseYear(watch) ?? Infinity) - 1);
}

export function isAlive(watch: Watch, year: number): boolean {
  return !watch.meta && watch.service?.state !== 'planned' &&
    watch.launched != null && watch.launched <= year && year <= lastOperatingYear(watch);
}

export function isBlanket(watch: Watch): boolean {
  return watchBit(watch) !== 0 && (watch.audit.planet_share?.value ?? 0) >= 0.99;
}

export function maskOf(watches: readonly Watch[]): number {
  return watches.reduce((mask, watch) => (mask | watchBit(watch)) >>> 0, 0);
}

export function aliveMask(watches: readonly Watch[], year: number, blankets = false): number {
  return maskOf(watches.filter((watch) => isAlive(watch, year) && (blankets || !isBlanket(watch))));
}

export function isolatedCells({ coverage }: Grid, bit: number): Position[] {
  const points: Position[] = [];
  for (let cell = 0; cell < coverage.length; cell++) {
    if (!(coverage[cell] & bit)) continue;
    const col = cell % WIDTH;
    const left = col === 0 ? cell + WIDTH - 1 : cell - 1;
    const right = col === WIDTH - 1 ? cell - WIDTH + 1 : cell + 1;
    if (!((coverage[left] | coverage[right] | coverage[cell - WIDTH] | coverage[cell + WIDTH]) & bit)) {
      points.push(positionAt(cell));
    }
  }
  return points;
}

export function nearestCoveredCell({ coverage }: Grid, bit: number, [lon, lat]: Position): Position | null {
  if (coverage[cellAt(lon, lat)] & bit) return [lon, lat];
  const latitude = lat * radians;
  const north = Math.sin(latitude);
  const across = Math.cos(latitude);
  const longitudes = Array.from({ length: WIDTH }, (_, col) => (
    Math.cos(((col + 0.5) * STEP - 180 - lon) * radians)
  ));
  let nearest = -1;
  let best = -Infinity;
  for (let row = 0; row < HEIGHT; row++) {
    const phi = (90 - (row + 0.5) * STEP) * radians;
    const meridional = Math.sin(phi) * north;
    const zonal = Math.cos(phi) * across;
    const start = row * WIDTH;
    for (let col = 0; col < WIDTH; col++) {
      const cell = start + col;
      if (!(coverage[cell] & bit)) continue;
      const alignment = meridional + zonal * longitudes[col];
      if (alignment > best) {
        best = alignment;
        nearest = cell;
      }
    }
  }
  return nearest < 0 ? null : positionAt(nearest);
}

export function popcount(value: number): number {
  value -= (value >>> 1) & 0x55555555;
  value = (value & 0x33333333) + ((value >>> 2) & 0x33333333);
  return Math.imul((value + (value >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

export function unwatchedShares({ coverage, land }: Grid, mask: number) {
  let total = 0;
  let landTotal = 0;
  let open = 0;
  let landOpen = 0;
  const soleAreas = new Float64Array(32);
  for (let row = 0; row < HEIGHT; row++) {
    const weight = Math.cos((90 - (row + 0.5) * STEP) * radians);
    const start = row * WIDTH;
    let landRow = 0;
    let openRow = 0;
    let landOpenRow = 0;
    for (let cell = start; cell < start + WIDTH; cell++) {
      landRow += land[cell];
      const bits = coverage[cell] & mask;
      if (!bits) {
        openRow++;
        landOpenRow += land[cell];
      } else if (!(bits & (bits - 1))) {
        soleAreas[31 - Math.clz32(bits)] += weight;
      }
    }
    total += WIDTH * weight;
    landTotal += landRow * weight / 255;
    open += openRow * weight;
    landOpen += landOpenRow * weight / 255;
  }
  const largestSoleArea = Math.max(...soleAreas);
  return {
    earth: open / total, land: landOpen / landTotal, ocean: (open - landOpen) / (total - landTotal),
    soleBit: largestSoleArea ? soleAreas.indexOf(largestSoleArea) : null, soleShare: largestSoleArea / total,
  };
}

export function footprintPoint(coverage: Uint32Array, bit: number): Position | null {
  let x = 0, y = 0, z = 0, first = -1;
  const longitude = Array.from({ length: WIDTH }, (_, col) => ((col + 0.5) * STEP - 180) * radians);
  const sin = longitude.map(Math.sin);
  const cos = longitude.map(Math.cos);
  for (let row = 0; row < HEIGHT; row++) {
    const latitude = (90 - (row + 0.5) * STEP) * radians;
    const weight = Math.cos(latitude);
    const offset = row * WIDTH;
    for (let col = 0; col < WIDTH; col++) {
      if (!(coverage[offset + col] & bit)) continue;
      if (first < 0) first = offset + col;
      x += cos[col] * weight ** 2;
      y += sin[col] * weight ** 2;
      z += Math.sin(latitude) * weight;
    }
  }
  if (first < 0) return null;
  if (Math.hypot(x, y, z) < 0.000001) return [0, 0];
  return [Math.atan2(y, x) / radians, Math.atan2(z, Math.hypot(x, y)) / radians];
}
