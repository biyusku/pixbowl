/** Ana ekrandan, kendi penceresinde mi açıldı? iPhone bunu eskiden yalnızca `standalone` ile söylerdi. */
export const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
