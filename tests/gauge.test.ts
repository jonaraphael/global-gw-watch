import { expect, test } from 'vitest';
import { domainMeasure, globalMeasure, planetMeasure } from '../src/data/gauge';
import type { Watch } from '../src/data/types';

const source = 'https://fixture.test/coverage';
const watch = (fidelity: Watch['footprint']['fidelity'], kind: Watch['footprint']['kind'], audit: Partial<Watch['audit']>) =>
  ({ footprint: { fidelity, kind }, audit }) as Watch;

test('formats small and proxy areas and preserves the sourced domain share', () => {
  const sample = watch('proxy', 'polygons', {
    planet_share: { value: 0.00002, method: 'computed', source },
    domain_share: { value: 1, of: 'the mapped subject', source },
  });
  expect(globalMeasure(sample)).toEqual({ kind: 'area', text: 'approx. <0.01%', value: 0.00002, source });
  expect(domainMeasure(sample)).toEqual({ quantifier: '100%', text: '100% of the mapped subject', source });
});

test('uses sourced site counts as the main measure and displays no 0% area', () => {
  const sample = watch('data', 'points', {
    planet_share: { value: 0, method: 'published', source },
    site_count: { value: 41_145, unit: 'barriers', source },
  });
  expect(globalMeasure(sample)).toEqual({ kind: 'sites', text: '41,145 barriers', source });
  expect(planetMeasure(sample)).toBeNull();
  expect(globalMeasure(watch('data', 'points', { planet_share: sample.audit.planet_share }))).toEqual({
    kind: 'none', text: 'Points only',
  });
});

test('keeps a known nonzero area and a site inventory available together', () => {
  const sample = watch('data', 'polygons', {
    planet_share: { value: 0.02, method: 'published', source },
    site_count: { value: 197, unit: 'reservoirs', source },
  });
  expect(globalMeasure(sample).text).toBe('197 reservoirs');
  expect(planetMeasure(sample)?.text).toBe('2%');
});
