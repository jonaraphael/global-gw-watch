import type { State } from '../state';
import { clamp, wrap } from './grid';

type Point = [number, number];
export interface Controls {
  radius: () => number;
  probe: (x: number, y: number) => void;
  hover: (x: number, y: number) => void;
  leave: () => void;
  moving: (moving: boolean) => void;
  rememberCenter: () => void;
}

export function interact(element: HTMLElement, state: State, controls: Controls) {
  const pointers = new Map<number, Point>();
  let down: Point | null = null;
  let dragged = false;
  let ignoredTouch = false;
  let clickTimer: number | undefined;
  let settleTimer: number | undefined;
  const touchLayout = matchMedia('(max-width: 1023px)');
  const location = (event: { clientX: number; clientY: number }): Point => {
    const rect = element.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  };
  const zoom = (ratio: number, save = true) => state.update({ zoom: clamp(state.view.peek().zoom * ratio, 1, 8) }, save);
  const settle = () => {
    window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => controls.moving(false), 110);
  };

  const onDown = (event: PointerEvent) => {
    if (event.button !== 0) return;
    if (event.pointerType !== 'touch') controls.rememberCenter();
    element.setPointerCapture(event.pointerId);
    const point: Point = [event.clientX, event.clientY];
    if (pointers.size === 0) {
      down = point;
      dragged = false;
      ignoredTouch = false;
    } else {
      controls.rememberCenter();
      dragged = true;
      ignoredTouch = false;
    }
    pointers.set(event.pointerId, point);
  };
  const onMove = (event: PointerEvent) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      if (event.pointerType !== 'touch') controls.hover(...location(event));
      return;
    }
    const point: Point = [event.clientX, event.clientY];
    const other = pointers.size > 1 ? [...pointers].find(([id]) => id !== event.pointerId)?.[1] : null;
    pointers.set(event.pointerId, point);
    if (!dragged && down) {
      const dx = Math.abs(point[0] - down[0]), dy = Math.abs(point[1] - down[1]);
      if (event.pointerType === 'touch' && touchLayout.matches) {
        if (ignoredTouch || (dx < 8 && dy < 8)) return;
        if (dy > dx) {
          ignoredTouch = true;
          return;
        }
      } else if (Math.hypot(dx, dy) < 4) return;
      controls.rememberCenter();
    }
    dragged = true;
    controls.moving(true);
    controls.leave();
    if (other) {
      const before = Math.hypot(previous[0] - other[0], previous[1] - other[1]);
      const after = Math.hypot(point[0] - other[0], point[1] - other[1]);
      if (before > 0 && after > 0) zoom(after / before, false);
    } else {
      const { center } = state.view.peek();
      const speed = 62 / Math.max(1, controls.radius());
      state.update({ center: [wrap(center[0] - (point[0] - previous[0]) * speed),
        clamp(center[1] + (point[1] - previous[1]) * speed, -90, 90)] }, false);
    }
  };
  const onUp = (event: PointerEvent) => {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) return;
    controls.moving(false);
    if (dragged) {
      state.sync();
      return;
    }
    if (ignoredTouch) return;
    const point = location(event);
    if (event.pointerType === 'touch') {
      controls.rememberCenter();
      controls.probe(...point);
      return;
    }
    if (clickTimer !== undefined) return;
    clickTimer = window.setTimeout(() => {
      clickTimer = undefined;
      controls.rememberCenter();
      controls.probe(...point);
    }, 500);
  };
  const onCancel = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (!pointers.size) {
      controls.moving(false);
      if (dragged) state.sync();
    }
  };
  const onDouble = (event: MouseEvent) => {
    event.preventDefault();
    window.clearTimeout(clickTimer);
    clickTimer = undefined;
    controls.rememberCenter();
    zoom(1.5);
  };
  const onWheel = (event: WheelEvent) => {
    if (touchLayout.matches && !event.ctrlKey) return;
    event.preventDefault();
    controls.rememberCenter();
    controls.moving(true);
    zoom(Math.exp(-clamp(event.deltaY * (event.deltaMode === 1 ? 16 : 1), -180, 180) * 0.002));
    settle();
  };
  const onKey = (event: KeyboardEvent) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    controls.rememberCenter();
    const view = state.view.peek();
    const [lon, lat] = view.center;
    const step = 10 / view.zoom;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }[event.key];
    if (delta) {
      state.update({ center: [wrap(lon + delta[0]), clamp(lat + delta[1], -90, 90)] });
    } else if (event.key === 'Enter') {
      state.selectProbe(view.center);
    } else {
      zoom(event.key === '-' ? 1 / 1.4 : 1.4);
    }
  };

  element.addEventListener('pointerdown', onDown);
  element.addEventListener('pointermove', onMove);
  element.addEventListener('pointerup', onUp);
  element.addEventListener('pointercancel', onCancel);
  element.addEventListener('pointerleave', controls.leave);
  element.addEventListener('dblclick', onDouble);
  element.addEventListener('wheel', onWheel, { passive: false });
  element.addEventListener('keydown', onKey);
  return () => {
    window.clearTimeout(settleTimer);
    window.clearTimeout(clickTimer);
    element.removeEventListener('pointerdown', onDown);
    element.removeEventListener('pointermove', onMove);
    element.removeEventListener('pointerup', onUp);
    element.removeEventListener('pointercancel', onCancel);
    element.removeEventListener('pointerleave', controls.leave);
    element.removeEventListener('dblclick', onDouble);
    element.removeEventListener('wheel', onWheel);
    element.removeEventListener('keydown', onKey);
  };
}
