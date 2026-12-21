import type { Entry } from "../api.ts";
import { type Tile, TileChoice } from "../form.tsx";
import { MEAL_ICONS } from "../icons.tsx";
import { MEAL_COLORS, MEALS } from "../labels.ts";

const TILES = Object.fromEntries(
  (Object.keys(MEALS) as Entry["meal"][]).map((meal) => [meal, { text: MEALS[meal], icon: MEAL_ICONS[meal], color: MEAL_COLORS[meal] }]),
) as Record<Entry["meal"], Tile>;

/** Öğün, renkli kutucuklardan seçilir. İlk seçim sunucunun saatine göre gelir (defaults.ts). */
export function MealChoice(props: { value: Entry["meal"]; error?: string; onChange: (meal: Entry["meal"]) => void }) {
  return <TileChoice label="Öğün" options={TILES} {...props} />;
}
