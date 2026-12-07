import { describe, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { aliveMask, CELLS, cellAt, HEIGHT, isAlive, isolatedCells, nearestCoveredCell, popcount, positionAt, unwatchedShares, WIDTH } from '../src/globe/grid';
import { createState, DEFAULT_CENTER, type View, parseView, viewHash } from '../src/state';
import type { Position, RegistryData, Watch } from '../src/data/types';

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

  test('includes both launch and end years, with blanket Watches opt-in', () => {
    expect(aliveMask(watches, 2009)).toBe(0);
    expect(aliveMask(watches, 2019)).toBe(1);
    expect(aliveMask(watches, 2020)).toBe(3);
    expect(aliveMask(watches, 2020, true)).toBe(0x80000003);
    expect(aliveMask(watches, 2021)).toBe(2);
    expect(isAlive(watches[3], 2020)).toBe(true);
    expect(isAlive(watches[4], 2020)).toBe(false);
  });

  test('counts only the successor in the handoff year', () => {
    const predecessor: Watch = { ...watches[0], ended: 2026, successor: 'successor' };
    const successor: Watch = { ...watches[1], launched: 2026, predecessor: 'predecessor' };
    expect(aliveMask([predecessor, successor], 2025)).toBe(1);
    expect(aliveMask([predecessor, successor], 2026)).toBe(2);
    expect(isAlive({ ...predecessor, ended: null }, 2026)).toBe(false);
  });

  test('removes paused coverage from the pause year', () => {
    const paused: Watch = { ...watches[0], ended: null, service: { state: 'paused', since: '2026-11', note: null, source: null } };
    expect(isAlive(paused, 2025)).toBe(true);
    expect(isAlive(paused, 2026)).toBe(false);
    expect(aliveMask([paused], 2025)).toBe(1);
    expect(aliveMask([paused], 2026)).toBe(0);
  });

  test('counts a last-verified year inclusively and gives a sourced end precedence', () => {
    const last_verified = { year: 2020, source: 'https://example.org', note: 'Latest dated evidence.' };
    const historical = { ...watches[0], ended: null, last_verified };
    expect(isAlive(historical, 2020)).toBe(true);
    expect(isAlive(historical, 2021)).toBe(false);
    expect(isAlive({ ...historical, ended: 2022 }, 2022)).toBe(true);
    expect(isAlive({ ...historical, ended: 2022, successor: 'successor' }, 2022)).toBe(false);
  });

  test('excludes planned services from operating counts and map masks', () => {
    const planned: Watch = { ...watches[1], service: { state: 'planned', since: null, note: null, source: null } };
    expect(isAlive(planned, 2026)).toBe(false);
    expect(aliveMask([planned], 2026)).toBe(0);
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
    expect(shares.earth).toBeCloseTo(0.5);
    expect(shares.land).toBeCloseTo(1);
    expect(shares.ocean).toBeCloseTo(0);
    expect(shares.soleBit).toBe(0);
    expect(shares.soleShare).toBeCloseTo(0.5);
  });

  test('changes all three shares when a Watch pauses in the selected year', () => {
    const coverage = new Uint32Array(CELLS).fill(1, CELLS / 2);
    const grid = { coverage, land: new Uint8Array(CELLS).fill(128) };
    const watch = { ...watches[0], ended: null };
    const paused: Watch = { ...watch, service: { state: 'paused', since: '2026-01', source: null, note: null } };
    const data = (watch: Watch) => ({ watches: [watch], census_year: 2026, census_checked: '2026-12-07' }) as RegistryData;
    vi.stubGlobal('location', { hash: '#/map?y=2026&m=unwatched-data' });
    try {
      const operating = unwatchedShares(grid, createState(data(watch)).renderMask.value);
      const stopped = unwatchedShares(grid, createState(data(paused)).renderMask.value);
      for (const realm of ['earth', 'land', 'ocean'] as const) {
        expect(operating[realm]).toBeCloseTo(0.5);
        expect(stopped[realm]).toBeCloseTo(1);
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('map state', () => {
  const state: View = {
    center: DEFAULT_CENTER, zoom: 1, year: 2025, enabled: 0x80000003, unwatched: null,
    blankets: false, watchers: false, probe: null, selected: null,
  };
  test('round trips the year, layer flags, modes, coordinates and selection', () => {
    const shared: View = {
      ...state, center: [-71.1, 26], zoom: 4, enabled: 0x80000000, unwatched: 'data', watchers: true,
      blankets: true, probe: [180, -90], selected: 'fixture',
    };
    expect(parseView(viewHash(shared), state, 1989, state.enabled)).toEqual(shared);
    expect(parseView('#/map?m=unwatched', state, 1989, state.enabled)?.unwatched).toBe('all');
  });

  test('round trips both sides of a quarter-degree probe cell edge', () => {
    const probes: Position[] = [[106.74999, 10.2], [106.75001, 10.2], [106.7, 10.24999], [106.7, 10.25001]];
    const cells = probes.map((probe) => cellAt(...probe));
    expect(cells[0]).not.toBe(cells[1]);
    expect(cells[2]).not.toBe(cells[3]);
    expect(probes.map((probe) => {
      const restored = parseView(viewHash({ ...state, probe }), state, 1989, state.enabled);
      return cellAt(...restored!.probe!);
    })).toEqual(cells);
  });

  test('masks unknown layers and clamps out-of-range values', () => {
    expect(parseView('#/map?z=10&y=1900&l=7&lat=99&p=0,99', state, 1989, state.enabled))
      .toEqual({ ...state, center: [106.7, 90], zoom: 8, year: 1989, enabled: 3, probe: [0, 90] });
    expect(parseView('#/map?y=2028', state, 1989, state.enabled)?.year).toBe(2025);
  });
});
