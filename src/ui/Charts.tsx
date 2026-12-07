import { scaleLinear, scalePoint } from 'd3-scale';
import type { ComponentChildren } from 'preact';
import { cadenceNames, cadences, sensorNames, type Watch } from '../data/types';
import { isAlive } from '../globe/grid';
import { CURRENT_YEAR } from '../state';
import { percent, SectionHeading } from './common';

const WIDTH = 640;
const LEFT = 121;
const RIGHT = WIDTH - 30;
const ROW = 26;
type Row = (string | number)[];

function Chart({ title, subtitle, height, wide, headers, rows, children }: {
  title: string; subtitle: string; height: number; wide?: boolean; headers: string[]; rows: Row[]; children: ComponentChildren;
}) {
  return <figure class={`chart ${wide ? 'wide' : ''}`}>
    <figcaption><h3>{title}</h3><p>{subtitle}</p></figcaption>
    <div class="chart-scroll">
      <svg viewBox={`0 0 ${WIDTH} ${height}`} role="img" aria-label={`${title}. ${subtitle}`}>
        {children}
      </svg>
    </div>
    <details><summary>View data table</summary><div class="table-scroll"><table>
      <thead><tr>{headers.map((header) => <th key={header} scope="col">{header}</th>)}</tr></thead>
      <tbody>{rows.map(([first, ...row], i) => <tr key={i}><th scope="row">{first}</th>
        {row.map((value, j) => <td key={j}>{value}</td>)}</tr>)}</tbody>
    </table></div></details>
  </figure>;
}

function WatchesOverTime({ watches, earliest }: { watches: Watch[]; earliest: number }) {
  const series = Array.from({ length: CURRENT_YEAR - earliest + 1 }, (_, i) => ({
    year: earliest + i,
    count: watches.filter((watch) => isAlive(watch, earliest + i)).length,
  }));
  const base = 116;
  const x = scaleLinear([earliest, Math.max(earliest + 1, CURRENT_YEAR)], [35, RIGHT]);
  const y = scaleLinear([0, Math.max(1, ...series.map(({ count }) => count))], [base, 12]).nice();
  const line = series.map(({ year, count }, i) => i ? `H${x(year)}V${y(count)}` : `M${x(year)},${y(count)}`).join('');
  const ticks = earliest === CURRENT_YEAR ? [earliest] : [...new Set([earliest, ...x.ticks(6).filter((t) => t > earliest + 1 && t < CURRENT_YEAR - 1), CURRENT_YEAR])];
  const last = series.at(-1)!;
  return <Chart title="Watches over time" subtitle="Strict entries alive in each year." height={143} wide
    headers={['Year', 'Watches alive']} rows={series.map(({ year, count }) => [year, count])}>
    {y.ticks(4).filter(Number.isInteger).map((tick) => <g key={tick}>
      <line class="axis-line" x1={35} x2={RIGHT} y1={y(tick)} y2={y(tick)} />
      <text x={28} y={y(tick) + 4} text-anchor="end">{tick}</text>
    </g>)}
    <path class="area" d={`${line}V${base}H35Z`} />
    <path class="step" d={line} />
    <circle cx={x(last.year)} cy={y(last.count)} r="3.3" class="chart-dot" />
    {ticks.map((tick) => <text key={tick} x={x(tick)} y={base + 19} text-anchor="middle">{tick}</text>)}
  </Chart>;
}

function HowGlobal({ watches }: { watches: Watch[] }) {
  const sorted = [...watches].sort((a, b) => (b.audit.planet_share?.value ?? -1) - (a.audit.planet_share?.value ?? -1));
  const x = scaleLinear([0, 1], [0, 292]);
  const domain = (watch: Watch) => watch.audit.domain_share
    ? `${percent(watch.audit.domain_share.value)} of ${watch.audit.domain_share.of}` : '—';
  return <Chart title="How global" subtitle="Footprint share of Earth’s surface and of the monitored domain." height={sorted.length * ROW + 24}
    headers={['Watch', 'Planet share', 'Domain share']}
    rows={sorted.map((watch) => [watch.name, watch.audit.planet_share ? percent(watch.audit.planet_share.value) : 'Unverified', domain(watch)])}>
    {sorted.map((watch, row) => {
      const y = 17 + row * ROW;
      const value = watch.audit.planet_share?.value;
      const width = value == null ? 0 : x(value);
      return <g key={watch.id}>
        <title>{`${watch.name}: ${value == null ? 'Unverified' : percent(value)} · ${domain(watch)}`}</title>
        <text x={LEFT - 11} y={y + 4} text-anchor="end">{watch.noun}</text>
        <rect class="bar-track" x={LEFT} y={y - 5} width={292} height={10} rx={2} />
        {value != null && <rect class="bar" x={LEFT} y={y - 5} width={value > 0 ? Math.max(1, width) : 0} height={10} rx={2} />}
        <text x={LEFT + 303} y={y + 4}>{value == null ? 'Unverified' : percent(value)}</text>
        {watch.audit.domain_share && <text x={LEFT + 368} y={y + 4}>{domain(watch)}</text>}
      </g>;
    })}
  </Chart>;
}

