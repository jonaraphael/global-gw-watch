import type { Watch } from './types';
import { isAlive } from '../globe/grid';

export interface YearCount { year: number; count: number; launched: Watch[] }

/** Human population used as the extrapolation target. */
export const HUMANS = {
  value: 8.3e9,
  label: '8.3 billion',
  note: 'World population in 2026, UN World Population Prospects 2024, medium variant.',
  source: 'https://population.un.org/wpp/',
};

/** Strict Watches operating in each year from `first` to `last`, inclusive. */
export function activeByYear(watches: Watch[], first: number, last: number): YearCount[] {
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
    const year = first + i;
    const operating = watches.filter((watch) => isAlive(watch, year));
    return {
      year,
      count: operating.length,
      launched: operating.filter((watch) => watch.launched === year),
    };
  });
}

export interface ExponentialFit {
  /** count = exp(intercept + rate * year) */
  intercept: number;
  rate: number;
  doublingYears: number;
  at: (year: number) => number;
  yearFor: (count: number) => number;
}

/** Least-squares fit of ln(count) against year over the years with at least one Watch. */
export function fitExponential(series: { year: number; count: number }[]): ExponentialFit | null {
  const points = series.filter(({ count }) => count > 0);
  if (points.length < 2) return null;
  const meanX = points.reduce((sum, { year }) => sum + year, 0) / points.length;
  const meanY = points.reduce((sum, { count }) => sum + Math.log(count), 0) / points.length;
  let covariance = 0;
  let variance = 0;
  for (const { year, count } of points) {
    covariance += (year - meanX) * (Math.log(count) - meanY);
    variance += (year - meanX) ** 2;
  }
  if (!variance) return null;
  const rate = covariance / variance;
  if (!(rate > 0)) return null;
  const intercept = meanY - rate * meanX;
  return {
    intercept,
    rate,
    doublingYears: Math.LN2 / rate,
    at: (year) => Math.exp(intercept + rate * year),
    yearFor: (count) => (Math.log(count) - intercept) / rate,
  };
}

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en', { maximumFractionDigits: 0 });

/** Axis and readout numbers: 31, 4.2K, 8.3B. */
export function formatCount(value: number): string {
  return value < 1000 ? whole.format(value) : compact.format(value);
}
