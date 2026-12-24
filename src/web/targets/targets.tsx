import { useState } from "react";
import { getTargetList, type NutrientTarget, type ProfileAnswer, readProfile, type TargetList } from "../api.ts";
import { formatAmount, formatNumber } from "../format.ts";
import { Groups } from "../groups.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { targetTypeText } from "../labels.ts";
import { Notice, type NoticeContent } from "../notice.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { Shell } from "../shell.tsx";
import { hasTarget } from "../start/target-setup.tsx";
import { CalculateLink } from "./calculate-link.tsx";
import { cardClass, PageHeader, SectionHeading } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { ProfileDialog } from "./profile-dialog.tsx";
import { TargetScene } from "./scene.tsx";
import { SuggestionDialog } from "./suggestion-dialog.tsx";
import { TargetDialog } from "./target-dialog.tsx";

type Data = { targets: TargetList; profile: ProfileAnswer };

async function load(): Promise<Data> {
  const [targets, profile] = await Promise.all([getTargetList(), readProfile()]);
  return { targets, profile };
}

/**
 * Hedefler ve profil. Kullanıcı buraya seyrek gelir ama yaptığı iş bütün sayfaların rengini değiştirir: sayfa ne
 * olduğunu gösterir, neyin değişeceğini penceresi söyler.
 */
export function Targets() {
  const { data, error, reload, apply } = useLoaded(load);
  const [open, setOpen] = useState<"profile" | "suggestion">();
  const [editing, setEditing] = useState<NutrientTarget>();
  const [notice, setNotice] = useState<NoticeContent & { id: string }>();

  const close = () => setOpen(undefined);
  const say = (text: string) => setNotice({ id: crypto.randomUUID(), text });

  const showTargets = (targets: TargetList, text: string) => {
    apply((current) => ({ ...current, targets }));
    say(text);
  };
  const { suggestion, reference_values, basis } = data?.profile ?? {};

  return (
    <Shell
      notice={
        notice && data && <Notice key={notice.id} {...notice} today={data.targets.date} nutrients={data.targets.targets} onClose={() => setNotice(undefined)} />
      }
    >
      {editing && data && (
        <TargetDialog
          item={editing}
          today={data.targets.date}
          onClose={() => setEditing(undefined)}
          onSaved={(targets, text) => {
            setEditing(undefined);
            showTargets(targets, text);
          }}
        />
      )}
      {open === "profile" && data && (
        <ProfileDialog
          answer={data.profile}
          onClose={close}
          onSaved={(profile) => {
            close();
            apply((current) => ({ ...current, profile }));
            say("Profil kaydedildi; hedeflerin değişmedi.");
            // Saat dilimi ya da gün başlangıcı değiştiyse bugün de değişmiş olabilir; hedefler o günündür.
            void reload();
          }}
        />
      )}
      {open === "suggestion" && data && suggestion && reference_values && basis && (
        <SuggestionDialog
          profile={data.profile.profile}
          suggestion={suggestion}
          referenceValues={reference_values}
          basis={basis}
          targets={data.targets.targets}
          today={data.targets.date}
          onClose={close}
          onSaved={(targets, text) => {
            close();
            showTargets(targets, text);
          }}
        />
      )}
      {data ? (
        <>
          <PageHeader title="Hedefler" />
          <div className="mt-2.5 flex flex-col gap-7">
            {error && <StaleNotice error={error} nutrients={data.targets.targets} onRetry={reload} />}
            <TargetScene targets={data.targets.targets} onOpen={setEditing} />
            <div className={`${cardClass} divide-y divide-line px-4 py-1`}>
              <ProfileRow profile={data.profile.profile} onOpen={() => setOpen("profile")} />
              {hasTarget(data.targets.targets) ? (
                // Eksik profilde sayı yoktur; satır neyin eksik olduğunun yazdığı yere götürür.
                <LinkRow
                  name="Profiline göre öneri"
                  value={suggestion ? `${formatNumber(suggestion.energy)} kcal` : "Profil eksik"}
                  onOpen={() => setOpen(suggestion ? "suggestion" : "profile")}
                />
              ) : (
                <CalculateLink />
              )}
            </div>
            <OtherTargets targets={data.targets.targets} onOpen={setEditing} />
          </div>
        </>
      ) : error ? (
        <Failed title="Hedefler açılamadı" error={error} onRetry={reload} />
      ) : (
        <Loading />
      )}
    </Shell>
  );
}

/** Kendi penceresini açan satır: adı, sağda soluk yazıyla özü. */
function LinkRow({ name, value, onOpen }: { name: string; value: string; onOpen: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className="flex min-h-12 w-full items-center gap-2 py-1.5 text-left">
      <span className="mr-auto min-w-0 leading-tight font-semibold">{name}</span>
      <span className="text-right text-sm text-muted tabular-nums">{value}</span>
      <ChevronRightIcon />
    </button>
  );
}

function ProfileRow({ profile, onOpen }: { profile: ProfileAnswer["profile"]; onOpen: () => void }) {
  const { height_cm, weight_kg } = profile;
  const known = [height_cm !== null && formatAmount(height_cm, "cm"), weight_kg !== null && formatAmount(weight_kg, "kg")].filter(Boolean);
  return <LinkRow name="Profil" value={known.length > 0 ? known.join(", ") : "boy ve kilo yazılmadı"} onOpen={onOpen} />;
}

type OtherTargetsProps = { targets: TargetList["targets"]; onOpen: (item: NutrientTarget) => void };

/** Kalori ve makrolar dışındaki besinler; hedefsizler de listededir ve hedefi oradan konur. */
function OtherTargets({ targets, onOpen }: OtherTargetsProps) {
  return (
    <section aria-labelledby="diger-hedefler">
      <SectionHeading id="diger-hedefler">Diğer hedefler</SectionHeading>
      <div className={`${cardClass} mt-[11px] px-4 py-1`}>
        <Groups items={targets.filter(({ group }) => group !== "macro")}>
          {(item) => (
            <li key={item.key}>
              <TargetRow item={item} onOpen={() => onOpen(item)} />
            </li>
          )}
        </Groups>
      </div>
    </section>
  );
}

/** Hedef satırı: ad, soluk yazıyla türü, miktarı. Hedefsiz besinde "Hedef koy". */
function TargetRow({ item: { name, unit, target }, onOpen }: { item: NutrientTarget; onOpen: () => void }) {
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className="flex min-h-12 w-full items-center gap-2 py-1.5 text-left">
      <span className="mr-auto min-w-0 leading-tight font-semibold break-words">{name}</span>
      {target ? (
        <>
          <span className="shrink-0 text-sm text-muted">{targetTypeText(target.type)}</span>
          <span className="type-strong tabular-nums">{formatAmount(target.amount, unit)}</span>
        </>
      ) : (
        <span className="shrink-0 font-bold text-ember-text">Hedef koy</span>
      )}
      <ChevronRightIcon />
    </button>
  );
}
