import { readFileSync } from "node:fs";

// styles.css'teki renk değerlerini okur ve WCAG karşıtlığını hesaplar. Karşıtlık testi ve sahne
// kartının tarayıcı testi ikisi de buradan alır; değerler elle kopyalanmaz.

export type Rgba = { r: number; g: number; b: number; a: number };
export type Theme = Record<string, string>;

const css = () => readFileSync(new URL("../../src/web/styles.css", import.meta.url), "utf8");

function declarations(block: string): Theme {
  const out: Theme = {};
  for (const [, name, value] of block.matchAll(/--([a-z-]+):\s*([^;]+);/g)) out[name!] = value!.trim();
  return out;
}

/** Açık tema `:root`, koyu tema `prefers-color-scheme: dark` içindeki `:root` değerleri; koyu, açığın üstüne yazılır. */
export function themes(source = css()): { light: Theme; dark: Theme } {
  const light = source.match(/\n:root\s*\{([^}]*)\}/);
  const dark = source.match(/prefers-color-scheme:\s*dark\)\s*\{\s*:root\s*\{([^}]*)\}/);
  if (!light || !dark) throw new Error("styles.css içinde iki temanın :root bloğu bulunamadı");
  const base = declarations(light[1]!);
  return { light: base, dark: { ...base, ...declarations(dark[1]!) } };
}

export function parse(value: string): Rgba {
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1]!, 16);
    return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
  }
  const rgb = value.match(/^rgb\(\s*(\d+)\s+(\d+)\s+(\d+)\s*(?:\/\s*([\d.]+)\s*)?\)$/);
  if (rgb) return { r: +rgb[1]!, g: +rgb[2]!, b: +rgb[3]!, a: rgb[4] === undefined ? 1 : +rgb[4] };
  throw new Error(`Renk okunamadı: ${value}`);
}

/** Yarı saydam rengi altındaki opak rengin üstüne koyar. */
export function over(top: Rgba, below: Rgba): Rgba {
  const mix = (t: number, b: number) => t * top.a + b * (1 - top.a);
  return { r: mix(top.r, below.r), g: mix(top.g, below.g), b: mix(top.b, below.b), a: 1 };
}

function luminance({ r, g, b }: Rgba): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: Rgba, b: Rgba): number {
  if (a.a !== 1 || b.a !== 1) throw new Error("Karşıtlık opak renkler arasında hesaplanır");
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Bir temada adı verilen rengi çözer; `a/b` yazımı "a, b'nin üstünde" demektir (yarı saydam katmanlar için). */
export function resolve(theme: Theme, name: string): Rgba {
  const layers = name.split("/");
  let color = parse(need(theme, layers.at(-1)!));
  for (const layer of layers.slice(0, -1).reverse()) color = over(parse(need(theme, layer)), color);
  return color;
}

function need(theme: Theme, name: string): string {
  const value = theme[name];
  if (value === undefined) throw new Error(`styles.css'te --${name} yok`);
  return value;
}
