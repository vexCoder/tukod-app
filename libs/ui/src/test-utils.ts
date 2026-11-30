// Helpers for component tests that check what a component looks like.

/** A colour as red, green and blue from 0 to 255, and alpha from 0 to 1. */
type Rgba = [number, number, number, number];

/** A design colour, `#rrggbb` or `#rrggbbaa`, the way Chromium reports it: alpha to two places. */
export function rgb(hex: string): string {
  const [r, g, b, a] = fromHex(hex);
  if (hex.length === 9)
    return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})`;
  return `rgb(${r}, ${g}, ${b})`;
}

function fromHex(hex: string): Rgba {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map(i =>
    Number.parseInt(hex.slice(i, i + 2), 16),
  );
  const a = hex.length === 9 ? Number.parseInt(hex.slice(7, 9), 16) / 255 : 1;
  return [r, g, b, a];
}

/** OKLab to sRGB, from Björn Ottosson's definition of OKLab. */
function fromOklab(l: number, a: number, b: number): [number, number, number] {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const linear = [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ];
  const [r = 0, g = 0, bl = 0] = linear.map(c => {
    const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, v)) * 255);
  });
  return [r, g, bl];
}

/** A computed colour, as `rgb()`, `rgba()` or `oklab()` reports it. */
function parse(css: string): Rgba {
  const numbers = (css.match(/-?[\d.]+/g) ?? []).map(Number);
  if (css.startsWith('oklab')) {
    const [l = 0, a = 0, b = 0, alpha = 1] = numbers;
    return [...fromOklab(l, a, b), alpha];
  }
  const [r = 0, g = 0, b = 0, alpha = 1] = numbers;
  return [r, g, b, alpha];
}

/**
 * Whether a computed colour is the design's, to within a step of rounding:
 * Tailwind mixes `text-failed/80` in OKLab, which Chromium reports as is.
 */
export function sameColor(css: string, hex: string): boolean {
  const actual = parse(css);
  const wanted = fromHex(hex);
  return actual.every((c, i) =>
    i === 3
      ? Math.abs(c - (wanted[i] ?? 1)) <= 0.01
      : Math.abs(c - (wanted[i] ?? 0)) <= 1,
  );
}

/** The element's computed style. */
export function styleOf(element: Element): CSSStyleDeclaration {
  return getComputedStyle(element);
}

/**
 * Makes every frame take at least `ms`, like a busy machine, until the
 * returned function is called.
 */
export function slowFrames(ms: number): () => void {
  let slowing = true;
  const frame = () => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      // Busy, like a machine with more to do than this page.
    }
    if (slowing) requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  return () => {
    slowing = false;
  };
}
