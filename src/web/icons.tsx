import type { ReactNode } from "react";

/*
 * Kendi çizimimiz olan simgeler. Hepsi süstür (aria-hidden); adı, onu taşıyan düğmenin `aria-label`'ıdır.
 * Çizgi simgeleri 20'lik, dolu simgeler 32'lik ızgarada; renk `currentColor`'dan gelir.
 */

function Line({ children, className = "size-5" }: { children: ReactNode; className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden
      className={`${className} fill-none stroke-current stroke-[2.4] [stroke-linecap:round] [stroke-linejoin:round]`}
    >
      {children}
    </svg>
  );
}

function Solid({ children, className = "size-8" }: { children: ReactNode; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={`${className} fill-current`}>
      {children}
    </svg>
  );
}

export const PreviousIcon = () => <Line>{<path d="m12.5 4-6 6 6 6" />}</Line>;
export const NextIcon = () => <Line>{<path d="m7.5 4 6 6-6 6" />}</Line>;
export const CloseIcon = () => <Line>{<path d="m5 5 10 10M15 5 5 15" />}</Line>;
export const PlusIcon = ({ className = "size-6" }: { className?: string }) => (
  <Line className={`stroke-3 ${className}`}>
    <path d="M10 3.5v13M3.5 10h13" />
  </Line>
);
/** Satırın başka bir şey açtığını söyleyen küçük ok. */
export const ChevronRightIcon = ({ className = "size-4 text-rest" }: { className?: string }) => (
  <Line className={`shrink-0 ${className}`}>
    <path d="m7.5 4 6 6-6 6" />
  </Line>
);
export const ChevronDownIcon = () => <Line>{<path d="m5 7.5 5 5 5-5" />}</Line>;
export const TrashIcon = () => (
  <Line className="size-[18px]">
    <path d="M3.5 5.5h13M8 5.5V3.5h4v2M5.5 5.5l.8 11h7.4l.8-11M8.5 8.5v5M11.5 8.5v5" />
  </Line>
);

/** Geçmiş satırlarının işlem simgeleri; ne olduğunu yanındaki cümle de söyler. */
export const ACTION_ICONS = {
  add: (
    <Line>
      <path d="M10 4v12M4 10h12" />
    </Line>
  ),
  edit: (
    <Line>
      <path d="m4 16 .8-3.6L13 4.2l2.8 2.8-8.2 8.2L4 16Z" />
    </Line>
  ),
  remove: (
    <Line>
      <path d="M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6" />
    </Line>
  ),
  back: (
    <Line>
      <path d="M7.5 4 4 7.5 7.5 11M4.5 7.5H12a4 4 0 0 1 0 8H8" />
    </Line>
  ),
} as const;

/** Gezinme: Bugün sayfası, buharı tüten kâse. */
export const TodayIcon = ({ className }: { className?: string }) => (
  <Solid className={className}>
    <path d="M3 15h26a13 13 0 0 1-9 12.4V29h-8v-1.6A13 13 0 0 1 3 15Zm8.5-11.5c2 2 2 3.5 0 5.5s-2 3.5 0 4h3c-2-1.5-2-2.5 0-4.5s2-3.5 0-5h-3Zm7 0c2 2 2 3.5 0 5.5s-2 3.5 0 4h3c-2-1.5-2-2.5 0-4.5s2-3.5 0-5h-3Z" />
  </Solid>
);

/** Gezinme: Hafta, üç sütun. */
export const WeekIcon = ({ className }: { className?: string }) => (
  <Solid className={className}>
    <rect x="4" y="17" width="6" height="11" rx="1.5" />
    <rect x="13" y="5" width="6" height="23" rx="1.5" />
    <rect x="22" y="11" width="6" height="17" rx="1.5" />
  </Solid>
);

/** Gezinme: Hedefler, iç içe iki halka. */
export const TargetsIcon = ({ className }: { className?: string }) => (
  <Solid className={className}>
    <path
      fillRule="evenodd"
      d="M16 3a13 13 0 1 1 0 26 13 13 0 0 1 0-26Zm0 5a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm0 4.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7Z"
    />
  </Solid>
);

/** Gezinme: Hesap, omuzlarıyla bir kişi. */
export const AccountIcon = ({ className }: { className?: string }) => (
  <Solid className={className}>
    <circle cx="16" cy="10.5" r="6.5" />
    <path d="M4 28c0-6 5-9.5 12-9.5S28 22 28 28Z" />
  </Solid>
);

/** Öğün kutucuklarının simgeleri: günün saatine göre güneş ve ay; ara öğünde armut, takviyede kapsül. */
export const MEAL_ICONS = {
  breakfast: (
    <Solid>
      <path d="M5 23.5h22v3H5zM9 21.5a7 7 0 0 1 14 0Z" />
      <path d="M14.6 5.5h2.8v5h-2.8zM6 10.9l2-2 3.4 3.4-2 2zM26 10.9l-2-2-3.4 3.4 2 2z" />
    </Solid>
  ),
  lunch: (
    <Solid>
      <circle cx="16" cy="16" r="6" />
      <path d="M14.6 2.5h2.8v5h-2.8zM14.6 24.5h2.8v5h-2.8zM2.5 14.6h5v2.8h-5zM24.5 14.6h5v2.8h-5z" />
      <path d="m6 8 2-2 3.5 3.5-2 2zm14.5 14.5 2-2L26 24l-2 2zM6 24l3.5-3.5 2 2L8 26zm14.5-14.5L24 6l2 2-3.5 3.5z" />
    </Solid>
  ),
  dinner: (
    <Solid>
      <path d="M19.5 4.5a11.5 11.5 0 1 0 8 17.5 9.5 9.5 0 0 1-8-17.5Z" />
      <circle cx="24.5" cy="8.5" r="1.6" />
    </Solid>
  ),
  snack: (
    <Solid>
      <path d="M16 11.5c-3.7 0-5.5 3.4-5.5 6.2 0 3.4-3 4.1-3 7.1 0 2.9 3.6 4.7 8.5 4.7s8.5-1.8 8.5-4.7c0-3-3-3.7-3-7.1 0-2.8-1.8-6.2-5.5-6.2Z" />
      <path d="M15 5.5h2.4v5H15zM18 8.2c1.2-2.6 3.6-3.6 6-3.2-.8 2.6-3 3.8-6 3.2Z" />
    </Solid>
  ),
  supplement: (
    <Solid>
      <path d="M8.6 15.4a5.6 5.6 0 0 1 0-8 5.6 5.6 0 0 1 8 0l3.2 3.2-8 8Z" />
      <path
        d="M19.8 10.6 23.4 14.2a5.6 5.6 0 0 1 0 8 5.6 5.6 0 0 1-8 0l-3.6-3.6"
        className="fill-none stroke-current stroke-[2.4] [stroke-linejoin:round]"
      />
    </Solid>
  ),
} as const;
