import { describe, expect, it } from 'vitest';
import { fitExponential, formatCount } from '../src/data/growth';

describe('fitExponential', () => {
  it('recovers an exact exponential series', () => {
    const series = Array.from({ length: 20 }, (_, i) => ({ year: 2000 + i, count: 3 * 2 ** (i / 5) }));
    const fit = fitExponential(series)!;
    expect(fit.doublingYears).toBeCloseTo(5, 6);
    expect(fit.at(2010)).toBeCloseTo(12, 6);
    expect(fit.yearFor(48)).toBeCloseTo(2020, 6);
  });

  it('skips empty years and rejects flat or shrinking series', () => {
    const fit = fitExponential([{ year: 1999, count: 0 }, { year: 2000, count: 1 }, { year: 2001, count: 2 }])!;
    expect(fit.doublingYears).toBeCloseTo(1, 6);
    expect(fitExponential([{ year: 2000, count: 4 }, { year: 2001, count: 4 }])).toBeNull();
    expect(fitExponential([{ year: 2000, count: 4 }, { year: 2001, count: 2 }])).toBeNull();
    expect(fitExponential([{ year: 2000, count: 4 }])).toBeNull();
  });
});

describe('formatCount', () => {
  it('keeps small counts whole and compacts large ones', () => {
    expect(formatCount(31)).toBe('31');
    expect(formatCount(4200)).toBe('4.2K');
    expect(formatCount(8.3e9)).toBe('8.3B');
  });
});
