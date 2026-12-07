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
  let lastTouchTap = -Infinity;
  let settleTimer: number | undefined;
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
    controls.rememberCenter();
    element.setPointerCapture(event.pointerId);
    const point = location(event);
    if (pointers.size === 0) {
      down = point;
      dragged = false;
    } else {
      dragged = true;
      lastTouchTap = -Infinity;
    }
    pointers.set(event.pointerId, point);
  };
  const onMove = (event: PointerEvent) => {
    const point = location(event);
    const previous = pointers.get(event.pointerId);
    if (!previous) {
      controls.hover(...point);
      return;
    }
    const other = [...pointers].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, point);
    if (!dragged && down && Math.hypot(point[0] - down[0], point[1] - down[1]) < 4) return;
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
    const point = location(event);
    const now = performance.now();
    if (event.pointerType === 'touch' && now - lastTouchTap < 280) {
      zoom(1.5);
      lastTouchTap = -Infinity;
      return;
    }
    if (event.pointerType === 'touch') lastTouchTap = now;
    controls.probe(...point);
  };
  const onCancel = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    if (!pointers.size) {
      controls.moving(false);
      state.sync();
    }
  };
  const onDouble = (event: MouseEvent) => {
    event.preventDefault();
    controls.rememberCenter();
    zoom(1.5);
  };
  const onWheel = (event: WheelEvent) => {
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
