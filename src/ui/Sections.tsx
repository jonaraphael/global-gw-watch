import { useState } from 'preact/hooks';
import { dataAsset } from '../data/load';
import { footprintSources, statusNames, watchLabels, type RegistryData, type Watch } from '../data/types';
import { watchBit } from '../globe/grid';
import type { State } from '../state';
import { MapLink, Out, SectionHeading, soleContributorLine, unwatchedLine, unwatchedShareLabel, Wordmark } from './common';

const REPO = 'https://github.com/jonaraphael/global-gw-watch';
const REPORT = REPO + '/issues/new?template=sighting.yml';
const SIGHTINGS = REPO + '/issues?q=is%3Aissue+is%3Aopen+label%3Asighting';

export function ReportLink({ class: className }: { class?: string }) {
  return <Out href={REPORT} class={className}>Report a sighting ↗</Out>;
}

function ScanLine({ scan }: { scan: RegistryData['scan'] }) {
  const count = scan.open_sightings;
  const lastSuccess = scan.last_success ?? (scan.ok ? scan.last_run : null);
  const incomplete = scan.ct_incomplete?.join(', ');
  return <span class="scan-line"><span class="scan-success">Last successful scan {lastSuccess
    ? <time dateTime={lastSuccess}>{lastSuccess.slice(0, 10)}</time> : 'pending'}{' · '}</span>
    <Out href={SIGHTINGS}>{count} {count === 1 ? 'sighting' : 'sightings'} at last scan</Out>
    {incomplete && <span class="scan-incomplete"> · Certificate logs timed out for {incomplete}; those suffixes were checked
      against {scan.dns_names ? `${scan.dns_names.toLocaleString('en-US')} listed names` : 'the noun list'} instead</span>}</span>;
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
  extant: 'Operating, with a data release within twice its stated cadence or 24 months, whichever is longer.',
  'newly-described': 'Launched within the last 12 months.',
  renamed: 'Succeeded by another entry.',
  dormant: 'Site up, with no data update for longer than twice its stated cadence or 24 months, whichever is longer.',
  extinct: 'Site no longer resolves. The registry links to an archived copy.',
  'data-deficient': 'Existence confirmed. Other facts remain unverified.',
};

