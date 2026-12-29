import { describe, expect, test } from "vitest";
import { type Rgba, resolve, themes } from "./colors.ts";

// Üç durum rengi (eksik, tamam, aşıldı) ve su kartının bardağı renk körlüğünde de birbirinden ayrılır. Durum hiçbir yerde yalnızca
// renkle söylenmez (işaret ve yazı hep yanında), bu yüzden sınır, işaretli kullanımın alt sınırıdır:
// OKLab'ta 0,06 (yan yana duran iki rengin seçilebildiği alt sınır; renkler 0,075 payla seçildi). Benzetim Machado ve arkadaşları (2009),
// tam şiddette; hesap doğrusal sRGB'de.

const SIMULATIONS = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
} as const;

const linear = (channel: number) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

function oklab([r, g, b]: number[]): number[] {
  const l = Math.cbrt(0.4122214708 * r! + 0.5363325363 * g! + 0.0514459929 * b!);
  const m = Math.cbrt(0.2119034982 * r! + 0.6806995451 * g! + 0.1073969566 * b!);
  const s = Math.cbrt(0.0883024619 * r! + 0.2817188376 * g! + 0.6299787005 * b!);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function seen({ r, g, b }: Rgba, matrix: readonly (readonly number[])[]): number[] {
  const rgb = [linear(r), linear(g), linear(b)];
  const simulated = matrix.map((row) => Math.min(1, Math.max(0, row.reduce((sum, k, i) => sum + k * rgb[i]!, 0))));
  return oklab(simulated);
}

const distance = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

const { light, dark } = themes();
const SETS = [
  ["açık tema çubuk dolguları", light, ["low-fill", "met-fill", "over-fill"]],
  ["koyu tema çubuk dolguları", dark, ["low-fill", "met-fill", "over-fill"]],
  ["açık tema durum yazıları", light, ["low", "met", "over"]],
  ["koyu tema durum yazıları", dark, ["low", "met", "over"]],
  ["sahne kartı (gece)", light, ["night-low", "night-met", "night-over"]],
  ["açık tema bardağı", light, ["glass", "water", "water-top"]],
  ["koyu tema bardağı", dark, ["glass", "water", "water-top"]],
] as const;

describe.each(SETS)("%s", (_name, theme, names) => {
  const pairs = names.flatMap((a, i) => names.slice(i + 1).map((b) => [a, b] as const));
  test.each(Object.entries(SIMULATIONS))("%s görüşte her çift ayrılır", (_kind, matrix) => {
    for (const [a, b] of pairs) {
      const gap = distance(seen(resolve(theme, a), matrix), seen(resolve(theme, b), matrix));
      expect(gap, `${a} / ${b} = ${gap.toFixed(3)}`).toBeGreaterThanOrEqual(0.06);
    }
  });
});
