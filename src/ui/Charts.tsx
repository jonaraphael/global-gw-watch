import { scaleLinear, scalePoint } from 'd3-scale';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { domainMeasure, globalMeasure, planetMeasure } from '../data/gauge';
import { cadenceNames, cadences, sensorNames, type Watch } from '../data/types';
import { isAlive } from '../globe/grid';
import { CURRENT_YEAR } from '../state';
import { Out, SectionHeading } from './common';

const LEFT = 174;
const ROW = 26;
type Row = (string | number)[];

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

function WatchesOverTime({ watches, earliest }: { watches: Watch[]; earliest: number }) {
  const series = Array.from({ length: CURRENT_YEAR - earliest + 1 }, (_, i) => ({
    year: earliest + i,
    count: watches.filter((watch) => isAlive(watch, earliest + i)).length,
  }));
  const base = 116;
  const y = scaleLinear([0, Math.max(1, ...series.map(({ count }) => count))], [base, 12]).nice();
  const last = series.at(-1)!;
  return <Chart title="Watches over time" subtitle="Strict entries active in each year." wide
    headers={['Year', 'Active Watches']} rows={series.map(({ year, count }) => [year, count])}>
    <Plot label="Watches over time" minWidth={240} height={143}>{(width) => {
      const right = width - 23;
      const x = scaleLinear([earliest, Math.max(earliest + 1, CURRENT_YEAR)], [35, right]);
      const line = series.map(({ year, count }, i) => i ? `H${x(year)}V${y(count)}` : `M${x(year)},${y(count)}`).join('');
      const ticks = earliest === CURRENT_YEAR ? [earliest] : [earliest, ...x.ticks(width < 420 ? 3 : 6)
        .filter((t) => x(t) > 75 && x(t) < right - 40), CURRENT_YEAR];
      return <>
        {y.ticks(4).filter(Number.isInteger).map((tick) => <g key={tick}>
          <line class="axis-line" x1={35} x2={right} y1={y(tick)} y2={y(tick)} />
          <text x={28} y={y(tick) + 4} text-anchor="end">{tick}</text>
        </g>)}
        <path class="area" d={`${line}V${base}H35Z`} />
        <path class="step" d={line} />
        <circle cx={x(last.year)} cy={y(last.count)} r="3.3" class="chart-dot" />
        {ticks.map((tick) => <text key={tick} x={x(tick)} y={base + 19} text-anchor="middle">{tick}</text>)}
      </>;
    }}</Plot>
  </Chart>;
}

function HowGlobal({ watches }: { watches: Watch[] }) {
  const rows = [...watches].sort((a, b) => (b.audit.planet_share?.value ?? -1) - (a.audit.planet_share?.value ?? -1))
    .map((watch) => ({ watch, measure: globalMeasure(watch), area: planetMeasure(watch), domain: domainMeasure(watch) }));
  return <Chart title="How global" subtitle="Share of Earth’s surface, site counts and share of the monitored domain where known."
    headers={['Watch', 'Planet share', 'Sites', 'Domain share']}
    rows={rows.map(({ watch, measure, area, domain }) => [
      watch.name, area?.text ?? (measure.kind === 'none' ? measure.text : '—'),
      measure.kind === 'sites' ? measure.text : '—', domain?.text ?? '—',
    ])}>
    <ul class="chart-rows">
      {rows.map(({ watch, measure, area, domain }) => <li key={watch.id}>
        <strong>{watch.noun}</strong>
        <div>
          {measure.kind !== 'area' && <div>{measure.kind === 'sites' ? <Out href={measure.source}>{measure.text}</Out> : measure.text}</div>}
          {area && <div class="chart-area-value"><meter min="0" max="1" value={area.value}
            aria-label={`${watch.noun} share of Earth’s surface`} /><Out href={area.source}>{area.text}</Out></div>}
          {domain && <div><Out href={domain.source}>{domain.text}</Out></div>}
        </div>
      </li>)}
    </ul>
  </Chart>;
}

