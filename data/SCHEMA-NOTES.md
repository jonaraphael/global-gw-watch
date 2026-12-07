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

## Census conventions

A launch is the year of the earliest dated public artifact under the Watch’s name. A public preview or dataset qualifies. A grant or an announcement of future work does not. A predecessor and successor can overlap when the successor has a public preview before the rename.

A community project with one creator qualifies on the same terms as an institutional project when it publicly publishes a collection of environmental records or a record-producing tool. A title, empty collection or domain registration alone does not qualify. The registry names the project and its host for community projects. It uses the operator’s published office or institutional contact for pins and leaves the pin empty when no office is published.

A Watch with incomplete displayed facts is data-deficient. A suspended service reaches Dormant when its latest data exceeds both twice its stated cadence and 24 months. Publication dates and observation dates appear separately when the cited sources distinguish them. A report or point footprint can have no spatial resolution. Site counts identify the published dataset or the subset represented on the map.

## Discovery

The daily scan checks DNS for domain names formed from the fixed nouns in `data/nouns.txt` and ten registered suffixes. It retries failed lookups once and reports success when at most 1% of names fail. Nouns absent from the list, sites on other suffixes, and projects hosted under another domain can emerge through the census or a sighting. The certificate query trials and their known-domain control are in [the census log](census-log.md).
