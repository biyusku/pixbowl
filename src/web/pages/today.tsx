import { useEffect, useState } from "react";
import { getMeta, type Meta } from "../api.ts";
import { formatDay } from "../format.ts";
import { Shell } from "../shell.tsx";
import { titleClass } from "../ui.tsx";

export function Today() {
  const [meta, setMeta] = useState<Meta>();

  useEffect(() => {
    getMeta().then(setMeta, () => {});
  }, []);

  return (
    <Shell>
      <h1 className={titleClass}>Bugün</h1>
      {meta && <p className="text-muted">{formatDay(meta.today, meta.today)}</p>}
    </Shell>
  );
}