function SensorDiet({ watches }: { watches: Watch[] }) {
  const sensors = Object.entries(sensorNames);
  const order = [...watches].sort((a, b) => a.noun.localeCompare(b.noun));
  return <Chart title="Sensor diet" subtitle="Instruments and other inputs listed for each Watch."
    headers={['Watch', ...sensors.map(([, label]) => label)]}
    rows={order.map((watch) => [watch.name, ...sensors.map(([sensor]) => watch.sensors.some((value) => value === sensor) ? 'Yes' : '—')])}>
    <Plot label="Sensor diet" minWidth={650} height={order.length * ROW + 43}>{(width) => {
      const x = scalePoint(sensors.map(([key]) => key), [LEFT + 28, width - 32]);
      return <>
        {sensors.map(([key, label]) => <text key={key} x={x(key)} y={17} text-anchor="middle">{label}</text>)}
        {order.map((watch, row) => <g key={watch.id}>
          <text x={LEFT - 11} y={38 + row * ROW} text-anchor="end">{watch.noun}</text>
          {sensors.map(([key, label]) => <circle class={watch.sensors.some((value) => value === key) ? 'chart-dot' : 'chart-dot-empty'}
            key={key} cx={x(key)} cy={34 + row * ROW} r={4}><title>{watch.noun} · {label}</title></circle>)}
        </g>)}
      </>;
    }}</Plot>
  </Chart>;
}

function HowWatchful({ watches }: { watches: Watch[] }) {
  const order = watches.filter((watch) => watch.cadence != null).sort((a, b) => {
    return cadences.indexOf(a.cadence!) - cadences.indexOf(b.cadence!) || a.noun.localeCompare(b.noun);
  });
  const omitted = watches.filter((watch) => watch.cadence == null);
  return <Chart title="How watchful" subtitle="Stated update cadence."
    headers={['Watch', 'Cadence', 'Latest data']}
    rows={[...order, ...omitted].map((watch) =>
      [watch.name, watch.cadence ? cadenceNames[watch.cadence] : 'Unverified', watch.audit.latest_data ?? 'Unverified'])}>
    <Plot label="How watchful" minWidth={650} height={order.length * ROW + 47}>{(width) => {
      const x = scalePoint(cadences, [LEFT + 44, width - 32]);
      return <>
        {cadences.map((cadence) => <g key={cadence}>
          <text x={x(cadence)} y={16} text-anchor="middle">{cadenceNames[cadence]}</text>
          <line class="axis-line" x1={x(cadence)} x2={x(cadence)} y1={26} y2={order.length * ROW + 25} />
        </g>)}
        {order.map((watch, row) => <g key={watch.id}>
          <text x={LEFT - 11} y={40 + row * ROW} text-anchor="end">{watch.noun}</text>
          <circle class="chart-dot" cx={x(watch.cadence!)} cy={36 + row * ROW} r={5} />
        </g>)}
      </>;
    }}</Plot>
    {omitted.length > 0 && <p class="chart-note">The plot leaves out {omitted.map(({ noun }) => noun).join(', ')}.
      Their update cadence is unverified. The data table includes every Watch.</p>}
  </Chart>;
}

function WhoWatches({ watches }: { watches: Watch[] }) {
  const counts = new Map<string, number>();
  for (const watch of watches) {
    for (const operator of new Set(watch.operators.filter(({ role }) => role !== 'funder').map(({ name }) => name))) {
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
  </Chart>;
}

export function Charts({ watches, earliest }: { watches: Watch[]; earliest: number }) {
  return <section id="state" class="content-section">
    <SectionHeading title="State of the Watches" />
    <div class="charts">
      <WatchesOverTime watches={watches} earliest={earliest} />
      <HowGlobal watches={watches} />
      <SensorDiet watches={watches} />
      <HowWatchful watches={watches} />
      <WhoWatches watches={watches} />
    </div>
  </section>;
}
