import { PAGE } from "../../server/http/pages.ts";
import { ChevronRightIcon } from "../icons.tsx";
import { Link } from "../router.tsx";

/** Hiç hedefi olmayan kişinin tek satırı: ilk açılışta geçtiği sayfaları açar. */
export const CalculateLink = () => (
  <Link href={PAGE.calculate} className="flex min-h-12 w-full items-center justify-between gap-2 py-1.5 leading-tight font-semibold">
    Hedeflerini hesapla
    <ChevronRightIcon />
  </Link>
);
