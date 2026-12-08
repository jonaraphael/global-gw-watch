import { scalePoint } from 'd3-scale';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { domainMeasure, globalMeasure, planetMeasure } from '../data/gauge';
import { cadenceLabel, cadenceNames, cadences, runsWatch, sensorNames, serviceLabel, type Cadence, type UpdateSeries, type Watch } from '../data/types';
import { Out, SectionHeading } from './common';

const LEFT = 174;
const ROW = 26;
let measure: CanvasRenderingContext2D | null | undefined;

// Row labels end 11 px left of the gutter edge; the gutter grows to fit the widest label in the reader's font.
function gutterFor(labels: string[]) {
  measure ??= document.createElement('canvas').getContext('2d');
  if (!measure) return LEFT;
  measure.font = '12px system-ui, sans-serif';
  return Math.max(LEFT, Math.ceil(Math.max(0, ...labels.map((label) => measure!.measureText(label).width))) + 19);
}
type Row = ComponentChildren[];
type WatchChartProps = { watches: Watch[]; labelFor: (watch: Watch) => string };

function Chart({ title, subtitle, wide, headers, rows, children }: {
  title: string; subtitle: string; wide?: boolean; headers: string[]; rows: Row[]; children: ComponentChildren;
}) {
  return <figure class={`chart ${wide ? 'wide' : ''}`}>
    <figcaption><h3>{title}</h3><p>{subtitle}</p></figcaption>
    {children}
    <details><summary>View data table</summary><div class="table-scroll"><table>
      <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{rows.map(([first, ...row], i) => <tr key={i}><th scope="row">{first}</th>
        {row.map((value, j) => <td key={j}>{value}</td>)}</tr>)}</tbody>
    </table></div></details>
  </figure>;
}

