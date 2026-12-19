/** Bu sunucunun tek istemcisi Claude: claude.ai ve Claude Code belgelerinin ikisi de burada durur. */
const CLIENT_ORIGIN = "https://claude.ai";

/**
 * Yetkilendirme adresine giriş yapmadan ulaşılabildiği için, `client_id` olarak verilen her adresi
 * indirmek sunucuyu yabancıların yönlendirdiği bir indiriciye çevirir.
 */
export function isClientDocumentAllowed(clientIdUrl: string): boolean {
  const url = new URL(clientIdUrl);
  if (url.origin === CLIENT_ORIGIN) return true;
  // Claude bir gün başka adres kullanırsa günlükte görülsün. Yolun tamamını yabancı seçtiği için yazılmaz.
  console.warn(JSON.stringify({ event: "oauth_client_rejected", host: url.host }));
  return false;
}
