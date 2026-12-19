import { beforeEach, vi } from "vitest";

/** Örnek kayıtlar 19.12.2026 tarihli. Saat sabit ki testler ileride "eski gün" uyarısı yüzünden düşmesin. */
const reset = () => vi.setSystemTime("2026-12-19T12:00:00Z");
reset();
beforeEach(reset);
