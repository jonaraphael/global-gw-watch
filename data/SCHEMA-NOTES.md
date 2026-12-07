# Data and frontend integration

The registry uses the keys in SPEC section 14. The coverage builder emits point files as arrays of `[longitude, latitude]` and the main TopoJSON as a topology with `land110` and `land50` objects.

## Verified URL encoder for implementer B

Global Forest Watch redirects to Global Nature Watch and preserves the map state. Both maps accepted a plain JSON input during browser testing and canonicalized it to a base64 query parameter. Use the canonical form for the shared `nature-map` encoder.

```ts
const url = new URL(base);
url.searchParams.set('map', btoa(JSON.stringify({ center: { lat, lng: lon }, zoom })));
return url.toString();
```

Use map URLs `https://www.globalforestwatch.org/map/` and `https://globalnaturewatch.org/map/`. Use zoom 9. Both produced viewport tiles covering New York and Singapore during the tests documented in [census-log.md](census-log.md). The frontend and both registry entries use the shared encoder. The canonical encoded URLs were checked again at both test points.