export function Method({ registry, watches }: { registry: RegistryData; watches: Watch[] }) {
  const labelFor = watchLabels(watches);
  const footprintNotes = watches.map((watch) => ({
    watch,
    sources: footprintSources(watch.footprint),
    outside: watchBit(watch) ? watch.not_here : null,
  }));
  const proxies = footprintNotes.filter(({ watch }) => watch.footprint.fidelity === 'proxy');
  const otherNotes = footprintNotes.filter(({ watch, sources, outside }) =>
    watch.footprint.fidelity !== 'proxy' && (watch.footprint.note || sources.length || outside));
  const vintages = watches.flatMap((watch) => watchBit(watch) && watch.footprint.vintage
    ? [{ id: watch.id, label: labelFor(watch), vintage: watch.footprint.vintage }] : [])
    .sort((a, b) => a.label.localeCompare(b.label, 'en'));
  const attributions = footprintNotes.flatMap(({ watch, sources }) => sources.map((source) => ({ watch, source })));
  const { ledger, limits } = registry.scan;
  const coverage = typeof registry.coverage === 'object' ? registry.coverage : null;
  const unwatched = coverage?.unwatched;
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
      <p>Footprints come from source polygons, rasters, points, country ranges or a land or ocean mask. Polygons and points
        count in each 0.25° cell they touch. The build uses a documented proxy when source data cannot be aggregated.</p>
      {([['Proxy footprints', proxies], ['Other footprint notes', otherNotes]] as const).map(([label, entries]) =>
        entries.length > 0 && <details key={label}><summary>{label} ({entries.length})</summary><ul>
          {entries.map(({ watch, sources, outside }) => <li key={watch.id}><strong>{labelFor(watch)}</strong>
            {watch.footprint.note && ` · ${watch.footprint.note}`}
            {outside && outside !== watch.footprint.note && <> <em>Coverage note.</em> {outside}</>}
            {sources.map(({ name, url }) => <span key={url}> · <Out href={url}>{name} ↗</Out></span>)}
          </li>)}
        </ul></details>)}
      <details class="method-vintages">
        <summary>Footprint vintages ({vintages.length})</summary>
        {vintages.length > 0 ? <ul>
          {vintages.map(({ id, label, vintage }) => <li key={id}><strong>{label}</strong>: {vintage}</li>)}
        </ul> : <p>Footprint vintages unverified.</p>}
      </details>
      <div class="method-unwatched" id="method-unwatched">
        <h3>{unwatched ? `The Unwatched in ${registry.census_year}` : 'The Unwatched'}</h3>
        {unwatched && <>
          <p>{unwatchedShareLabel}</p>
          {([['All footprints', unwatched.all], ['Data-derived only', unwatched.data_only]] as const).map(([label, figure]) => {
            const largest = figure.largest_sole_contributor;
            const watch = largest && watches.find(({ id }) => id === largest.id);
            return <p key={label}><strong>{label}</strong> · {unwatchedLine(figure)}
              {watch && largest && <><br />{soleContributorLine(labelFor(watch), largest.share_of_earth)}</>}
            </p>;
          })}
        </>}
        {coverage?.rule && <p>{coverage.rule}</p>}
        <p>All footprints counts approximate footprints. Data-derived only excludes them. Global Watches covering at
          least 99% of the planet are blanket Watches. The map excludes them from density and The Unwatched by default.
          Include blanket Watches adds blanket footprints eligible for the selected mask.</p>
        <p>The Unwatched grid-cell shares use cosine latitude weights and the Natural Earth land-mask fraction.</p>
      </div>
      <h3>Name audit and status</h3>
      <p>Planet share divides the footprint’s source-resolution area by 510,072,000 km², or uses a published figure.
        Domain share is the monitored fraction of the subject in the unit its source reports, such as area, volume or count.
        The other gauges record the subject, sensors, spatial resolution, stated update cadence and latest known data.</p>
      <p>Extant and Dormant use the date of the last public data release when available, or the latest observation period.</p>
      <dl class="method-status">{Object.entries(statusNames).map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{statusRules[key as keyof typeof statusRules]}</dd></div>)}</dl>
      <h3 id="scan-status">Daily scan</h3>
      {!registry.fixture && <p><ScanLine scan={registry.scan} /></p>}
      {ledger && <p class="scan-ledger">{Object.values(ledger).reduce((sum, count) => sum + count, 0)} domains reviewed:
        {' '}{ledger.watch} {ledger.watch === 1 ? 'Watch' : 'Watches'}, {ledger.alias} {ledger.alias === 1 ? 'alias' : 'aliases'},
        {' '}{ledger.candidate} {ledger.candidate === 1 ? 'candidate' : 'candidates'}, {ledger.excluded} out of scope,
        {' '}{ledger.parked} parked, {ledger.unreachable} unreachable, {ledger.pending} pending.</p>}
      <p>The scan searches certificate-transparency logs for names of the form global…watch under ten suffixes. When
        certificate queries fail or time out, the DNS fallback checks names from a fixed noun list under all ten suffixes.
        It uses DNS over HTTPS and retries failed lookups once. A fallback run succeeds when at most 1% of DNS lookups fail.
        Newly seen domains enter the sighting queue for review.</p>
      <p>Census research and visitor sightings can find efforts outside the noun list or hosted under other domains.</p>
      {limits?.length ? <ul class="scan-limits">{limits.map((limit) => <li key={limit}>{limit}</li>)}</ul> : null}
      <h3>Limitations</h3>
      <p>Cells are 0.25°, about 28 km at the equator. A covered cell can include places outside the original footprint.
        Proxy footprints give an approximate range. Registry cards give the date each status was checked.</p>
      <p>The timeline counts a Watch from its recorded launch through its sourced end year or its last verified year when an
        end year is unverified. A rename or pause removes it in the year of the change. Planned services and Watches without a
        launch year stay out of the count. A Watch counts in the census year with dated evidence of operation from that year
        or the previous year. The timeline opens at the census year, which advances after a census review.
        The {registry.census_year} census was checked on <time dateTime={registry.census_checked}>{registry.census_checked}</time>.
        {' '}Footprints use fixed snapshots.</p>
      <h3>Attribution and licenses</h3>
      <p>Natural Earth supplies the public-domain coastlines, land mask, country polygons and marine polygons.
        Registry data uses <Out href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</Out>.</p>
      <ul class="attribution">{attributions.map(({ watch, source }) => {
        const named = Boolean(watch.footprint.sources?.length);
        return <li key={`${watch.id}:${source.url}`}>
          {named && `${watch.name} · `}<Out href={source.url}>{named ? source.name : watch.name} ↗</Out>
          {source.license && ` · ${source.license}`}
        </li>;
      })}</ul>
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

export function Footer({ state }: { state: State }) {
  return <footer class="footer"><MapLink state={state}><Wordmark /></MapLink>
    <div><ReportLink /><Out href={REPO}>Source on GitHub ↗</Out></div>
  </footer>;
}
