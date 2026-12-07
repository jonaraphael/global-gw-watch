import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { clamp } from '../globe/grid';
import { CURRENT_YEAR, type State } from '../state';

export function TimeBar({ state }: { state: State }) {
  const [play, setPlay] = useState(false);
  const gesture = useRef<{ id: number; x: number; y: number; intent?: 'horizontal' | 'vertical' }>();
  const year = state.view.value.year;
  const count = state.alive.value.length;
  const events = useMemo(() => {
    const timeline = new Map<number, string[]>();
    const add = (year: number, description: string) => timeline.set(year, [...timeline.get(year) ?? [], description]);
    for (const watch of state.watches) {
      if (watch.launched != null && !watch.predecessor) add(watch.launched, `${watch.noun} launches`);
      if (watch.ended == null) continue;
      const next = state.watches.find(({ id }) => id === watch.successor);
      add(watch.ended, next ? `${watch.noun} → ${next.noun}` : `${watch.noun} ends`);
    }
    return Array.from(timeline, ([year, names]) => ({ year, names })).sort((a, b) => a.year - b.year);
  }, [state]);
  const first = events[0];
  const last = events.at(-1);
  const nearest = events.reduce((best, event) => Math.abs(event.year - year) <= Math.abs(best.year - year) ? event : best, first);
  const span = Math.max(1, CURRENT_YEAR - state.earliest);
  const position = (y: number) => (y - state.earliest) / span * 100;
  const eventLabel = (event?: typeof first) => event ? `${event.year} ${event.names[0]}${event.names.length > 1 ? ` +${event.names.length - 1}` : ''}` : '';
  useEffect(() => {
    if (!play) return;
    const timer = window.setInterval(() => {
      const current = state.view.peek().year;
      if (current >= CURRENT_YEAR) setPlay(false);
      else {
        state.update({ year: current + 1 });
        if (current + 1 === CURRENT_YEAR) setPlay(false);
      }
    }, 600);
    return () => window.clearInterval(timer);
  }, [play, state]);

  return <section class="time-bar" aria-label="Observation timeline">
    <button type="button" aria-label={play ? 'Pause timeline' : 'Play timeline'} class="play"
      disabled={state.earliest >= CURRENT_YEAR} onClick={() => {
        if (!play && year >= CURRENT_YEAR) state.update({ year: state.earliest });
        setPlay(!play);
      }}>{play ? 'Ⅱ' : '▶'}</button>
    <div class="time-track">
      <div class="time-top"><label for="watch-year">Observation year</label>
        {nearest && nearest !== first && nearest !== last && <span title={nearest.names.join(', ')}>{eventLabel(nearest)}</span>}
        <output for="watch-year">{year}</output>
      </div>
      <div class="slider-frame">
        <div class="tick-track" aria-hidden="true">{events.map((event) => <i key={event.year}
          style={{ left: `${position(event.year)}%` }} title={`${event.year} · ${event.names.join(', ')}`} />)}</div>
        <input id="watch-year" type="range" min={state.earliest} max={CURRENT_YEAR} value={year}
          aria-valuetext={nearest?.year === year ? `${year}, ${nearest.names.join(', ')}` : String(year)}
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
              if (Math.max(dx, dy) < 8) return;
              start.intent = dx > dy ? 'horizontal' : 'vertical';
              if (start.intent === 'vertical') return;
            }
            const { left, width } = event.currentTarget.getBoundingClientRect();
            const next = state.earliest + Math.round(clamp((event.clientX - left - 7) / (width - 14), 0, 1) * span);
            setPlay(false);
            if (next !== state.view.peek().year) state.update({ year: next });
          }}
          onPointerUp={() => { gesture.current = undefined; }}
          onPointerCancel={() => { gesture.current = undefined; }} />
      </div>
      <div class="time-labels">
        <span title={first?.names.join(', ')}>{eventLabel(first) || state.earliest}</span>
        {last !== first && <span title={last?.names.join(', ')}>{eventLabel(last)}</span>}
      </div>
    </div>
    <p class="watch-count" aria-live={play ? 'off' : 'polite'}>
      <strong>{count} {count === 1 ? 'Watch' : 'Watches'}</strong><span>under observation in {year}</span>
    </p>
  </section>;
}
