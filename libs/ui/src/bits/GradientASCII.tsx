// From React Bits' Gradient ASCII (reactbits.dev, MIT + Commons Clause),
// adapted for tukod: a glow over a dark horizon with letters set in it, in
// plain WebGL. The letters scramble where the pointer goes, and a press sends
// a wave of scrambling out. It has the original's Horizon shape alone, and
// its colours are the caller's, with none of the blues the original comes
// with. With reduced motion, the person's or the system's, it is one still
// frame. It pauses while the window is hidden, and frees its WebGL context
// when it goes.
import {useEffect, useRef, useState} from 'react';
import {cn} from '../utils/cn';
import {prefersReducedMotion} from '../utils/motion';

export interface GradientASCIIProps {
  /**
   * Each as `#rrggbb`, like a role's from `useRoleColor`: the horizon's edge,
   * the light at the top, then out from it to the corners.
   */
  colors: readonly [string, string, string, string];
  /** Draws for a light page: the letters are ink instead of light. */
  lightMode?: boolean;
  /** The letters, from the faintest light to the brightest. */
  characters?: string;
  /** How tall a letter's cell is, in pixels. */
  cellSize?: number;
  /** How many of the cells have a letter, from 0 to 1. */
  density?: number;
  glyphOpacity?: number;
  /** How strong the glow under the letters is. */
  gradientOpacity?: number;
  /** How much each letter glows itself. */
  glow?: number;
  /** How often a letter changes on its own. */
  flicker?: number;
  /** How gently the horizon fades, from 0 to 1. */
  softness?: number;
  /** How much the glow bends as it drifts. */
  flow?: number;
  /** How fast it all drifts; 0 holds it still. */
  speed?: number;
  grain?: number;
  /** How far from the pointer letters scramble, in heights of the canvas. */
  scrambleRadius?: number;
  /** The glow comes up once from the horizon, as it first shows. */
  intro?: boolean;
  className?: string;
}

/** Presses still spreading at once; the oldest goes first. */
const MAX_WAVES = 4;
/** Points of the pointer's trail; the oldest goes first. */
const MAX_TRAIL = 24;
/** In seconds. */
const WAVE_LIFE = 1.2;
const TRAIL_LIFE = 0.7;
const INTRO_DURATION = 2.4;
/** How far the pointer goes before it leaves another point. */
const TRAIL_STEP = 0.015;
/** A letter in the texture they are all drawn from; a cell has its shape. */
const LETTER_WIDTH = 60;
const LETTER_HEIGHT = 100;

