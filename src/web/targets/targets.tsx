import { useState } from "react";
import { getTargetList, type NutrientTarget, type TargetList } from "../api.ts";
import { formatAmount } from "../format.ts";
import { Groups } from "../groups.tsx";
import { ChevronRightIcon } from "../icons.tsx";
import { targetTypeText } from "../labels.ts";
import { Notice, type NoticeContent } from "../notice.tsx";
import { Failed, Loading, StaleNotice } from "../page-state.tsx";
import { Shell } from "../shell.tsx";
import { cardClass, PageHeader, SectionHeading } from "../ui.tsx";
import { useLoaded } from "../use-loaded.ts";
import { TargetScene } from "./scene.tsx";
import { TargetDialog } from "./target-dialog.tsx";

/**
 * Hedefler ve profil. Kullanıcı buraya seyrek gelir ama yaptığı iş bütün sayfaların rengini değiştirir: sayfa ne
 * olduğunu gösterir, neyin değişeceğini penceresi söyler.
 */
export function Targets() {
  const { data, error, reload, apply } = useLoaded(getTargetList);
  const [editing, setEditing] = useState<NutrientTarget>();
  const [notice, setNotice] = useState<NoticeContent & { id: string }>();

  return (
    <Shell
      notice={
        notice && data && <Notice key={notice.id} {...notice} today={data.date} nutrients={data.targets} onClose={() => setNotice(undefined)} />
      }
    >
      {editing && data && (
        <TargetDialog
          item={editing}
          today={data.date}
          onClose={() => setEditing(undefined)}
          onSaved={(current, text) => {
            setEditing(undefined);
            apply(() => current);
            setNotice({ id: crypto.randomUUID(), text });
          }}
        />
      )}
      {data ? (
        <>
          <PageHeader title="Hedefler" />
          <div className="mt-2.5 flex flex-col gap-7">
            {error && <StaleNotice error={error} nutrients={data.targets} onRetry={reload} />}
            <TargetScene targets={data.targets} onOpen={setEditing} />
            <OtherTargets targets={data.targets} onOpen={setEditing} />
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
