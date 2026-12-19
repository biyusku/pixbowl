/**
 * Beklenmeyen istisna MCP'de de REST'te de buradan geçer. İletisi SQL, dosya yolu ya da girilen veriyi
 * taşıyabilir: istemciye hiç gitmez, günlüğe de yalnızca türü ve kodun neresinde olduğu yazılır.
 *
 * @param where İsteğin yeri (araç adı, yol). Girdi ve sorgu dizgisi kişisel veridir, yazılmaz.
 * @returns İstemciye verilecek gövde.
 */
export function unexpectedError(event: string, where: Record<string, string>, error: unknown) {
  let cause = error;
  while (cause instanceof Error && cause.cause !== undefined) cause = cause.cause;
  const { name, code, stack }: Error & { code?: unknown } = cause instanceof Error ? cause : new Error();
  const at = stack?.split("\n").filter((line) => /^\s+at /.test(line)).slice(0, 8).map((line) => line.trim());
  console.error(JSON.stringify({ event, ...where, error: name, code, at }));
  return { code: "internal_error", message: "Sunucuda beklenmeyen bir hata oluştu." } as const;
}