function SensorDiet({ watches }: { watches: Watch[] }) {
  const sensors = Object.entries(sensorNames);
  const x = scalePoint(sensors.map(([key]) => key), [LEFT + 30, RIGHT]);
  const order = [...watches].sort((a, b) => a.noun.localeCompare(b.noun));
  return <Chart title="Sensor diet" subtitle="Instruments and other inputs listed for each Watch." height={order.length * ROW + 43}
    headers={['Watch', ...sensors.map(([, label]) => label)]}
    rows={order.map((watch) => [watch.name, ...sensors.map(([sensor]) => watch.sensors.some((value) => value === sensor) ? 'Yes' : '—')])}>
    {sensors.map(([key, label]) => <text key={key} x={x(key)} y={17} text-anchor="middle">{label}</text>)}
    {order.map((watch, row) => <g key={watch.id}>
      <text x={LEFT - 11} y={38 + row * ROW} text-anchor="end">{watch.noun}</text>
      {sensors.map(([key, label]) => <circle class={watch.sensors.some((value) => value === key) ? 'chart-dot' : 'chart-dot-empty'}
        key={key} cx={x(key)} cy={34 + row * ROW} r={4}><title>{watch.noun} · {label}</title></circle>)}
    </g>)}
  </Chart>;
}

function HowWatchful({ watches }: { watches: Watch[] }) {
  const order = watches.filter((watch) => watch.cadence != null).sort((a, b) => {
    return cadences.indexOf(a.cadence!) - cadences.indexOf(b.cadence!) || a.noun.localeCompare(b.noun);
  });
  const x = scalePoint(cadences, [LEFT + 32, RIGHT - 8]);
  const data = [...order, ...watches.filter((watch) => watch.cadence == null)];
  return <Chart title="How watchful" subtitle="Stated update cadence." height={order.length * ROW + 47}
    headers={['Watch', 'Cadence', 'Latest data']}
    rows={data.map((watch) => [watch.name, watch.cadence ? cadenceNames[watch.cadence] : 'Unverified', watch.audit.latest_data ?? 'Unverified'])}>
    {cadences.map((cadence) => <g key={cadence}>
      <text x={x(cadence)} y={16} text-anchor="middle">{cadenceNames[cadence]}</text>
      <line class="axis-line" x1={x(cadence)} x2={x(cadence)} y1={26} y2={order.length * ROW + 25} />
    </g>)}
    {order.map((watch, row) => <g key={watch.id}>
      <text x={LEFT - 11} y={40 + row * ROW} text-anchor="end">{watch.noun}</text>
      <circle class="chart-dot" cx={x(watch.cadence!)} cy={36 + row * ROW} r={5} />
    </g>)}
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
  const x = scaleLinear([0, Math.max(1, ...counts.values())], [0, 220]);
  return <Chart title="Who watches" subtitle="Lead and partner operators ranked by number of Watches." height={rows.length * ROW + 24}
    headers={['Operator', 'Watches']} rows={rows}>
    {rows.map(([name, count], row) => {
      const y = 17 + row * ROW;
      return <g key={name}>
        <title>{name}</title>
        <text x={329} y={y + 4} text-anchor="end">{name.length > 52 ? name.slice(0, 51) + '…' : name}</text>
        <rect class="bar" x={341} y={y - 5} width={x(count)} height={10} rx={2} />
        <text x={352 + x(count)} y={y + 4}>{count}</text>
      </g>;
    })}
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
