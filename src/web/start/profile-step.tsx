import { type SubmitEvent, useState } from "react";
import { ACTIVITY } from "../../server/services/profile-options.ts";
import { ambiguousFields, amountText, parseAmount } from "../amount.ts";
import { changeProfile, type ProfileAnswer, type ProfilePatch } from "../api.ts";
import { BoxField, GeneralProblems, problemsOf, RowChoice, Segmented } from "../form.tsx";
import { PROFILE_FIELDS, SEXES } from "../labels.ts";
import { SectionHeading } from "../ui.tsx";
import { useSubmit } from "../use-submit.ts";
import { QuietButton, StepButton, StepPage } from "./step.tsx";

const NUMBERS = ["birth_year", "height_cm", "weight_kg"] as const;
const GOALS = { lose: "Vermek", maintain: "Korumak", gain: "Almak" };

type Props = {
  profile: ProfileAnswer["profile"];
  /** Öneri hesaplanabildi: bilgilerin hepsi yazılı. */
  onSaved: (answer: ProfileAnswer) => void;
  skip: { text: string; act: () => void };
};

/** Hedeflerin hesaplanacağı altı bilgi. Hepsi gerekir; eksik olan varken hesap yapılmaz, hangisinin eksik olduğu söylenir. */
export function ProfileStep({ profile, onSaved, skip }: Props) {
  const initial = {
    birth_year: amountText(profile.birth_year),
    height_cm: amountText(profile.height_cm),
    weight_kg: amountText(profile.weight_kg),
    sex: profile.sex ?? undefined,
    activity_level: profile.activity_level ?? undefined,
    goal: profile.goal ?? undefined,
  };
  const [form, setForm] = useState(initial);
  const set = (change: Partial<typeof initial>) => setForm((current) => ({ ...current, ...change }));
  const [unclear, setUnclear] = useState<Record<string, string>>({});
  const [missing, setMissing] = useState<string[]>([]);
  const { submit, busy, error } = useSubmit(async (patch: ProfilePatch, key) => onSaved(await changeProfile(patch, key)));
  const server = problemsOf(error, [...NUMBERS]);
  const at = (field: (typeof NUMBERS)[number]) => unclear[field] ?? server.at(field);

  function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const questions = ambiguousFields({ birth_year: form.birth_year, height_cm: form.height_cm, weight_kg: form.weight_kg });
    const empty = (["sex", ...NUMBERS, "activity_level", "goal"] as const).filter((field) => !form[field]?.trim());
    setUnclear(questions);
    setMissing(empty.map((field) => PROFILE_FIELDS[field].toLocaleLowerCase("tr")));
    if (empty.length > 0 || Object.keys(questions).length > 0) return;
    const { sex, activity_level, goal } = form;
    const numbers = Object.fromEntries(NUMBERS.map((field) => [field, parseAmount(form[field])]));
    void submit({ sex, activity_level, goal, ...numbers } as ProfilePatch, (content) => content);
  }

  const boxes = [
    { field: "birth_year", unit: undefined, inputMode: "numeric" },
    { field: "height_cm", unit: "cm", inputMode: "decimal" },
    { field: "weight_kg", unit: "kg", inputMode: "decimal" },
  ] as const;
  const problems = [...(missing.length > 0 ? [`Hesaplamak için eksik: ${missing.join(", ")}.`] : []), ...server.general];

  return (
    <form onSubmit={send} noValidate>
      <StepPage
        title="Hedeflerin için"
        lead="Kalori ve besin hedeflerin bunlardan hesaplanır. Sonra istediğini değiştirirsin."
        actions={
          <>
            <GeneralProblems problems={problems} />
            <StepButton disabled={busy}>Hedeflerimi hesapla</StepButton>
            <QuietButton onClick={skip.act} disabled={busy}>
              {skip.text}
            </QuietButton>
          </>
        }
      >
        <Segmented label={PROFILE_FIELDS.sex} hideLabel options={{ female: SEXES.female, male: SEXES.male }} value={form.sex} onChange={(sex) => set({ sex })} />
        <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] items-start gap-2.5">
          {boxes.map(({ field, ...props }) => (
            <BoxField key={field} {...props} label={PROFILE_FIELDS[field]} value={form[field]} onChange={(value) => set({ [field]: value })} error={at(field)} />
          ))}
        </div>
        {boxes.map(
          ({ field }) =>
            at(field) && (
              <p key={field} className="mt-2 px-1 text-sm font-semibold text-over">
                {PROFILE_FIELDS[field]}: {at(field)}
              </p>
            ),
        )}
        <section aria-labelledby="hareket" className="mt-6 flex flex-col gap-2.5">
          <SectionHeading id="hareket">{PROFILE_FIELDS.activity_level}</SectionHeading>
          <RowChoice label={PROFILE_FIELDS.activity_level} options={ACTIVITY} value={form.activity_level} onChange={(activity_level) => set({ activity_level })} />
        </section>
        <section aria-labelledby="amac" className="mt-6 flex flex-col gap-2.5">
          <SectionHeading id="amac">{PROFILE_FIELDS.goal}</SectionHeading>
          <Segmented label="Kilonla ilgili amacın" hideLabel options={GOALS} value={form.goal} onChange={(goal) => set({ goal })} />
        </section>
      </StepPage>
    </form>
  );
}
