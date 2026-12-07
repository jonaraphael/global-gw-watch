import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { JSX } from 'preact';
import { clamp, pauseYear, watchBit } from '../globe/grid';
import type { State } from '../state';

const TAP_SLOP = 8;
const THUMB_RADIUS = 7;

export function TimeBar({ state }: { state: State }) {
  const [play, setPlay] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number; intent?: 'horizontal' | 'vertical' }>();
  const { censusYear, censusChecked } = state;
  const year = state.viewYear.value;
  const operating = state.alive.value;
  const count = operating.length;
  const mapped = operating.filter((watch) => watchBit(watch)).length;
  const events = useMemo(() => {
    const timeline = new Map<number, { names: string[]; milestones: string[] }>();
    const add = (year: number, description: string, milestone = false) => {
      if (year < state.earliest || year > censusYear) return;
      const event = timeline.get(year) ?? { names: [], milestones: [] };
      (milestone ? event.milestones : event.names).push(description);
      timeline.set(year, event);
    };
    for (const watch of state.watches) {
      const name = state.labelFor(watch);
      if (watch.preview_on) add(Number(watch.preview_on.slice(0, 4)), `${name} preview`, true);
      if (watch.launched != null && !watch.predecessor) add(watch.launched, `${name} launches`);
      const pause = pauseYear(watch);
      if (pause != null) add(pause, `${watch.noun} pauses`, true);
      if (watch.ended != null) {
        const next = state.watches.find(({ id }) => id === watch.successor);
        add(watch.ended, next ? `${name} → ${state.labelFor(next)}` : `${name} ends`, Boolean(next));
      } else if (watch.last_verified) {
        add(watch.last_verified.year, `${name} last verified`, true);
      }
    }
    return Array.from(timeline, ([year, { names, milestones }]) => ({ year, names: [...milestones, ...names], milestones }))
      .sort((a, b) => a.year - b.year);
  }, [state]);
  const first = events[0];
  const last = events.at(-1);
  const nearest = events.reduce((best, event) => Math.abs(event.year - year) <= Math.abs(best.year - year) ? event : best, first);
  const span = Math.max(1, censusYear - state.earliest);
  const position = (y: number) => (y - state.earliest) / span * 100;
  const eventLabel = (event?: typeof first) => {
    if (!event) return '';
    if (event.milestones.length) return `${event.year} ${event.milestones.join(' · ')}`;
    return `${event.year} ${event.names[0]}${event.names.length > 1 ? ` +${event.names.length - 1}` : ''}`;
  };
  const selectTouchYear = (event: JSX.TargetedPointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const fraction = clamp((event.clientX - left - THUMB_RADIUS) / (width - 2 * THUMB_RADIUS), 0, 1);
    const next = state.earliest + Math.round(fraction * (censusYear - state.earliest));
    setPlay(false);
    if (next !== state.view.peek().year) state.update({ year: next });
  };
  useEffect(() => {
    if (!play) return;
    const timer = window.setInterval(() => {
      const current = state.view.peek().year;
      if (current >= censusYear) setPlay(false);
      else {
        state.update({ year: current + 1 });
        if (current + 1 === censusYear) setPlay(false);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [play, state]);

  return <section class="time-bar" aria-label="Watch operating timeline">
    <button type="button" aria-label={play ? 'Pause timeline' : 'Play timeline'} class="play"
      disabled={state.earliest >= censusYear} onClick={() => {
        if (!play && year >= censusYear) state.update({ year: state.earliest });
        setPlay(!play);
      }}>{play ? 'Ⅱ' : '▶'}</button>
    <div class="time-track">
      <div class="time-top"><label for="watch-year">Watch operating year</label>
        <output for="watch-year">{year}</output>
      </div>
      <div class="slider-frame">
        <div class="tick-track" aria-hidden="true">{events.map((event) => <i key={event.year}
          class={event.milestones.length ? 'milestone' : undefined} style={{ left: `${position(event.year)}%` }}
          title={`${event.year} · ${event.names.join(', ')}`} />)}</div>
        <input id="watch-year" type="range" min={state.earliest} max={censusYear} value={year}
          aria-valuetext={nearest?.year === year ? `${year}, ${nearest.names.join(', ')}` : String(year)}
          aria-describedby="time-footprints"
          style={{ '--progress': `${position(year)}%` }}
          onInput={(event) => { setPlay(false); state.update({ year: Number(event.currentTarget.value) }); }} />
        <div class="slider-touch" aria-hidden="true"
          onPointerDown={(event) => {
            if (event.pointerType !== 'touch' || !event.isPrimary) return;
            gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
          }}
          onPointerMove={(event) => {
            const start = gesture.current;
            if (!start || start.id !== event.pointerId || start.intent === 'vertical') return;
            if (!start.intent) {
              const dx = Math.abs(event.clientX - start.x), dy = Math.abs(event.clientY - start.y);
              if (Math.max(dx, dy) < TAP_SLOP) return;
              start.intent = dx > dy ? 'horizontal' : 'vertical';
              if (start.intent === 'vertical') return;
            }
            selectTouchYear(event);
          }}
          onPointerUp={(event) => {
            const start = gesture.current;
            if (!start || start.id !== event.pointerId) return;
            gesture.current = undefined;
            const distance = Math.max(Math.abs(event.clientX - start.x), Math.abs(event.clientY - start.y));
            if (!start.intent && distance < TAP_SLOP) selectTouchYear(event);
          }}
          onPointerCancel={(event) => { if (gesture.current?.id === event.pointerId) gesture.current = undefined; }} />
      </div>
      <div class="time-labels">
        <span title={first?.year === state.earliest ? first.names.join(', ') : undefined}>{state.earliest}</span>
        <span title={last?.year === censusYear ? last.names.join(', ') : undefined}>{censusYear}</span>
      </div>
      {nearest && <p class="time-event" title={nearest.names.join(', ')}>{eventLabel(nearest)}</p>}
      <div class="time-notes">
        <p class="census-date">Census year {censusYear} · checked <time dateTime={censusChecked}>{censusChecked}</time></p>
        <p class="time-note" id="time-footprints">Footprints use fixed snapshots.</p>
      </div>
    </div>
    <p class="watch-count" aria-live={play ? 'off' : 'polite'}>
      <strong>{count} {count === 1 ? 'Watch' : 'Watches'}</strong>
      <span>operating in {year}</span>
      <span>{mapped} mapped</span>
    </p>
  </section>;
}
