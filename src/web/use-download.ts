import { useState } from "react";
import { PAGE } from "../server/http/pages.ts";
import { ApiError, readExport } from "./api.ts";

/** Verinin dosyasını alır ve tarayıcıya kaydettirir. Bağlantı yerine istek: hata olursa sayfada söylenebilsin. */
export function useDownload() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ApiError>();

  async function download() {
    setBusy(true);
    setError(undefined);
    try {
      save(await readExport());
    } catch (failure) {
      if (!(failure instanceof ApiError)) throw failure;
      if (failure.status === 401) location.assign(PAGE.signIn);
      else setError(failure);
    } finally {
      setBusy(false);
    }
  }
  return { download, busy, error };
}

function save(file: File) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = file.name;
  link.click();
  // Kaydetme sürerken adres geçerli kalmalı; iPhone önce kişiye sorar.
  setTimeout(() => URL.revokeObjectURL(link.href), 5 * 60_000);
}
