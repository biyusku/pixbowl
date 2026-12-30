import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { contrast, resolve, themes } from "./colors.ts";

const { light, dark } = themes();

// [ön, zemin, en az]. Yazı 4,5:1; büyük gösteri yazısı ve simge, çubuk dolgusu gibi yazı olmayan
// parçalar 3:1 (WCAG 1.4.3 ve 1.4.11). "a/b", yarı saydam a'nın b'nin üstüne binmiş halidir.
const TEXT = 4.5;
const GRAPHIC = 3;
const PAIRS: [string, string, number][] = [
  ...["paper", "card"].flatMap((bg): [string, string, number][] => [
    ["ink", bg, TEXT],
    ["muted", bg, TEXT],
    ["ember-text", bg, TEXT],
    ["low", bg, TEXT],
    ["met", bg, TEXT],
    ["over", bg, TEXT],
    // Etkin olmayan gezinme simgesi; haritada "arada" ve "verisi yok" hücrelerinin çerçevesi, "kayıt yok" noktası.
    ["rest", bg, GRAPHIC],
  ]),
  // Henüz basılamayan ana düğmenin yazısı.
  ["muted", "off", TEXT],
  // Açıklamalı seçimin turuncu işareti.
  ["ember", "card", GRAPHIC],
  // Ana düğmenin yazısı ve Ekle düğmesinin simgesi.
  ["on-ember", "ember", TEXT],
  // Hesabı kalıcı olarak silen düğme.
  ["on-over", "over-fill", TEXT],
  // Seçili ikili seçim parçası: mürekkep dolgunun üstünde zemin renginde yazı.
  ["paper", "ink", TEXT],
  // Çubuk dolgusu yolundan ve kartın kendisinden ayrılır.
  ...["low-fill", "met-fill", "over-fill"].flatMap((fill): [string, string, number][] => [
    [fill, "track", GRAPHIC],
    // Isı haritasının dolu hücresi kartın, içindeki üçgen (kart renginde) dolgunun üstündedir.
    [fill, "card", GRAPHIC],
  ]),
  // Öğün kutucukları: krem simge renkli zeminde. Kutucuğu sayfadan ayıran mürekkep çerçevedir (ink / paper).
  ...["breakfast", "lunch", "dinner", "snack", "supplement"].map((meal): [string, string, number] => [
    "on-meal",
    `meal-${meal}`,
    GRAPHIC,
  ]),
  // Bardağın camı ve suyu kartın üstündedir; suyun yüzü suyun kendisinden ayrılır.
  ["glass", "card", GRAPHIC],
  ["water", "card", GRAPHIC],
  ["water-top", "water", 1.5],
  // Sahne kartı iki temada da gecedir.
  ...["on-night", "on-night-muted", "night-low", "night-met", "night-over"].map((fg): [string, string, number] => [fg, "night", TEXT]),
  ...["night-low", "night-met", "night-over", "on-night"].map((fill): [string, string, number] => [
    fill,
    "night-track/night",
    GRAPHIC,
  ]),
  // Hafta sütunları bandın üstünde de görünür; bant ve hedef çizgisi geceden ayrılır.
  ["night-track/night", "night", 1.5],
  ["night-band/night", "night", GRAPHIC],
  // Tamam aralığının bandı yoldan ayrılır; durum dolgusu da banttan.
  ["night-band/night", "night-track/night", 1.5],
];

describe.each([
  ["açık", light],
  ["koyu", dark],
])("%s tema", (_name, theme) => {
  test.each(PAIRS)("%s / %s en az %s:1", (fg, bg, min) => {
    const ratio = contrast(resolve(theme, fg), resolve(theme, bg));
    expect(ratio, `${fg} / ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(min);
  });
});

describe("renkler tek yerden gelir", () => {
  test("eski yeşil paletin hiçbir değeri ve adı kalmamıştır", () => {
    const css = readFileSync(new URL("../../src/web/styles.css", import.meta.url), "utf8").toLowerCase();
    // Parça 4a'nın styles.css'indeki değerler. #c93a75 tasarim.md'nin koyu "aşıldı" dolgusudur ve
    // eski koyu "over" değeriyle aynı gelir; tasarım belgesi onu yeni dil için verdiği için listede yok.
    const old = [
      "#f2f5f0", "#d5ddd3", "#16201a", "#56635a", "#0b6b54", "#095442", "#dfe6dd",
      "#7c8c81", "#c08400", "#faf0d8", "#f0d9a3", "#0f8b6d", "#cfe8df", "#9c0f4e", "#f7e3eb",
      "#ebc3d3", "#18201b", "#222c25", "#37443b", "#eef3ee", "#a3b1a7", "#5cc9ad", "#7ad6be",
      "#08221a", "#6fd3b9", "#84958a", "#c48e1f", "#342c18", "#5a4415", "#3db397", "#24483e",
      "#40202e", "#6e2445", "#f2a3c1",
    ];
    expect(old.filter((value) => css.includes(value))).toEqual([]);
    expect(css).not.toMatch(/--(leaf|link|over-track|low-track|met-track|over-ink)\b/);
  });

  test("bileşenlerde elle yazılmış renk yoktur", () => {
    const root = new URL("../../src/web/", import.meta.url).pathname;
    const files = (readdirSync(root, { recursive: true }) as string[]).filter(
      // Karşılama sayfası uygulamanın bileşeni değildir; kâsesi piksel resimdir, yiyeceklerin renkleri kendisindedir.
      (f) => /\.tsx?$/.test(f) && !f.startsWith("landing/"),
    );
    const found = files.flatMap((file) => {
      const text = readFileSync(join(root, file), "utf8");
      const hits = text.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|oklch\(/gi) ?? [];
      return hits.map((hit) => `${file}: ${hit}`);
    });
    expect(found).toEqual([]);
  });
});
