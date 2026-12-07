import { describe, expect, test } from 'vitest';
import { deepLink } from '../src/data/deeplinks';

describe('Watch deep links', () => {
  test('fills coordinates and zoom in a plain URL', () => {
    const link = { template: 'https://fixture.test/map?lat={lat}&lon={lon}&zoom={zoom}', zoom: 9 };
    expect(deepLink(link, null, [103.819836, 1.352083])).toBe('https://fixture.test/map?lat=1.3521&lon=103.8198&zoom=9');
    expect(deepLink(link, null, [-74.006, 40.7128])).toBe('https://fixture.test/map?lat=40.7128&lon=-74.006&zoom=9');
  });
  test('encodes Forest and Nature map state as base64 JSON', () => {
    const link = { encoder: 'nature-map', zoom: 9 };
    const cases = [
      ['https://www.globalforestwatch.org/map/', [-74.006, 40.7128]],
      ['https://globalnaturewatch.org/map/', [103.8198, 1.3521]],
    ] as const;
    for (const [base, [lon, lat]] of cases) {
      const url = new URL(deepLink(link, base, [lon, lat])!);
      expect(url.origin + url.pathname).toBe(base);
      expect(JSON.parse(atob(url.searchParams.get('map')!))).toEqual({ center: { lat, lng: lon }, zoom: 9 });
    }
  });
  test('leaves unsupported or unpublished links as visit links', () => {
    expect(deepLink(null, null, [0, 0])).toBeNull();
    expect(deepLink({ encoder: 'constructor', zoom: 9 }, 'https://fixture.test/', [0, 0])).toBeNull();
    expect(deepLink({ encoder: 'nature-map', zoom: 9 }, null, [0, 0])).toBeNull();
  });
});
