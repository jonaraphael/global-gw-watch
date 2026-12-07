import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { aliveMask, CELLS, cellAt, HEIGHT, isAlive, isolatedCells, nearestCoveredCell, popcount, positionAt, unwatchedShares, WIDTH } from '../src/globe/grid';
import { DEFAULT_CENTER, type View, parseView, viewHash } from '../src/state';
import type { Watch } from '../src/data/types';

const makeWatch = (bit: number | null, launched: number, ended: number | null, share = 0.3, meta?: true) =>
  ({ footprint: { bit }, launched, ended, audit: { planet_share: { value: share } }, meta }) as Watch;
const watches = [makeWatch(0, 2010, 2020), makeWatch(1, 2020, null), makeWatch(31, 1980, null, 1), makeWatch(null, 1990, null), makeWatch(3, 2000, null, 0, true)];

describe('coverage grid', () => {
  test('clamps the antimeridian and both poles into the northwest-first grid', () => {
    expect(cellAt(-180, 90)).toBe(0);
    expect(cellAt(180, 90)).toBe(WIDTH - 1);
    expect(cellAt(-180, -90)).toBe(WIDTH * (HEIGHT - 1));
    expect(cellAt(180, -90)).toBe(CELLS - 1);
    expect(cellAt(-179.75, 89.75)).toBe(WIDTH + 1);
    expect(cellAt(181, -92)).toBe(CELLS - 1);
    expect(cellAt(...positionAt(CELLS - 1))).toBe(CELLS - 1);
  });

  test('reads the synthetic little-endian grid including bit 31', () => {
    const grid = gunzipSync(readFileSync('tests/fixtures/public/data/coverage.u32.gz'));
    expect(grid.length).toBe(CELLS * 4);
    expect(grid.readUInt32LE(cellAt(106, 12) * 4) >>> 31).toBe(1);
    expect(grid.readUInt32LE(cellAt(106, 12) * 4) & (1 << 4)).toBe(1 << 4);
  });

  test('starts a successor in the year its predecessor ends', () => {
    expect(aliveMask(watches, 2009)).toBe(0);
    expect(aliveMask(watches, 2019)).toBe(1);
    expect(aliveMask(watches, 2020)).toBe(2);
    expect(aliveMask(watches, 2020, true)).toBe(0x80000002);
    expect(isAlive(watches[3], 2020)).toBe(true);
    expect(isAlive(watches[4], 2020)).toBe(false);
  });

  test('counts all 32 bits using unsigned arithmetic', () => {
    expect([0, 2, 0x80000000, 0xff00f001, 0xffffffff].map(popcount)).toEqual([0, 1, 1, 13, 32]);
  });

  test('finds isolated cells and the nearest point across the date line', () => {
    const coverage = new Uint32Array(CELLS);
    const grid = { coverage, land: new Uint8Array(CELLS) };
    const isolated = cellAt(-179.8, 1.2);
    coverage[isolated] = 1;
    coverage[cellAt(20, 0)] = 1;
    coverage[cellAt(20.25, 0)] = 1;
    expect(isolatedCells(grid, 1)).toEqual([positionAt(isolated)]);
    expect(nearestCoveredCell(grid, 1, [179.9, 1.2])).toEqual(positionAt(isolated));
  });

  test('weights land and ocean by latitude and cell fraction', () => {
    const coverage = new Uint32Array(CELLS);
    const land = new Uint8Array(CELLS);
    land.fill(255, 0, CELLS / 2);
    coverage.fill(1, CELLS / 2);
    const shares = unwatchedShares({ coverage, land }, 1);
    expect(shares.surface).toBeCloseTo(0.5);
    expect(shares.land).toBeCloseTo(1);
    expect(shares.ocean).toBeCloseTo(0);
  });
});

describe('map state', () => {
  const state: View = {
    center: DEFAULT_CENTER, zoom: 1, year: 2025, enabled: 0x80000003, unwatched: false,
    blankets: false, watchers: false, probe: null, selected: null,
  };
  test('round trips the year, layer flags, modes, coordinates and selection', () => {
    const shared: View = {
      ...state, center: [-71.1, 26], zoom: 4, enabled: 0x80000000, unwatched: true, watchers: true,
      blankets: true, probe: [180, -90], selected: 'fixture',
    };
    expect(parseView(viewHash(shared), state, 1989, state.enabled)).toEqual(shared);
  });

  test('masks unknown layers and clamps out-of-range values', () => {
    expect(parseView('#/map?z=10&y=1900&l=7&lat=99&p=0,99', state, 1989, state.enabled))
      .toEqual({ ...state, center: [106.7, 90], zoom: 8, year: 1989, enabled: 3, probe: [0, 90] });
  });
});