const SCREEN_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  gl_Position = vec4(p, 0., 1.);
}`;

const HASH = `
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
`;

/** The glow, and beside it how far it has come up and how scrambled it is. */
const FIELD_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform float time;
uniform vec3 ramp[4];
uniform float softness;
uniform float flow;
uniform vec3 trail[${MAX_TRAIL}];
uniform float radius;
uniform vec4 waves[${MAX_WAVES}];
uniform float reveal;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outState;
${HASH}
vec2 hash22(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.103, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = dot(hash22(i), f);
  float b = dot(hash22(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
  float c = dot(hash22(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0));
  float d = dot(hash22(i + vec2(1.0, 1.0)), f - vec2(1.0, 1.0));
  return 0.5 + 0.5 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec3 labToRgb(vec3 lab) {
  float l = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  l = l * l * l;
  m = m * m * m;
  s = s * s * s;
  return vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  );
}

vec3 encode(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

// How lit the rim along the horizon is, the sky over it, and which of the two shows.
vec3 horizon(vec2 p, float aspect, out float order) {
  float span = 0.5 * max(aspect, 1.0);
  float x = p.x / span;
  float arch = -0.17 - 0.2 * x * x + 0.02 * sin(time * 0.6);
  float soft = mix(0.05, 0.22, softness);
  float edge = p.y - arch;
  float rim = 0.38 * smoothstep(-soft, 0.42, edge);
  vec2 sun = vec2(0.08 * sin(time * 0.31) * span, 0.58);
  float spread = length((p - sun) / vec2(0.95 * span, 0.75));
  float sky = mix(0.55, 1.0, smoothstep(0.2, 0.95, spread));
  order = clamp(edge * 1.3, 0.0, 1.0);
  return vec3(rim, sky, smoothstep(0.18, 0.62, edge));
}

vec4 tone(float t) {
  float x = smoothstep(0.3, 1.0, t) * 3.0;
  int index = int(floor(x));
  return vec4(mix(ramp[index], ramp[min(index + 1, 3)], fract(x)), smoothstep(0.0, 0.38, t));
}

void main() {
  float aspect = resolution.x / resolution.y;
  vec2 p = (gl_FragCoord.xy / resolution - 0.5) * vec2(aspect, 1.0);
  vec2 warp = vec2(
    noise(p * 1.6 + vec2(0.0, time * 0.3)),
    noise(p * 1.6 + vec2(4.3, -time * 0.24))
  ) - 0.5;
  float order;
  vec3 lit = horizon(p + warp * flow * 0.18, aspect, order);
  float shown = clamp((reveal * 1.45 - order) / 0.45, 0.0, 1.0);
  shown = shown * shown * (3.0 - 2.0 * shown);

  float scramble = 0.0;
  for (int i = 0; i < ${MAX_TRAIL}; i++) {
    if (trail[i].z <= 0.0) continue;
    vec2 d = p - trail[i].xy;
    scramble = max(scramble, trail[i].z * exp(-dot(d, d) / (radius * radius)));
  }
  for (int i = 0; i < ${MAX_WAVES}; i++) {
    if (waves[i].w <= 0.0) continue;
    float d = (length(p - waves[i].xy) - waves[i].z * 0.75) / 0.06;
    scramble = max(scramble, exp(-d * d) * waves[i].w);
  }

  vec2 t = clamp(lit.xy * mix(0.7, 1.0, shown), 0.0, 1.0);
  vec4 mixed = mix(tone(t.x), tone(t.y), lit.z);
  float alpha = mixed.a * shown;
  // Hides the steps between shades. It holds still, or letters would flip with it.
  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = clamp(vec4(encode(labToRgb(mixed.rgb)) * alpha + dither, alpha + dither), 0.0, 1.0);
  outState = vec4(shown, scramble, 0.0, 1.0);
}`;

const LETTERS = `
uniform sampler2D field;
uniform sampler2D state;
uniform sampler2D letters;
uniform vec2 resolution;
uniform vec2 cellSize;
uniform float count;
uniform float density;
uniform float opacity;
uniform float flicker;
uniform float clock;
uniform bool light;
${HASH}
vec4 letterAt(vec2 px) {
  // Whole cells about the middle, cut evenly at both sides.
  vec2 offset = (resolution - ceil(resolution / cellSize) * cellSize) / 2.0;
  vec2 coord = (px - offset) / cellSize;
  vec2 cell = floor(coord);
  vec2 local = coord - cell;
  vec2 uv = clamp(((cell + 0.5) * cellSize + offset) / resolution, 0.0, 1.0);
  vec4 glow = texture(field, uv);
  vec2 shown = texture(state, uv).rg;
  vec3 visible = light ? glow.rgb + (1.0 - glow.a) : glow.rgb;
  float luma = dot(visible, vec3(0.2126, 0.7152, 0.0722));
  float value = light ? clamp((1.0 - luma) * 1.5, 0.0, 1.0) : luma;
  float level = hash12(cell * 1.73 + 4.1);
  float tick = floor(clock * 9.0 + level * 9.0);
  float wobble = (hash12(cell * 2.31 + tick * 17.7) - 0.5) * flicker * 0.4 + (level - 0.5) * 0.1;
  float tone = clamp(pow(value, 0.75) + wobble, 0.0, 1.0);
  float index = floor(tone * (count - 1.0) + 0.5);
  float scramble = max(shown.g, 1.0 - shown.r);
  if (scramble > 0.02) {
    float turn = floor(clock * 20.0);
    if (hash12(cell * 3.7 + turn * 5.3) < scramble * 1.25) {
      index = 1.0 + floor(hash12(cell + turn * 1.37) * (count - 1.0));
    }
  }
  float present = step(hash12(cell), density * mix(1.0, 0.3 + tone * 1.1, 0.55));
  // The slope across cells, not within one, or its edges would blur.
  vec2 slope = vec2(coord.x / count, coord.y);
  float ink = textureGrad(letters, vec2((index + local.x) / count, 1.0 - local.y), dFdx(slope), dFdy(slope)).a;
  float alpha = opacity * present * smoothstep(0.03, 0.1, value) * ink * mix(1.0, 0.35 + 0.65 * level, 0.55);
  if (light) return vec4(visible * 0.8 * alpha, alpha);
  return vec4((glow.rgb * 0.55 + 0.03 * glow.a) * alpha, 0.6 * glow.a * alpha);
}
`;

