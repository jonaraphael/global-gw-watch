import { useState } from 'preact/hooks';
import { dataAsset } from '../data/load';
import { domainMeasure, globalMeasure, planetMeasure, spatialResolution } from '../data/gauge';
import { cadenceLabel, independentWatch, runsWatch, sensorNames, serviceLabel, statusNames, watchURL, type NameEvidence, type Operator, type Watch } from '../data/types';
import { watchBit } from '../globe/grid';
import { registrySorts, type State } from '../state';
import { CopyLink, Out, SectionHeading, WatchLink, Wordmark } from './common';
import { WatchesOverTime } from './Growth';

const realms = [
  ['ocean', 'Ocean'], ['coast', 'Coast'], ['land', 'Land'], ['freshwater', 'Freshwater'],
  ['air', 'Air'], ['ice', 'Ice'], ['none', 'No map'],
] as [string, string][];
const evidenceKinds: Record<NameEvidence['kind'], string> = {
  title: 'page title', heading: 'heading', logo: 'logo', about: 'about page', document: 'document',
};
const seriesMonth = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const seriesDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

function seriesDate(value: string | number) {
  const date = String(value);
  if (date.length === 7) return seriesMonth.format(new Date(date));
  if (date.length === 10) return seriesDay.format(new Date(date));
  return date;
}

interface Props { watches: Watch[]; state: State; coverage: boolean }
export function Registry({ watches, state, coverage }: Props) {
  const { search, filters, sort, registryResults } = state;
  const { realm, status, form, sensor } = filters.value;
  const shown = registryResults.value.filter((watch) => !watch.meta);
  const meta = registryResults.value.find((watch) => watch.meta);
  const filter = (key: keyof typeof filters.value) => (value: string) => {
    filters.value = { ...filters.peek(), [key]: value };
  };

  return <section id="registry" class="content-section">
    <SectionHeading title="Registry">{state.watches.length} environmental monitoring efforts named Global <span class="accent">*</span> Watch.</SectionHeading>
    <WatchesOverTime watches={state.watches} earliest={state.earliest} censusYear={state.censusYear} labelFor={state.labelFor} />
    <div class="registry-controls">
      <label class="search-field"><span class="sr-only">Search the registry</span>
        <input type="search" value={search.value} placeholder="Search name or operator"
          onInput={(event) => { search.value = event.currentTarget.value; }} /></label>
      <Filter label="Realm" value={realm} set={filter('realm')} options={realms} />
      <Filter label="Status" value={status} set={filter('status')} options={Object.entries(statusNames)} />
      <Filter label="Form" value={form} set={filter('form')} options={[...new Set(state.watches.map((watch) => watch.form))].sort().map((value) => [value, value])} />
      <Filter label="Sensor" value={sensor} set={filter('sensor')} options={Object.entries(sensorNames)} />
      <label>Sort<select value={sort.value} onChange={(event) => { sort.value = event.currentTarget.value as keyof typeof registrySorts; }}>
        <option value="name">Name</option><option value="launch">Launch year</option>
        <option value="share">Planet share</option><option value="cadence">Cadence</option>
      </select></label>
    </div>
    <p class="results" aria-live="polite">{shown.length
      ? `${shown.length} ${shown.length === 1 ? 'Watch' : 'Watches'}`
      : meta ? 'Showing the registry’s own card.' : 'No Watches match this search or these filters.'}</p>
    {shown.length > 0 && <div class="registry-grid">
      {shown.map((watch) => <Card key={watch.id} watch={watch} state={state} all={watches} coverage={coverage} />)}
    </div>}
    {!shown.length && !meta && <button type="button" onClick={state.clearFilters}>Clear filters</button>}
    {meta && <div class="registry-grid registry-meta"><Card watch={meta} state={state} all={watches} coverage={false} /></div>}
  </section>;
}