function Plot({ label, height, minWidth, children }: {
  label: string; height: number; minWidth: number; children: (width: number) => ComponentChildren;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(minWidth);
  useEffect(() => {
    const element = frame.current!;
    const observer = new ResizeObserver(() => setWidth(Math.max(minWidth, element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [minWidth]);
  return <div class="chart-scroll" ref={frame} tabIndex={0} aria-label={`${label} chart`}>
    <svg width={width} height={height} role="img" aria-label={label}>{children(width)}</svg>
  </div>;
}

function HowGlobal({ watches, labelFor }: WatchChartProps) {
  const rows = [...watches].sort((a, b) => (b.audit.planet_share?.value ?? -1) - (a.audit.planet_share?.value ?? -1))
    .map((watch) => ({ watch, measure: globalMeasure(watch), area: planetMeasure(watch), domain: domainMeasure(watch) }));
  return <Chart title="How global" subtitle="Share of Earth’s surface, site counts and share of the monitored domain where known."
    headers={['Watch', 'Planet share', 'Sites', 'Domain share']}
    rows={rows.map(({ watch, measure, area, domain }) => [
      labelFor(watch), area ? [area.text, watch.audit.planet_share?.basis].filter(Boolean).join(' · ') : measure.kind === 'none' ? measure.text : '—',
      measure.kind === 'sites' ? measure.text : '—', domain ? [domain.text, watch.audit.domain_share?.basis].filter(Boolean).join(' · ') : '—',
    ])}>
    <ul class="chart-rows">
      {rows.map(({ watch, measure, area, domain }) => <li key={watch.id}>
        <strong>{labelFor(watch)}</strong>
        <div>
          {measure.kind !== 'area' && <div>{measure.kind === 'sites' ? <Out href={measure.source}>{measure.text}</Out> : measure.text}</div>}
          {area && <div class="chart-area-value"><meter min="0" max="1" value={area.value}
            aria-label={`${labelFor(watch)} share of Earth’s surface`} /><Out href={area.source}>{area.text}</Out></div>}
          {area && watch.audit.planet_share?.basis && <p class="chart-basis">{watch.audit.planet_share.basis}</p>}
          {domain && <div><Out href={domain.source}>{domain.text}</Out></div>}
          {domain && watch.audit.domain_share?.basis && <p class="chart-basis">{watch.audit.domain_share.basis}</p>}
        </div>
      </li>)}
    </ul>
  </Chart>;
}

function SensorDiet({ watches, labelFor }: WatchChartProps) {
  const sensors = Object.entries(sensorNames);
  const order = [...watches].sort((a, b) => labelFor(a).localeCompare(labelFor(b)));
  const left = gutterFor(order.map(labelFor));
  return <Chart title="Sensor diet" subtitle="Instruments and other inputs listed for each Watch."
    headers={['Watch', ...sensors.map(([, label]) => label)]}
    rows={order.map((watch) => [labelFor(watch), ...sensors.map(([sensor]) => watch.sensors.some((value) => value === sensor) ? 'Yes' : '—')])}>
    <Plot label="Sensor diet" minWidth={650 + left - LEFT} height={order.length * ROW + 43}>{(width) => {
      const x = scalePoint(sensors.map(([key]) => key), [left + 28, width - 32]);
      return <>
        {sensors.map(([key, label]) => <text key={key} x={x(key)} y={17} text-anchor="middle">{label}</text>)}
        {order.map((watch, row) => <g key={watch.id}>
          <text x={left - 11} y={38 + row * ROW} text-anchor="end">{labelFor(watch)}</text>
          {sensors.map(([key, label]) => <circle class={watch.sensors.some((value) => value === key) ? 'chart-dot' : 'chart-dot-empty'}
            key={key} cx={x(key)} cy={34 + row * ROW} r={4}><title>{labelFor(watch)} · {label}</title></circle>)}
        </g>)}
      </>;
    }}</Plot>
  </Chart>;
}

function HowWatchful({ watches, labelFor }: WatchChartProps) {
  const entries = watches.flatMap<{ watch: Watch; label: string; cadence: Cadence | null; series?: UpdateSeries }>((watch) => {
    const label = labelFor(watch);
    return watch.series?.length
      ? watch.series.map((series) => ({ watch, label: `${label} · ${series.label}`, cadence: series.cadence, series }))
      : [{ watch, label, cadence: watch.cadence }];
  });
  const order = entries.filter((entry) => entry.cadence !== null).sort((a, b) =>
    cadences.indexOf(a.cadence!) - cadences.indexOf(b.cadence!) || a.label.localeCompare(b.label));
  const omitted = entries.filter((entry) => entry.cadence === null);
  const left = gutterFor(order.map(({ label }) => label));
  return <Chart title="How watchful" subtitle="Stated update cadence."
    headers={['Watch', 'Cadence', 'Service', 'Latest data']}
    rows={[...order, ...omitted].map(({ watch, label, cadence, series }) =>
      [label, cadenceLabel(watch, cadence), serviceLabel(watch) ?? '—',
        series ? <Out href={series.source}>{series.latest_data}</Out> : watch.audit.latest_data ?? 'Unverified'])}>
    <Plot label="How watchful" minWidth={650 + left - LEFT} height={order.length * ROW + 47}>{(width) => {
      const x = scalePoint(cadences, [left + 44, width - 32]);
      return <>
        {cadences.map((cadence) => <g key={cadence}>
          <text x={x(cadence)} y={16} text-anchor="middle">{cadenceNames[cadence]}</text>
          <line class="axis-line" x1={x(cadence)} x2={x(cadence)} y1={26} y2={order.length * ROW + 25} />
        </g>)}
        {order.map(({ watch, label, cadence }, row) => {
          const marker = x(cadence!)!;
          const labelOnLeft = marker > width - 88;
          return <g key={watch.id + label}>
            <text x={left - 11} y={40 + row * ROW} text-anchor="end">{label}</text>
            <circle class={`chart-dot ${watch.service?.state ?? 'operating'}`} cx={marker} cy={36 + row * ROW} r={5}>
              <title>{[label, cadenceLabel(watch, cadence), serviceLabel(watch)].filter(Boolean).join(' · ')}</title>
            </circle>
            {watch.cadence_basis === 'announced' && <text x={marker + (labelOnLeft ? -9 : 9)} y={40 + row * ROW}
              text-anchor={labelOnLeft ? 'end' : 'start'}>(announced)</text>}
          </g>;
        })}
      </>;
    }}</Plot>
    {order.some(({ watch }) => serviceLabel(watch)) && <p class="chart-note">Hollow dots show cadence before a pause. Dashed rings show planned cadence.</p>}
    {omitted.length > 0 && <p class="chart-note">The plot leaves out {omitted.map(({ label }) => label).join(', ')}.
      Their update cadence is unverified. The data table includes every Watch.</p>}
  </Chart>;
}

function WhoWatches({ watches }: { watches: Watch[] }) {
  const counts = new Map<string, number>();
  let independent = 0;
  for (const watch of watches) {
    const operators = watch.operators.filter(runsWatch);
    if (operators.some((operator) => operator.independent)) independent++;
    for (const operator of new Set(operators.filter((operator) => !operator.independent).map(({ name }) => name))) {
      counts.set(operator, (counts.get(operator) ?? 0) + 1);
    }
  }
  const rows = [...counts.entries()].sort(([an, ac], [bn, bc]) => bc - ac || an.localeCompare(bn));
  const max = Math.max(1, ...counts.values());
  return <Chart title="Who watches" subtitle="Lead and partner operators ranked by number of Watches."
    headers={['Operator', 'Watches']} rows={rows}>
    <ul class="chart-rows">
      {rows.map(([name, count]) => <li key={name}>
        <strong>{name}</strong>
        <div class="chart-area-value"><meter min="0" max={max} value={count} aria-label={`Watches run by ${name}`} /><span>{count}</span></div>
      </li>)}
    </ul>
    {independent > 0 && <p class="chart-note">The ranking omits independent developers credited on {independent} {independent === 1 ? 'Watch' : 'Watches'}.</p>}
  </Chart>;
}

export function Charts({ watches, labelFor }: WatchChartProps) {
  return <section id="state" class="content-section">
    <SectionHeading title="State of the Watches" />
    <div class="charts">
      <HowGlobal watches={watches} labelFor={labelFor} />
      <SensorDiet watches={watches} labelFor={labelFor} />
      <HowWatchful watches={watches} labelFor={labelFor} />
      <WhoWatches watches={watches} />
    </div>
  </section>;
}