/** The letters alone, small, to blur into their glow. */
const HALO_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 downscale;
out vec4 outColor;
${LETTERS}
void main() {
  outColor = letterAt(gl_FragCoord.xy * downscale);
}`;

const BLUR_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D source;
uniform vec2 resolution;
uniform vec2 direction;
out vec4 outColor;
void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  vec2 along = direction / resolution;
  outColor = texture(source, uv) * 0.2270270270
    + (texture(source, uv + along * 1.3846153846) + texture(source, uv - along * 1.3846153846)) * 0.3162162162
    + (texture(source, uv + along * 3.2307692308) + texture(source, uv - along * 3.2307692308)) * 0.0702702703;
}`;

const PAGE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D halo;
uniform float glowing;
uniform float gradient;
uniform float grain;
uniform float seed;
out vec4 outColor;
${LETTERS}
void main() {
  vec2 uv = gl_FragCoord.xy / resolution;
  vec4 base = texture(field, uv) * gradient;
  vec4 letter = letterAt(gl_FragCoord.xy);
  vec4 around = texture(halo, uv) * glowing;
  vec4 color = light ? letter + base * (1.0 - letter.a) : base + letter + around;
  if (light) color += around * 0.6 * (1.0 - color.a);
  color.a = clamp(color.a, 0.0, 1.0);
  float speck = hash12(gl_FragCoord.xy + seed * vec2(17.0, 59.0)) + hash12(gl_FragCoord.xy * 1.31 + seed * 7.0) - 1.0;
  color.rgb += speck * grain * (0.25 + color.a) * 0.5;
  outColor = vec4(clamp(color.rgb, 0.0, color.a), color.a);
}`;

interface Program {
  program: WebGLProgram;
  /** Where a uniform is, or `null` if the shaders don't use it. */
  at: (name: string) => WebGLUniformLocation | null;
}

/** Compiles and links the shaders, or gives `null` if the GPU refuses them. */
function createProgram(
  gl: WebGL2RenderingContext,
  fragment: string,
): Program | null {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, SCREEN_VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    return null;
  }
  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    let place = places.get(name);
    if (place === undefined) {
      place = gl.getUniformLocation(program, name);
      places.set(name, place);
    }
    return place;
  };
  return {program, at};
}

interface Target {
  framebuffer: WebGLFramebuffer;
  textures: WebGLTexture[];
  width: number;
  height: number;
}

/** Textures to draw into at once, `count` of them. */
function createTarget(gl: WebGL2RenderingContext, count: number): Target {
  return {
    framebuffer: gl.createFramebuffer(),
    textures: Array.from({length: count}, () => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return texture;
    }),
    width: 0,
    height: 0,
  };
}

function sizeTarget(
  gl: WebGL2RenderingContext,
  target: Target,
  width: number,
  height: number,
): void {
  target.width = Math.max(1, Math.round(width));
  target.height = Math.max(1, Math.round(height));
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  const places = target.textures.map((texture, i) => {
    const place = gl.COLOR_ATTACHMENT0 + i;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      target.width,
      target.height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );
    gl.framebufferTexture2D(gl.FRAMEBUFFER, place, gl.TEXTURE_2D, texture, 0);
    return place;
  });
  gl.drawBuffers(places);
}

/** Draws the letters in a row on the texture they are all taken from. */
function drawLetters(
  gl: WebGL2RenderingContext,
  texture: WebGLTexture,
  letters: readonly string[],
  fontFamily: string,
): void {
  const row = document.createElement('canvas');
  row.width = LETTER_WIDTH * letters.length;
  row.height = LETTER_HEIGHT;
  const context = row.getContext('2d')!;
  context.font = `300 ${LETTER_HEIGHT * 0.78}px ${fontFamily}`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#fff';
  letters.forEach((letter, i) => {
    context.fillText(letter, LETTER_WIDTH * (i + 0.5), LETTER_HEIGHT / 2 + 3);
  });
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, row);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(
    gl.TEXTURE_2D,
    gl.TEXTURE_MIN_FILTER,
    gl.LINEAR_MIPMAP_LINEAR,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

/** `#rrggbb` as red, green and blue from 0 to 1. */
function channels(hex: string): [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [
    ((value >> 16) & 255) / 255,
    ((value >> 8) & 255) / 255,
    (value & 255) / 255,
  ];
}

