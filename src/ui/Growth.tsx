import { scaleLinear } from 'd3-scale';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { activeByYear, fitExponential, formatCount, HUMANS } from '../data/growth';
import type { Watch } from '../data/types';
import { CURRENT_YEAR } from '../state';
import { Out } from './common';

const HEIGHT = 240;
const TOP = 18;
const BOTTOM = 30;
const LEFT = 48;
const RIGHT = 22;
const HEADROOM = 1.25;
const DURATION = 4200;

const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
const plural = (count: number) => `${count} ${count === 1 ? 'Watch' : 'Watches'}`;

interface Props { watches: Watch[]; earliest: number; labelFor: (watch: Watch) => string }

export function WatchesOverTime({ watches, earliest, labelFor }: Props) {
  const series = useMemo(() => activeByYear(watches, earliest, CURRENT_YEAR), [watches, earliest]);
  const fit = useMemo(() => fitExponential(series), [series]);
  const crossing = fit ? fit.yearFor(HUMANS.value) : null;
  const endYear = crossing ?? CURRENT_YEAR;
  const crossingYear = crossing == null ? null : Math.floor(crossing);
  const observedTop = scaleLinear([0, Math.max(1, ...series.map(({ count }) => count))], [0, 1]).nice().domain()[1];

  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [progress, setProgress] = useState(0);
  const [target, setTarget] = useState<0 | 1>(0);
  const [hover, setHover] = useState<number | null>(null);
  const [spoken, setSpoken] = useState('');
  const current = useRef(0);
  const animation = useRef(0);

  useEffect(() => {
    const element = frame.current!;
    const observer = new ResizeObserver(() => setWidth(Math.max(280, element.clientWidth)));
    observer.observe(element);
    return () => { observer.disconnect(); cancelAnimationFrame(animation.current); };
  }, []);

  const run = (to: 0 | 1) => {
    setTarget(to);
    cancelAnimationFrame(animation.current);
    const from = current.current;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || from === to) {
      current.current = to;
      setProgress(to);
      return;
    }
    const start = performance.now();
    const duration = DURATION * Math.abs(to - from);
    const step = (now: number) => {
      const t = clamp01((now - start) / duration);
      current.current = from + (to - from) * ease(t);
      setProgress(current.current);
      if (t < 1) animation.current = requestAnimationFrame(step);
    };
    animation.current = requestAnimationFrame(step);
  };

  const right = width - RIGHT;
  const base = HEIGHT - BOTTOM;
  const xEnd = CURRENT_YEAR + (endYear - CURRENT_YEAR) * progress;
  const yTop = Math.max(observedTop, fit && progress > 0 ? fit.at(xEnd) * HEADROOM : 0);
  const x = scaleLinear([earliest, Math.max(earliest + 1, xEnd)], [LEFT, right]);
  const y = scaleLinear([0, yTop], [base, TOP]);
  const lastYear = Math.floor(xEnd);

  const step = series.map(({ year, count }, i) => `${i ? 'H' : 'M'}${x(year).toFixed(2)}${i ? 'V' : ','}${y(count).toFixed(2)}`).join('');
  const curve = fit && progress > 0 ? Array.from({ length: 181 }, (_, i) => {
    const year = earliest + (xEnd - earliest) * (i / 180);
    return `${i ? 'L' : 'M'}${x(year).toFixed(2)},${y(fit.at(year)).toFixed(2)}`;
  }).join('') : '';
  const xTicks = x.ticks(width < 520 ? 4 : 7).filter((tick) => Number.isInteger(tick) && x(tick) > LEFT + 42 && x(tick) < right - 42);
  const yTicks = y.ticks(4);
  const humansShown = HUMANS.value <= yTop;
  const finale = clamp01((progress - 0.92) / 0.08);
  const done = target === 1 && progress === 1;

  const readout = (year: number) => {
    const row = series.find((item) => item.year === year);
    const lines: string[] = [];
    if (row) lines.push(`${year}: ${plural(row.count)} operating`);
    else if (fit) lines.push(`${year}: ${formatCount(fit.at(year))} Watches projected`);
    if (row?.launched.length) {
      const names = row.launched.map(labelFor);
      lines.push(`Launched: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}`);
    }
    if (fit && progress > 0 && row) lines.push(`Exponential fit: ${formatCount(fit.at(year))}`);
    return lines;
  };

  const yearAt = (clientX: number, element: Element) => {
    const box = element.getBoundingClientRect();
    const year = Math.round(x.invert(((clientX - box.left) / box.width) * width));
    return Math.min(lastYear, Math.max(earliest, year));
  };
  const pointer = (event: PointerEvent) => setHover(yearAt(event.clientX, event.currentTarget as Element));
  const keys = (event: KeyboardEvent) => {
    const jump = event.shiftKey ? 10 : 1;
    const from = hover ?? Math.min(CURRENT_YEAR, lastYear);
    const next = event.key === 'ArrowLeft' ? from - jump : event.key === 'ArrowRight' ? from + jump :
      event.key === 'Home' ? earliest : event.key === 'End' ? lastYear : null;
    if (event.key === 'Escape') { setHover(null); return; }
    if (next == null) return;
    event.preventDefault();
    const year = Math.min(lastYear, Math.max(earliest, next));
    setHover(year);
    setSpoken(readout(year).join('. '));
  };

  const lines = hover == null ? null : readout(hover);
  const hoverRow = hover == null ? null : series.find((item) => item.year === hover);
  const hoverX = hover == null ? 0 : x(hover);
  const flip = hoverX > width * 0.6;

  return <figure class="chart wide growth-chart">
    <figcaption>
      <div>
        <h3>Watches over time</h3>
        <p>Watches operating in each year. Hover, tap or use the arrow keys to read a year.</p>
      </div>
      <button type="button" class="extrapolate" aria-pressed={target === 1} disabled={!fit}
        onClick={() => run(target === 1 ? 0 : 1)}>{target === 1 ? 'Reset' : 'Extrapolate'}</button>
    </figcaption>
    <div class="growth-plot" ref={frame} tabIndex={0} onKeyDown={keys} onBlur={() => setHover(null)}
      aria-label="Watches over time chart. Use the left and right arrow keys to read each year.">
      <svg width={width} height={HEIGHT} role="img" onPointerMove={pointer} onPointerDown={pointer}
        onPointerLeave={(event) => { if (event.pointerType === 'mouse') setHover(null); }}
        aria-label={`Watches over time: ${series[0]?.count ?? 0} in ${earliest}, ${series.at(-1)?.count ?? 0} in ${CURRENT_YEAR}.`}>
        <defs><clipPath id="growth-clip"><rect x={LEFT} y={0} width={right - LEFT} height={base} /></clipPath></defs>
        {yTicks.map((tick) => <g key={tick}>
          <line class="axis-line" x1={LEFT} x2={right} y1={y(tick)} y2={y(tick)} />
          <text x={LEFT - 7} y={y(tick) + 4} text-anchor="end">{formatCount(tick)}</text>
        </g>)}
        <text x={LEFT} y={base + 19} text-anchor="start">{earliest}</text>
        {xTicks.map((tick) => <text key={tick} x={x(tick)} y={base + 19} text-anchor="middle">{tick}</text>)}
        <text x={right} y={base + 19} text-anchor="end">{lastYear}</text>
        <g clip-path="url(#growth-clip)">
          <path class="area" d={`${step}V${base}H${LEFT}Z`} />
          <path class="step" d={step} />
          {curve && <path class="fit-line" d={curve} style={{ opacity: clamp01(progress / 0.04) }} />}
        </g>
        {humansShown && <g class="humans-line" style={{ opacity: finale }}>
          <line x1={LEFT} x2={right} y1={y(HUMANS.value)} y2={y(HUMANS.value)} />
          <text x={LEFT + 6} y={y(HUMANS.value) + 17}>{HUMANS.label} humans</text>
        </g>}
        {crossing != null && finale > 0 && <g class="growth-annotation" style={{ opacity: finale }}>
          <circle cx={x(crossing)} cy={y(HUMANS.value)} r={5} />
          <text class="annotation-title" x={x(crossing) - 10} y={y(HUMANS.value) - 22} text-anchor="end">Global Watcher Watch</text>
          <text x={x(crossing) - 10} y={y(HUMANS.value) - 7} text-anchor="end">{crossingYear}: one Watch per human</text>
        </g>}
        {series.length > 0 && progress === 0 && hover == null && <circle cx={x(CURRENT_YEAR)} cy={y(series.at(-1)!.count)} r="3.3" class="chart-dot" />}
        {hover != null && <g class="crosshair" pointer-events="none">
          <line x1={hoverX} x2={hoverX} y1={TOP} y2={base} />
          {hoverRow && <circle class="chart-dot" cx={hoverX} cy={y(hoverRow.count)} r={4.5} />}
          {fit && progress > 0 && <circle class="fit-dot" cx={hoverX} cy={y(Math.min(fit.at(hover), yTop))} r={4.5} />}
        </g>}
      </svg>
      {lines && <div class={`growth-tooltip ${flip ? 'flip' : ''}`} style={{ left: `${hoverX}px` }} aria-hidden="true">
        <strong>{lines[0]}</strong>
        {lines.slice(1).map((line) => <span key={line}>{line}</span>)}
      </div>}
      <span class="sr-only" aria-live="polite">{spoken}</span>
    </div>
    <ul class="growth-legend">
      <li><i class="key-step" />Operating Watches</li>
      {fit && progress > 0 && <li><i class="key-fit" />Exponential fit</li>}
    </ul>
    {fit && <p class="chart-note growth-result" aria-live="polite">{done ? <>
      The exponential fit to {earliest}–{CURRENT_YEAR} counts doubles every {fit.doublingYears.toFixed(1)} years and
      reaches {HUMANS.label} Watches in {crossingYear}. {HUMANS.note} <Out href={HUMANS.source}>Source ↗</Out>
    </> : ''}</p>}
    <details><summary>View data table</summary><div class="table-scroll"><table>
      <thead><tr><th scope="col">Year</th><th scope="col">Operating Watches</th><th scope="col">Launched</th></tr></thead>
      <tbody>{series.map(({ year, count, launched }) => <tr key={year}>
        <th scope="row">{year}</th><td>{count}</td><td>{launched.map(labelFor).join(', ') || '—'}</td>
      </tr>)}</tbody>
    </table></div></details>
  </figure>;
}
