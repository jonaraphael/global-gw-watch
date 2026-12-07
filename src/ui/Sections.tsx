import { useState } from 'preact/hooks';
import { asset, dataAsset } from '../data/load';
import { statusNames, type RegistryData, type Watch } from '../data/types';
import { CopyLink, Out, SectionHeading, Wordmark } from './common';

const REPO = 'https://github.com/jonaraphael/global-gw-watch';
const SIGHTINGS = REPO + '/issues?q=is%3Aissue%20state%3Aopen%20label%3Asighting';
const REPORT = REPO + '/issues/new?template=sighting.yml';

export function ReportLink() {
  return <Out href={REPORT}>Report a sighting ↗</Out>;
}

export function ScanLine({ scan }: { scan: RegistryData['scan'] }) {
  const count = scan.open_sightings;
  const lastSuccess = scan.last_success ?? (scan.ok ? scan.last_run : null);
  return <span class="scan-line">Last successful scan {lastSuccess
    ? <time dateTime={lastSuccess}>{lastSuccess.slice(0, 10)}</time> : 'pending'}
    {' · '}{count} {count === 1 ? 'sighting' : 'sightings'} under review</span>;
}

export function AlertsPanel({ scan }: { scan: RegistryData['scan'] }) {
  return <details class="alerts">
    <summary class="button primary">Get alerts</summary>
    <div class="alerts-panel">
      <h2>Get alerts</h2>
      <p>The Atom feed lists confirmed changes. Sightings under review appear in the issue queue.</p>
      <ScanLine scan={scan} />
      {scan.method && <p class="scan-method">{scan.method === 'fixed-noun-doh'
        ? 'The scan uses DNS over HTTPS with a fixed noun list.' : `Scan method ${scan.method}`}</p>}
      {scan.last_run && !scan.ok && <p>The latest run on <time dateTime={scan.last_run}>{scan.last_run.slice(0, 10)}</time> failed.</p>}
      <div class="alert-links">
        <a href={asset('feed.xml')}>Atom feed →</a>
        <CopyLink url={() => new URL(asset('feed.xml'), location.href).href} />
        <Out href={SIGHTINGS}>Sightings under review ↗</Out>
        <ReportLink />
      </div>
    </div>
  </details>;
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();

export function Candidates({ candidates, watches }: { candidates: RegistryData['candidates']; watches: Watch[] }) {
  const names = new Set(watches.map(({ name }) => nameKey(name)));
  const counts = new Map<string, number>();
  for (const { proposed_name } of candidates) {
    const key = nameKey(proposed_name);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return <section id="candidates" class="content-section">
    <SectionHeading title="Global Watches to watch for">Environmental monitoring efforts that could take the name.</SectionHeading>
    <div class="candidate-grid">
      {candidates.map((candidate) => <article class="candidate-card" key={candidate.id} id={`candidate-${candidate.id}`}>
        <p class="eyebrow">Proposed name
          {(names.has(nameKey(candidate.proposed_name)) || (counts.get(nameKey(candidate.proposed_name)) ?? 0) > 1) &&
            <span class="name-taken">Name taken</span>}</p>
        <h3><Wordmark noun={candidate.proposed_name.replace(/^Global\s+|\s+Watch$/gi, '')} /></h3>
        <div class="candidate-current">
          <Out href={candidate.url}>{candidate.name} ↗</Out>
          <span>{candidate.operators.map((operator, index) =>
            <span key={operator.name}>{index > 0 && ', '}<Out href={operator.url}>{operator.name}</Out></span>)}</span>
        </div>
        <p>{candidate.summary}</p>
        <p class="candidate-rule">Rule ({candidate.rule}) · {candidate.why}</p>
        <details class="card-sources"><summary>Sources</summary><ul>{candidate.sources.map((source) =>
          <li key={source.url + source.supports}><Out href={source.url}>{source.supports} ↗</Out></li>)}</ul></details>
      </article>)}
    </div>
  </section>;
}

const statusRules: Record<keyof typeof statusNames, string> = {
  extant: 'Operating, with data updated within twice its stated cadence.',
  'newly-described': 'Launched within the last 12 months.',
  renamed: 'Succeeded by another entry.',
  dormant: 'Site up, with no data update for longer than twice its stated cadence or 24 months, whichever is longer.',
  extinct: 'Site no longer resolves. The registry links to an archived copy.',
  'data-deficient': 'Existence confirmed. Other facts remain unverified.',
};

export function Method({ registry, watches }: { registry: RegistryData; watches: Watch[] }) {
  const proxies = watches.filter(({ footprint }) => footprint.fidelity === 'proxy');
  const sources = watches.filter(({ footprint }) => footprint.source != null);
  return <section id="method" class="content-section">
    <SectionHeading title="Method" />
    <div class="reading">
      <h3>Inclusion</h3>
      <p>The registry includes public efforts with names that match “Global &lt;noun&gt; Watch” and an environmental subject.
        An operating or archived platform, program, dataset or recurring report establishes public evidence.
        The registry retains renamed and ended efforts.</p>
      <p>The candidate list includes global environmental monitoring efforts with other names, and “&lt;noun&gt; Watch” efforts
        that are regional or omit “Global”.</p>
      <h3>Out of scope</h3>
      <ul>{registry.excluded.map((row) => <li key={row.name}><Out href={row.url}>{row.name}</Out> · {row.operator}. {row.reason}</li>)}</ul>
      <h3>Footprints</h3>
      <p>Each 0.25° cell stores the Watches with a footprint touching it. Footprints come from source polygons, rasters, points,
        country ranges or a land or ocean mask. The build uses a documented proxy when source data cannot be aggregated.</p>
      {proxies.length > 0 && <details><summary>Proxy footprints ({proxies.length})</summary><ul>
        {proxies.map((watch) => <li key={watch.id}><strong>{watch.noun}</strong> · {watch.footprint.note}</li>)}
      </ul></details>}
      <h3>Name audit and status</h3>
      <p>Planet share divides the footprint’s source-resolution area by 510,072,000 km², or uses a published figure.
        Domain share divides monitored area by the known global extent of the subject. The other gauges record the subject,
        sensors, spatial resolution, stated update cadence and latest known data.</p>
      <dl class="method-status">{Object.entries(statusNames).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{statusRules[key as keyof typeof statusRules]}</dd></div>)}</dl>
      <h3>Daily scan</h3>
      <p>The scan builds domain names from a fixed noun list and ten suffixes, then checks them for address records using
        DNS over HTTPS. It retries failed lookups once. A run succeeds when at most 1% of lookups fail. Newly seen domains
        with address records enter the sighting queue for review. Confirmed changes appear in the Atom feed.</p>
      <p>Census research and visitor sightings can find efforts outside the noun list or hosted under other domains.</p>
      <h3>Limitations</h3>
      <p>Cells are 0.25°, about 28 km at the equator. A covered cell can include places outside the original footprint.
        Proxy footprints give an approximate range. Registry cards give the date each status was checked.</p>
      <p>Global Watches covering at least 99% of the planet are blanket Watches. The map excludes them from density and
        The Unwatched by default. The Unwatched also excludes whole-realm proxy masks. Unwatched area uses cosine latitude
        weights and the Natural Earth land-mask fraction.</p>
      <h3>Attribution and licenses</h3>
      <p>Natural Earth supplies the public-domain coastlines, land mask, country polygons and marine polygons.
        Registry data uses <Out href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>.</p>
      <ul class="attribution">{sources.map((watch) => <li key={watch.id}>
        <Out href={watch.footprint.source!}>{watch.name} ↗</Out> · {watch.footprint.license}
      </li>)}</ul>
      <h3>Downloads</h3>
      <p class="downloads"><a href={dataAsset('registry.json')} download>Registry JSON ↓</a>
        {registry.coverage && <a href={dataAsset('coverage.u32.gz')} download>Coverage grid ↓</a>}</p>
    </div>
  </section>;
}

export function About() {
  return <section id="about" class="content-section">
    <SectionHeading title="About" />
    <p class="reading">Global * Watch is a personal project by <Out href="https://jonaraphael.com/">Jona Raphael</Out>.
      It is not affiliated with or endorsed by any organization listed here.</p>
  </section>;
}

const missions = [
  (subject: string) => `Track changes in the global distribution of ${subject} and publish a common record for researchers and public agencies.`,
  (subject: string) => `Maintain a public inventory of observations of ${subject} and update it when new records become available.`,
  (subject: string) => `Map ${subject} across borders and document where observations remain sparse.`,
  (subject: string) => `Collect comparable observations of ${subject} and publish the methods used to measure change.`,
];

export function Unclaimed({ registry }: { registry: RegistryData }) {
  const available = registry.nouns;
  const [index, setIndex] = useState(0);
  const [mission, setMission] = useState(0);
  const noun = available[index];
  return <section class="content-section unclaimed" id="unclaimed">
    <details>
      <summary><h2>Unclaimed</h2><span>{available.length} nouns</span></summary>
      {noun && <div class="unclaimed-body"><h3><Wordmark noun={noun.name} /></h3>
        <p>{missions[mission](noun.subject)}</p>
        <button type="button" disabled={available.length < 2} onClick={() => {
          setIndex((index + 1 + Math.floor(Math.random() * (available.length - 1))) % available.length);
          setMission((mission + 1) % missions.length);
        }}>Shuffle noun</button>
        <p class="muted">This name is absent from the census and the domains recorded by the scan.</p>
      </div>}
    </details>
  </section>;
}

export function Footer() {
  return <footer class="footer"><a href="#map"><Wordmark /></a>
    <div><ReportLink /><Out href={REPO}>Source on GitHub ↗</Out><a href={asset('feed.xml')}>Atom feed</a></div>
  </footer>;
}