/** `#rrggbb` in OKLab, where the glow's colours blend evenly. */
function lab(hex: string): [number, number, number] {
  const [r, g, b] = channels(hex).map(value =>
    value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4,
  ) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Where the pointer was or pressed, in heights from the middle, and how many seconds ago. */
interface Mark {
  x: number;
  y: number;
  age: number;
}

/** Ages the marks by `dt`, dropping those past `life`; the newest is first. */
function age(marks: Mark[], dt: number, life: number): void {
  for (const mark of marks) mark.age += dt;
  while (marks.length > 0 && marks.at(-1)!.age > life) marks.pop();
}

/** Fills its parent, which needs `position: relative`; it never takes the pointer. */
export default function GradientASCII({
  colors,
  lightMode = false,
  characters = ' =+xX0S8#@',
  cellSize = 18,
  density = 0.8,
  glyphOpacity = 0.85,
  gradientOpacity = 0.9,
  glow = 0.2,
  flicker = 0.2,
  softness = 0.5,
  flow = 0.5,
  speed = 1,
  grain = 0.08,
  scrambleRadius = 0.1,
  intro = true,
  className,
}: GradientASCIIProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const redrawRef = useRef<() => void>(() => {});
  const [state, setState] = useState<
    'starting' | 'running' | 'still' | 'failed'
  >('starting');
  // The GPU can drop the context, as when it restarts: it starts over then.
  const [generation, setGeneration] = useState(0);
  const settings = {
    ramp: colors.flatMap(lab),
    lightMode,
    cellSize,
    density,
    glyphOpacity,
    gradientOpacity,
    glow,
    flicker,
    softness,
    flow,
    speed,
    grain,
    scrambleRadius,
    intro,
  };
  const settingsRef = useRef(settings);

  // A change, like another theme's colours, is drawn even while it is still.
  useEffect(() => {
    settingsRef.current = settings;
    redrawRef.current();
  });

  useEffect(() => {
    const canvas = canvasRef.current;
    const gl = canvas?.getContext('webgl2', {
      antialias: false,
      depth: false,
      stencil: false,
    });
    const fieldProgram = gl && createProgram(gl, FIELD_FRAGMENT);
    const haloProgram = gl && createProgram(gl, HALO_FRAGMENT);
    const blurProgram = gl && createProgram(gl, BLUR_FRAGMENT);
    const pageProgram = gl && createProgram(gl, PAGE_FRAGMENT);
    if (
      !canvas ||
      !gl ||
      !fieldProgram ||
      !haloProgram ||
      !blurProgram ||
      !pageProgram
    ) {
      setState('failed');
      return;
    }

    const field = createTarget(gl, 2);
    const halo = createTarget(gl, 1);
    const blurred = createTarget(gl, 1);
    const letters = Array.from(characters);
    const letterTexture = gl.createTexture();

    const system = window.matchMedia('(prefers-reduced-motion: reduce)');
    let still = prefersReducedMotion();
    const trail: Mark[] = [];
    const waves: Mark[] = [];
    const trailData = new Float32Array(MAX_TRAIL * 3);
    const waveData = new Float32Array(MAX_WAVES * 4);
    let resized = true;
    let frame: number | null = null;
    let last = 0;
    let ratio = 1;
    let time = 0;
    let clock = 0;
    let reveal = settingsRef.current.intro && !still ? 0 : 1;

    /** Moves everything on by `dt` seconds. */
    const step = (dt: number) => {
      const s = settingsRef.current;
      time += dt * s.speed * 0.5;
      clock += dt * Math.max(s.speed, 0.15);
      reveal = s.intro ? Math.min(1, reveal + dt / INTRO_DURATION) : 1;
      age(trail, dt, TRAIL_LIFE);
      age(waves, dt, WAVE_LIFE);
    };

    const draw = (now: number) => {
      frame = null;
      if (resized) {
        const {clientWidth: width, clientHeight: height} = canvas;
        // Nothing to draw on; it draws once it has a size.
        if (width === 0 || height === 0) return;
        ratio = Math.min(
          window.devicePixelRatio || 1,
          2,
          Math.sqrt(3_200_000 / (width * height)),
        );
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        sizeTarget(gl, field, canvas.width / 2, canvas.height / 2);
        sizeTarget(gl, halo, canvas.width / 4, canvas.height / 4);
        sizeTarget(gl, blurred, canvas.width / 4, canvas.height / 4);
        resized = false;
      }
      const s = settingsRef.current;
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      if (still) {
        reveal = 1;
        trail.length = 0;
        waves.length = 0;
      } else {
        step(dt);
      }
      // The grain moves as film's does, 24 times a second.
      const seed = Math.floor(clock * 24) % 97;
      trailData.fill(0);
      trail.forEach(({x, y, age: since}, i) => {
        trailData.set([x, y, (1 - since / TRAIL_LIFE) ** 2], i * 3);
      });
      waveData.fill(0);
      waves.forEach(({x, y, age: since}, i) => {
        const strength =
          Math.min(1, since / 0.08) * (1 - since / WAVE_LIFE) ** 2;
        waveData.set([x, y, since, strength], i * 4);
      });

      /** Draws the program over all of the target, or of the canvas. */
      const paint = (
        {program, at}: Program,
        target: Target | null,
        set: (at: Program['at']) => void,
      ) => {
        const {width, height} = target ?? canvas;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target?.framebuffer ?? null);
        gl.viewport(0, 0, width, height);
        gl.useProgram(program);
        gl.uniform2f(at('resolution'), width, height);
        set(at);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      const bind = (
        place: WebGLUniformLocation | null,
        unit: number,
        texture: WebGLTexture,
      ) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.uniform1i(place, unit);
      };
      const setLetters = (at: Program['at']) => {
        bind(at('field'), 0, field.textures[0]!);
        bind(at('state'), 1, field.textures[1]!);
        bind(at('letters'), 2, letterTexture);
        const height = s.cellSize * ratio;
        gl.uniform2f(at('resolution'), canvas.width, canvas.height);
        gl.uniform2f(
          at('cellSize'),
          (height * LETTER_WIDTH) / LETTER_HEIGHT,
          height,
        );
        gl.uniform1f(at('count'), letters.length);
        gl.uniform1f(at('density'), s.density);
        gl.uniform1f(at('opacity'), s.glyphOpacity);
        gl.uniform1f(at('flicker'), s.flicker);
        gl.uniform1f(at('clock'), clock);
        gl.uniform1i(at('light'), Number(s.lightMode));
      };

      paint(fieldProgram, field, at => {
        gl.uniform1f(at('time'), time);
        gl.uniform3fv(at('ramp'), s.ramp);
        gl.uniform1f(at('softness'), s.softness);
        gl.uniform1f(at('flow'), s.flow);
        gl.uniform3fv(at('trail'), trailData);
        gl.uniform1f(at('radius'), s.scrambleRadius);
        gl.uniform4fv(at('waves'), waveData);
        gl.uniform1f(at('reveal'), reveal);
      });
      paint(haloProgram, halo, at => {
        setLetters(at);
        gl.uniform2f(
          at('downscale'),
          canvas.width / halo.width,
          canvas.height / halo.height,
        );
      });
      for (const [from, to, x, y] of [
        [halo, blurred, 1, 0],
        [blurred, halo, 0, 1],
      ] as const) {
        paint(blurProgram, to, at => {
          bind(at('source'), 0, from.textures[0]!);
          gl.uniform2f(at('direction'), x, y);
        });
      }
      paint(pageProgram, null, at => {
        setLetters(at);
        bind(at('halo'), 3, halo.textures[0]!);
        gl.uniform1f(at('glowing'), s.glow);
        gl.uniform1f(at('gradient'), s.gradientOpacity);
        gl.uniform1f(at('grain'), s.grain);
        gl.uniform1f(at('seed'), seed);
      });

      if (!still) frame = requestAnimationFrame(draw);
    };

    const pause = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    /** Draws the next frame, and those after it unless it is still. */
    const redraw = () => {
      if (frame !== null || document.hidden || gl.isContextLost()) return;
      last = performance.now();
      frame = requestAnimationFrame(draw);
    };
    redrawRef.current = redraw;

    const onMotion = () => {
      still = prefersReducedMotion();
      setState(still ? 'still' : 'running');
      redraw();
    };
    const onVisibility = () => {
      if (document.hidden) pause();
      else redraw();
    };
    // The window's, since what is over it takes the pointer.
    const onPointer = (event: PointerEvent) => {
      if (still) return;
      const box = canvas.getBoundingClientRect();
      const x = (event.clientX - box.left) / box.width;
      const y = (event.clientY - box.top) / box.height;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return;
      const mark: Mark = {
        x: ((x - 0.5) * box.width) / box.height,
        y: 0.5 - y,
        age: 0,
      };
      if (event.type === 'pointerdown') {
        waves.unshift(mark);
        waves.length = Math.min(waves.length, MAX_WAVES);
        return;
      }
      const head = trail[0];
      if (head) {
        const gap = Math.hypot(mark.x - head.x, mark.y - head.y);
        if (gap < TRAIL_STEP) return;
        // A quick move skips far between events: it fills in the way there.
        const steps =
          head.age < 0.1 ? Math.min(6, Math.floor(gap / (TRAIL_STEP * 2))) : 0;
        for (let i = 1; i <= steps; i += 1) {
          const k = i / (steps + 1);
          trail.unshift({
            x: head.x + (mark.x - head.x) * k,
            y: head.y + (mark.y - head.y) * k,
            age: 0,
          });
        }
      }
      trail.unshift(mark);
      trail.length = Math.min(trail.length, MAX_TRAIL);
    };

    const {fontFamily} = getComputedStyle(canvas);
    drawLetters(gl, letterTexture, letters, fontFamily);
    let gone = false;
    // The font may only load now: until it has, another stands in for it.
    void document.fonts
      .load(`300 ${LETTER_HEIGHT}px ${fontFamily}`, characters)
      .then(loaded => {
        if (gone || loaded.length === 0) return;
        drawLetters(gl, letterTexture, letters, fontFamily);
        redraw();
      });

    const resize = new ResizeObserver(() => {
      resized = true;
      redraw();
    });
    resize.observe(canvas);
    // The person's own setting is on the page (utils/motion).
    const motion = new MutationObserver(onMotion);
    motion.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-motion'],
    });
    const listening = new AbortController();
    const {signal} = listening;
    system.addEventListener('change', onMotion, {signal});
    document.addEventListener('visibilitychange', onVisibility, {signal});
    window.addEventListener('pointermove', onPointer, {signal});
    window.addEventListener('pointerdown', onPointer, {signal});
    canvas.addEventListener(
      'webglcontextlost',
      event => {
        // Without this the browser never gives it back.
        event.preventDefault();
        pause();
      },
      {signal},
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => setGeneration(n => n + 1),
      {signal},
    );
    setState(still ? 'still' : 'running');
    redraw();

    return () => {
      gone = true;
      redrawRef.current = () => {};
      pause();
      listening.abort();
      resize.disconnect();
      motion.disconnect();
      for (const {program} of [
        fieldProgram,
        haloProgram,
        blurProgram,
        pageProgram,
      ]) {
        gl.deleteProgram(program);
      }
      for (const {framebuffer, textures} of [field, halo, blurred]) {
        gl.deleteFramebuffer(framebuffer);
        for (const texture of textures) gl.deleteTexture(texture);
      }
      gl.deleteTexture(letterTexture);
      // Gone from the page, not only starting over on the same canvas.
      if (!canvas.isConnected) {
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
    };
  }, [generation, characters]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-gradient-ascii={state}
      className={cn(
        'pointer-events-none absolute inset-0 size-full font-mono',
        className,
      )}
    />
  );
}
