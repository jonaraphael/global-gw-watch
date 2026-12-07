import type { DeepLink, Position, Watch } from './types';

type Encoder = (base: string, point: Position, zoom: number) => string;
const encoders: Record<string, Encoder> = {
  "nature-map": (base, [lon, lat], zoom) => {
    const url = new URL(base);
    url.searchParams.set('map', btoa(JSON.stringify({ center: { lat, lng: lon }, zoom })));
    return url.toString();
  },
};

export function deepLink(link: DeepLink | null, base: string | null, [lon, lat]: Position): string | null {
  if (!link || !Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const point: Position = [Number(lon.toFixed(4)), Number(lat.toFixed(4))];
  const result = link.template
    ? link.template.replaceAll('{lat}', String(point[1])).replaceAll('{lon}', String(point[0])).replaceAll('{zoom}', String(link.zoom))
    : base && Object.hasOwn(encoders, link.encoder ?? '') && link.encoder
      ? encoders[link.encoder](base, point, link.zoom)
      : null;
  return result && /^https?:\/\//.test(result) ? result : null;
}

export function watchDeepLink(watch: Watch, point: Position): string | null {
  return deepLink(watch.deeplink, watch.links.map ?? watch.links.site, point);
}
