import { type SubmitEvent, useMemo, useState } from "react";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { changeProfile, type Profile, type ProfileAnswer, type ProfilePatch } from "../api.ts";
import { DescribedChoice, Dialog, Field, GeneralProblems, problemsOf, Segmented, Select } from "../form.tsx";
import { PROFILE_FIELDS, SEXES } from "../labels.ts";
import { Button, noteClass } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { ACTIVITY, GOAL } from "../../server/services/profile-options.ts";

type Props = { answer: ProfileAnswer; onSaved: (answer: ProfileAnswer) => void; onClose: () => void };

const EMPTY = "boş";

/** Profil: önerinin girdileri ve günün sınırı. Yalnızca değişen alanlar gönderilir; boşaltılan kutu alanı siler. */
export function ProfileDialog({ answer: { profile, missing_fields }, onSaved, onClose }: Props) {
  const initial = {
    birth_year: amountText(profile.birth_year),
    sex: profile.sex ?? undefined,
    height_cm: amountText(profile.height_cm),
    weight_kg: amountText(profile.weight_kg),
    activity_level: profile.activity_level ?? undefined,
    goal: profile.goal ?? undefined,
    time_zone: profile.time_zone,
    day_start: profile.day_start,
  };
  const [form, setForm] = useState(initial);
  const set = (change: Partial<typeof initial>) => setForm((current) => ({ ...current, ...change }));
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const { submit, busy, error } = useSubmit(async (patch: ProfilePatch, key) => onSaved(await changeProfile(patch, key)));
  // Cinsiyetin hata yeri yok: iki seçenekten başkası gönderilemez. Yine de gelirse formun başında görünür.
  const server = problemsOf(error, Object.keys(PROFILE_FIELDS).filter((field) => field !== "sex"));
  const at = (field: keyof Profile) => unclear[field] ?? server.at(field);
  const zones = useMemo(() => timeZones(profile.time_zone), [profile.time_zone]);

  function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const { birth_year, height_cm, weight_kg } = form;
    const questions = ambiguousFields({ birth_year, height_cm, weight_kg });
    setUnclear(questions);
    if (Object.keys(questions).length > 0) return;
    const number = (field: "birth_year" | "height_cm" | "weight_kg") =>
      form[field] === initial[field] ? {} : { [field]: parseAmount(form[field]) ?? null };
    const patch: ProfilePatch = {
      ...number("birth_year"),
      ...number("height_cm"),
      ...number("weight_kg"),
      ...(form.sex !== initial.sex && { sex: form.sex }),
      ...(form.activity_level !== initial.activity_level && { activity_level: form.activity_level }),
      ...(form.goal !== initial.goal && { goal: form.goal }),
      ...(form.time_zone !== initial.time_zone && { time_zone: form.time_zone }),
      ...(form.day_start !== initial.day_start && { day_start: form.day_start }),
    };
    if (Object.keys(patch).length === 0) onClose();
    else void submit(patch, (content) => content);
  }

  return (
    <Dialog title="Profil" onClose={onClose}>
      <form onSubmit={save} noValidate className="flex flex-col gap-5">
        <GeneralProblems problems={server.general} />
        {missing_fields.length > 0 && (
          <p className="px-1">
            Öneri için eksik: {missing_fields.map((field) => PROFILE_FIELDS[field].toLocaleLowerCase("tr")).join(", ")}.
          </p>
        )}
        <Field
          label={PROFILE_FIELDS.birth_year}
          inputMode="numeric"
          placeholder={EMPTY}
          value={form.birth_year}
          onChange={(birth_year) => set({ birth_year })}
          error={at("birth_year")}
        />
        <Segmented label={PROFILE_FIELDS.sex} options={SEXES} value={form.sex} onChange={(sex) => set({ sex })} />
        <div className="grid grid-cols-2 items-start gap-3">
          <Field
            label={PROFILE_FIELDS.height_cm}
            unit="cm"
            inputMode="decimal"
            placeholder={EMPTY}
            value={form.height_cm}
            onChange={(height_cm) => set({ height_cm })}
            error={at("height_cm")}
          />
          <Field
            label={PROFILE_FIELDS.weight_kg}
            unit="kg"
            inputMode="decimal"
            placeholder={EMPTY}
            value={form.weight_kg}
            onChange={(weight_kg) => set({ weight_kg })}
            error={at("weight_kg")}
          />
        </div>
        <DescribedChoice
          label={PROFILE_FIELDS.activity_level}
          options={ACTIVITY}
          value={form.activity_level}
          onChange={(activity_level) => set({ activity_level })}
          error={at("activity_level")}
        />
        <DescribedChoice label={PROFILE_FIELDS.goal} options={GOAL} value={form.goal} onChange={(goal) => set({ goal })} error={at("goal")} />
        <Select
          label={PROFILE_FIELDS.time_zone}
          options={zones}
          value={form.time_zone}
          onChange={(time_zone) => set({ time_zone })}
          error={at("time_zone")}
        />
        <div className="flex flex-col gap-2">
          <Field
            label={PROFILE_FIELDS.day_start}
            type="time"
            value={form.day_start}
            onChange={(day_start) => set({ day_start })}
            error={at("day_start")}
          />
          <p className={noteClass}>
            Bu saatten önce yediğin bir önceki güne yazılır. Saat dilimi ya da gün başlangıcı değişince eski kayıtların günü değişmez.
          </p>
        </div>
        <Button type="submit" disabled={busy}>
          Kaydet
        </Button>
      </form>
    </Dialog>
  );
}

/** Tarayıcının bildiği saat dilimleri. Profildeki listede yoksa (eski bir ad) o da eklenir. */
function timeZones(current: string) {
  const known = Intl.supportedValuesOf("timeZone");
  const names = known.includes(current) ? known : [current, ...known];
  return names.map((value) => ({ value, text: value.replaceAll("_", " ") }));
}
