/** `node --import` ile derlenmiş sunucudan önce yüklenir: sunucunun Google'a attığı istekleri sahte Google karşılar. */
import { fetchWithFakeGoogle } from "../google.ts";

globalThis.fetch = fetchWithFakeGoogle;
