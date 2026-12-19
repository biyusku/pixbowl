import { type ComponentType, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Consent } from "./pages/consent.tsx";
import { ErrorPage } from "./pages/error.tsx";
import { Home } from "./pages/home.tsx";
import { Setup } from "./pages/setup.tsx";
import { SignIn } from "./pages/sign-in.tsx";
import "./styles.css";

// Adresler src/server/http/app.ts içindeki PAGES listesiyle aynı olmalı.
const pages: Record<string, ComponentType> = {
  "/": Home,
  "/kurulum": Setup,
  "/giris": SignIn,
  "/onay": Consent,
  "/hata": ErrorPage,
};

const root = document.getElementById("root");
if (!root) throw new Error("#root bulunamadı");
const Current = pages[location.pathname] ?? ErrorPage;
createRoot(root).render(
  <StrictMode>
    <Current />
  </StrictMode>,
);
