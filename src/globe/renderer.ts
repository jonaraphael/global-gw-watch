import type { View } from '../state';
import { HEIGHT, LAND, OCEAN, popcount, PREVIEW, radians, RAMP, SINGLE, UNWATCHED, WIDTH, type Grid } from './grid';
import fragmentSource from './shader.frag?raw';

export interface Frame {
  width: number;
  height: number;
  radius: number;
  dpr: number;
}
export interface Paint { mask: number; preview: number; single: boolean; unwatched: boolean }

const vertexSource = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export function globeRenderer(canvas: HTMLCanvasElement, grid: Grid | null) {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: false });
  if (!gl) return null;
  function compile(type: number, source: string) {
    const shader = gl!.createShader(type)!;
    gl!.shaderSource(shader, source);
    gl!.compileShader(shader);
    if (!gl!.getShaderParameter(shader, gl!.COMPILE_STATUS)) {
      const message = gl!.getShaderInfoLog(shader);
      gl!.deleteShader(shader);
      throw new Error(message ?? 'Could not compile the globe shader.');
    }
    return shader;
  }

  const program = gl.createProgram()!;
  const vertex = compile(gl.VERTEX_SHADER, vertexSource);
  const fragment = compile(gl.FRAGMENT_SHADER, fragmentSource);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'Could not link the globe shader.');
  gl.useProgram(program);
  const uniform = (name: string) => gl.getUniformLocation(program, name);
  const viewport = uniform('uViewport');
  const radius = uniform('uRadius');
  const center = uniform('uCenter');
  const mask = uniform('uMask');
  const preview = uniform('uPreview');
  const single = uniform('uSingle');
  const unwatched = uniform('uUnwatched');

  const texture = (unit: number, internal: number, format: number, type: number, bytes: ArrayBufferView) => {
    const slot = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, slot);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, WIDTH, HEIGHT, 0, format, type, bytes);
    return slot;
  };
  const coverage = texture(0, gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT, grid?.coverage ?? new Uint32Array(WIDTH * HEIGHT));
  const land = texture(1, gl.R8, gl.RED, gl.UNSIGNED_BYTE, grid?.land ?? new Uint8Array(WIDTH * HEIGHT));
  gl.uniform1i(uniform('uCoverage'), 0);
  gl.uniform1i(uniform('uLand'), 1);
  return {
    draw(frame: Frame, view: View, paint: Paint) {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(viewport, canvas.width, canvas.height);
      gl.uniform1f(radius, frame.radius * frame.dpr);
      gl.uniform2f(center, view.center[0] * radians, view.center[1] * radians);
      gl.uniform1ui(mask, paint.mask);
      gl.uniform1ui(preview, paint.preview);
      gl.uniform1i(single, Number(paint.single));
      gl.uniform1i(unwatched, Number(paint.unwatched));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    },
    dispose() {
      gl.deleteTexture(coverage);
      gl.deleteTexture(land);
      gl.deleteProgram(program);
    },
  };
}

const rgb = (hex: string) => [1, 3, 5].map((index) => Number.parseInt(hex.slice(index, index + 2), 16));
const palette = RAMP.map(rgb);
const ocean = rgb(OCEAN), ground = rgb(LAND), warm = rgb(UNWATCHED), highlight = rgb(PREVIEW), solo = rgb(SINGLE);
const mix = (from: number, to: number, value: number) => from + (to - from) * value;

export function flatRenderer(context: CanvasRenderingContext2D, grid: Grid | null) {
  const buffer = document.createElement('canvas');
  buffer.width = WIDTH;
  buffer.height = HEIGHT;
  const pixels = buffer.getContext('2d')!;
  const image = pixels.createImageData(WIDTH, HEIGHT);
  let previous = '';
  return (frame: Frame, view: View, paint: Paint) => {
    const style = `${paint.mask}/${paint.preview}/${paint.single}/${paint.unwatched}`;
    if (style !== previous) {
      previous = style;
      const output = image.data;
      for (let cell = 0, pixel = 0; cell < WIDTH * HEIGHT; cell++, pixel += 4) {
        const ratio = (grid?.land[cell] ?? 0) / 255;
        const bits = grid?.coverage[cell] ?? 0;
        const count = popcount(bits & paint.mask);
        const ramp = count && !paint.unwatched ? (paint.single ? solo : palette[Math.min(count, 6) - 1]) : null;
        for (let channel = 0; channel < 3; channel++) {
          let color = ramp?.[channel] ?? mix(ocean[channel], ground[channel], ratio);
          if (paint.unwatched && count === 0) color = mix(color, warm[channel], 0.66);
          if (bits & paint.preview) color = highlight[channel];
          output[pixel + channel] = color;
        }
        output[pixel + 3] = 255;
      }
      pixels.putImageData(image, 0, 0);
    }
    const tileWidth = Math.PI * 2 * frame.radius;
    const tileHeight = Math.PI * frame.radius;
    const left = frame.width / 2 - tileWidth * (view.center[0] + 180) / 360;
    const top = frame.height / 2 - tileHeight * (90 - view.center[1]) / 180;
    context.imageSmoothingEnabled = false;
    for (let x = left - tileWidth; x <= frame.width; x += tileWidth) {
      if (x + tileWidth >= 0) context.drawImage(buffer, x, top, tileWidth, tileHeight);
    }
  };
}
