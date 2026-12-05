// After React Bits' Faulty Terminal (reactbits.dev), in plain WebGL instead
// of OGL: rows of flickering glyphs on an old screen, with scanlines, a
// little glitch, and brighter glyphs around the pointer. It is calmer in
// the middle, so words over it read. With reduced motion it is one still frame.
import {useEffect, useRef, useState} from 'react';
import {cn} from '../utils/cn';
import {prefersReducedMotion} from '../utils/motion';

const VERTEX = `
attribute vec2 position;
void main() { gl_Position = vec4(position, 0.0, 1.0); }
`;

const FRAGMENT = `
precision mediump float;
uniform vec2 resolution;
uniform float time;
uniform vec2 pointer;
uniform vec3 tint;
uniform float brightness;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / resolution;
  vec2 cell = vec2(9.0, 15.0);
  vec2 grid = floor(frag / cell);
  vec2 inCell = fract(frag / cell);

  // Each glyph is a 3 x 5 pattern that changes now and then.
  float change = floor(time * (0.6 + hash(grid) * 2.4) + hash(grid.yx) * 17.0);
  vec2 bit = floor(inCell * vec2(3.0, 5.0));
  float lit = step(0.52, hash(bit + grid * 7.13 + change));
  float inside = step(0.18, inCell.x) * step(inCell.x, 0.82) * step(0.12, inCell.y) * step(inCell.y, 0.88);
  float present = step(0.4, hash(grid + floor(change * 0.25)));
  float glyph = lit * inside * present;

  float wave = 0.45 + 0.55 * sin(grid.y * 0.28 - time * 1.4 + hash(vec2(grid.x, 3.0)) * 6.2831);
  float scan = 0.82 + 0.18 * sin(frag.y * 3.14159);
  float flicker = 0.94 + 0.06 * sin(time * 53.0);
  float glitch = step(0.996, hash(vec2(floor(time * 9.0), grid.y)));
  float calm = smoothstep(0.08, 0.6, distance(uv, vec2(0.5, 0.55)));
  float near = 1.0 - smoothstep(0.0, 0.22, distance(uv, pointer));

  float v = glyph * wave * scan * flicker * (0.2 + 0.8 * calm) * brightness;
  v += glyph * near * 0.35;
  v *= 1.0 + glitch * 1.2;
  gl_FragColor = vec4(tint * v, v);
}
`;

export interface FaultyTerminalProps {
  /** A text colour class the glyphs take, like `text-muted`. */
  tone?: string;
  /** 0 to 1. */
  brightness?: number;
  className?: string;
}

/** Fills its parent, which needs `position: relative`; it never takes the pointer. */
export default function FaultyTerminal({
  tone = 'text-muted',
  brightness = 0.55,
  className,
}: FaultyTerminalProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<
    'starting' | 'running' | 'still' | 'failed'
  >('starting');

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const gl = canvas?.getContext('webgl', {antialias: false});
    if (!canvas || !parent || !gl) {
      setState('failed');
      return;
    }
    const shader = (type: number, source: string) => {
      const made = gl.createShader(type)!;
      gl.shaderSource(made, source);
      gl.compileShader(made);
      if (!gl.getShaderParameter(made, gl.COMPILE_STATUS)) {
        throw new Error(gl.getShaderInfoLog(made) ?? 'shader');
      }
      return made;
    };
    let program: WebGLProgram;
    try {
      program = gl.createProgram()!;
      gl.attachShader(program, shader(gl.VERTEX_SHADER, VERTEX));
      gl.attachShader(program, shader(gl.FRAGMENT_SHADER, FRAGMENT));
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        throw new Error(gl.getProgramInfoLog(program) ?? 'program');
      }
    } catch {
      setState('failed');
      return;
    }
    gl.useProgram(program);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    );
    const position = gl.getAttribLocation(program, 'position');
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const color = (getComputedStyle(canvas).color.match(/[\d.]+/g) ?? [])
      .slice(0, 3)
      .map(c => Number(c) / 255);
    gl.uniform3f(at('tint'), color[0] ?? 0.5, color[1] ?? 0.5, color[2] ?? 0.5);
    gl.uniform1f(at('brightness'), brightness);

    const pointer = {x: 0.5, y: 0.5};
    const onMove = (event: PointerEvent) => {
      const box = canvas.getBoundingClientRect();
      pointer.x = (event.clientX - box.left) / box.width;
      pointer.y = 1 - (event.clientY - box.top) / box.height;
    };
    parent.addEventListener('pointermove', onMove);

    const still = prefersReducedMotion();
    const start = performance.now();
    let frame: number | null = null;
    const draw = (now: number) => {
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const width = Math.max(1, Math.round(box.width * ratio));
      const height = Math.max(1, Math.round(box.height * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      gl.viewport(0, 0, width, height);
      gl.uniform2f(at('resolution'), width, height);
      gl.uniform1f(at('time'), still ? 4 : (now - start) / 1000);
      gl.uniform2f(at('pointer'), pointer.x, pointer.y);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      frame = still ? null : requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    setState(still ? 'still' : 'running');

    return () => {
      parent.removeEventListener('pointermove', onMove);
      if (frame !== null) cancelAnimationFrame(frame);
      gl.deleteProgram(program);
      gl.deleteBuffer(buffer);
    };
  }, [brightness]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-faulty-terminal={state}
      className={cn(
        'pointer-events-none absolute inset-0 size-full',
        tone,
        className,
      )}
    />
  );
}
