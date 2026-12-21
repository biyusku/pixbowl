import { expect, test } from "vitest";
import { percentOf } from "../../src/web/format.ts";

// Ek, sayının okunuşundaki son sözcüğe uyar: "yüzde seksen üçü", "yüzde kırk ikisi".
test.each([
  [0, "%0’ı"],
  [1, "%1’i"],
  [42, "%42’si"],
  [83, "%83’ü"],
  [104, "%104’ü"],
  [25, "%25’i"],
  [86, "%86’sı"],
  [7, "%7’si"],
  [98, "%98’i"],
  [29, "%29’u"],
  [10, "%10’u"],
  [20, "%20’si"],
  [30, "%30’u"],
  [40, "%40’ı"],
  [50, "%50’si"],
  [60, "%60’ı"],
  [70, "%70’i"],
  [80, "%80’i"],
  [90, "%90’ı"],
  [100, "%100’ü"],
  [514, "%514’ü"],
  [1000, "%1.000’i"],
  [12.5, "%12,5’i"],
])("%s → %s", (value, text) => expect(percentOf(value)).toBe(text));