function Filter({ label, value, set, options }: { label: string; value: string; set: (value: string) => void; options: [string, string][] }) {
  return <label>{label}<select value={value} onChange={(event) => set(event.currentTarget.value)}>
    <option value="">All</option>{options.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
  </select></label>;
}

function Card({ watch, state, all, coverage }: { watch: Watch; state: State; all: Watch[]; coverage: boolean }) {
  const { audit, evidence, name_evidence: nameEvidence } = watch;
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const mapped = Boolean(watchBit(watch));
  const operators = watch.operators.filter(runsWatch);
  const funders = watch.operators.filter(({ role }) => role === 'funder');
  const founders = watch.operators.filter(({ role }) => role === 'founder');
  const service = serviceLabel(watch);
  const global = globalMeasure(watch);
  const area = planetMeasure(watch);
  const domain = domainMeasure(watch);
  const release = audit.last_release && `Last data release ${audit.last_release}`;
  const href = watchURL(watch);
  const access = [watch.access.open == null ? null : watch.access.open ? 'Open' : 'Restricted',
    watch.access.license, watch.access.api ? 'API available' : null, watch.access.account_required ? 'Account required' : null].filter(Boolean).join(' · ');
  const watchHash = '#/watch/' + watch.id;
  const qualifier = watch.display_name?.startsWith(`${watch.name} `) ? watch.display_name.slice(watch.name.length) : null;
  const independent = independentWatch(watch);
  const range = mapped && watch.footprint.kind === 'global' ? <div class="range-image everywhere">
    <span class="everywhere-grid" aria-hidden="true" /><strong>Everywhere</strong>
  </div> : mapped && coverage && !thumbnailFailed ?
    <img class="range-image" width="360" height="180" loading="lazy" decoding="async"
      src={dataAsset(`thumbs/${watch.id}.png`)} alt={`${watch.noun} coverage on an equirectangular map`}
      onError={() => setThumbnailFailed(true)} /> :
    <div class="range-image no-range">{mapped ? 'Range unavailable' : watch.footprint.fidelity === 'planned' ? 'Planned footprint' : 'No map'}</div>;

  return <article class={`watch-card${independent ? ' independent' : ''}`} id={`watch-${watch.id}`} tabIndex={-1}>
    <header class="watch-heading">
      <h3>{watch.display_name && !qualifier ? watch.display_name : <><Wordmark noun={watch.noun} />{qualifier}</>}</h3>
      {nameEvidence && <p class="watch-name-evidence">Name as published: <Out href={nameEvidence.url}>“{nameEvidence.quote}” ↗</Out>
        {' · '}{evidenceKinds[nameEvidence.kind]}</p>}
      <div class="watch-status">
        <span class={`status-badge ${watch.status}`}><i />{statusNames[watch.status]}</span>
        <span class="checked">Checked <time dateTime={watch.status_checked}>{watch.status_checked}</time></span>
        {independent && <span class="independent-tag">Independent project</span>}
      </div>
      <div class="watch-dates">
        {evidence && <Out href={evidence.source}>Operation documented <time dateTime={evidence.date}>{evidence.date.slice(0, 7)}</time> ↗</Out>}
        {release && (audit.last_release_source ? <Out href={audit.last_release_source}>{release} ↗</Out> : <span>{release}</span>)}
        {watch.series?.length ? <span class="watch-series-dates">
          {watch.series.map(({ label, latest_data }, index) => <span key={label}>
            {index > 0 && ' · '}{label} through <time dateTime={String(latest_data)}>{seriesDate(latest_data)}</time>
          </span>)}
        </span> : audit.latest_data != null && <span>Data through {audit.latest_data}</span>}
      </div>
    </header>
    <p class="watch-problem">{watch.problem ?? 'Unverified'}</p>
    <p class="watch-summary">{watch.summary ?? 'Unverified'}</p>
    {/* The map opens the same page as "Visit", so it stays out of the tab order and the accessibility tree. */}
    {href ? <a class="range-link" href={href} target="_blank" rel="noopener" tabIndex={-1} aria-hidden="true">{range}</a> : range}
    <div class="card-actions">
      {href && <Out href={href} class="button primary">{watch.status === 'extinct' ? 'Archive ↗' : 'Visit ↗'}</Out>}
      {mapped && !watch.meta && <button type="button" onClick={() => state.showOnMap(watch)}>Show on globe</button>}
      <CopyLink url={() => new URL(watchHash, location.href).href} />
    </div>
    <dl class="watch-fields">
      <div><dt>Run by</dt><dd>{operators.length ? <OperatorLinks operators={operators} /> : 'Unverified'}</dd></div>
      {founders.length > 0 && <div><dt>Founded by</dt><dd><OperatorLinks operators={founders} /></dd></div>}
      {funders.length > 0 && <div><dt>Funded by</dt><dd><OperatorLinks operators={funders} /></dd></div>}
      <div><dt>Since</dt><dd>{watch.launched ?? 'Unverified'}{watch.ended != null ? `–${watch.ended}` : watch.last_verified && <>
        {' · '}<Out href={watch.last_verified.source}>last verified {watch.last_verified.year}</Out>
        {watch.last_verified.note && <span class="service-note">{watch.last_verified.note}</span>}
      </>}</dd></div>
      {service && <div><dt>Service</dt><dd>
        {watch.service?.source ? <Out href={watch.service.source}>{service}</Out> : service}
        {watch.service?.note && <span class="service-note">{watch.service.note}</span>}
      </dd></div>}
      <div><dt>Form</dt><dd class="watch-form">{watch.form}</dd></div>
      <div><dt>Sensors</dt><dd>{watch.sensors.map((name) => sensorNames[name]).join(', ') || 'Unverified'}</dd></div>
      <div><dt>Resolution</dt><dd>{spatialResolution(watch)}</dd></div>
      <div><dt>Updates</dt><dd>{watch.series?.length ? watch.series.map((series) =>
        <Out key={series.label} class="update-series" href={series.source}>{series.label} · {cadenceLabel(watch, series.cadence)}</Out>
      ) : cadenceLabel(watch)}</dd></div>
      {watch.footprint.vintage && <div><dt>Footprint</dt><dd>
        {watch.footprint.source ? <Out href={watch.footprint.source}>{watch.footprint.vintage}</Out> : watch.footprint.vintage}
        {watch.footprint.fidelity === 'proxy' && ' (approx.)'}
      </dd></div>}
      <div><dt>Data access</dt><dd>{watch.links.data ? <Out href={watch.links.data}>{access || 'Unverified'}</Out> : access || 'Unverified'}</dd></div>
    </dl>
    {watch.tagline && <blockquote>“{watch.tagline.text}” <Out href={watch.tagline.source}>Source ↗</Out></blockquote>}
    <div class="name-audit">
      <h4>Name audit</h4>
      <p class="audit-lead">
        <strong>{global.kind === 'none' ? global.text : <Out href={global.source}>{global.text}</Out>}</strong>
        {global.kind === 'area' && <small>of Earth’s surface</small>}
      </p>
      <div class="audit-gauges">
        <div>
          <span>Global</span>
          {area && <>
            {global.kind === 'sites' && <small><Out href={area.source}>{area.text}</Out> of Earth’s surface</small>}
            <meter min="0" max="1" value={area.value} aria-label="Planet share" />
          </>}
          {!area && !domain && <small>{global.kind === 'sites' ? 'Sites counted' : 'Area unverified'}</small>}
        </div>
        <div><span>*</span><strong>{watch.noun}</strong>
          <small>{watch.sensors.map((sensor) => sensorNames[sensor]).join(' · ') || 'Unverified'}</small>
          <small>{spatialResolution(watch)}</small></div>
        <div><span>Watch</span>{watch.series?.length ? watch.series.map((series) =>
          <small key={series.label}><Out href={series.source}>{series.label} · {series.latest_data}</Out></small>
        ) : <strong>{cadenceLabel(watch)}</strong>}
          {!release && audit.latest_data == null && !watch.series?.length && <small>Latest data unverified</small>}
          <small>Checked <time dateTime={audit.checked}>{audit.checked}</time></small></div>
      </div>
      {area && audit.planet_share?.basis && <p class="audit-basis">{audit.planet_share.basis}</p>}
      {domain && <p class="audit-basis"><Out href={domain.source}>{domain.text}</Out>
        {audit.domain_share?.basis && <>. {audit.domain_share.basis}</>}</p>}
    </div>
    {(watch.predecessor || watch.successor) && <p class="lineage">
      {watch.predecessor && <Lineage state={state} id={watch.predecessor} all={all} prefix="Preceded by" />}
      {watch.successor && <Lineage state={state} id={watch.successor} all={all} prefix="Succeeded by" />}
    </p>}
    <details class="card-sources"><summary>Sources</summary><ul>{watch.sources.map((source) =>
      <li key={source.url + source.supports}><Out href={source.url}>{source.supports} ↗</Out></li>)}</ul></details>
  </article>;
}

function OperatorLinks({ operators }: { operators: Operator[] }) {
  return <>{operators.map((operator, index) => <span key={operator.name}>
    {index > 0 && ', '}<Out href={operator.url}>{operator.name}</Out>
  </span>)}</>;
}

function Lineage({ state, id, all, prefix }: { state: State; id: string; all: Watch[]; prefix: string }) {
  return <span>{prefix} <WatchLink state={state} id={id}>
    {all.find((watch) => watch.id === id)?.name ?? id}</WatchLink></span>;
}
