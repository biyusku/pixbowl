import { type ComponentType, StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PAGE, type PagePath } from "../server/http/pages.ts";
import { START_PAGE, whenConsentRequired } from "./api.ts";
import { ConnectAssistant } from "./connect/connect-step.tsx";
import { HistoryPage } from "./history/history.tsx";
import { watchInstallOffer } from "./install.ts";
import { Account } from "./pages/account.tsx";
import { Consent } from "./pages/consent.tsx";
import { ErrorPage } from "./pages/error.tsx";
import { NewPassword } from "./pages/new-password.tsx";
import { Privacy } from "./pages/privacy.tsx";
import { SignIn, SignUp } from "./pages/sign-in.tsx";
import { Home } from "./intro/intro.tsx";
import { StartPage } from "./start/start.tsx";
import { CalculateTargets } from "./start/target-setup.tsx";
import { Targets } from "./targets/targets.tsx";
import { WeekPage } from "./week/week.tsx";
import { useAddress } from "./router.tsx";
import "./styles.css";

const pages: Record<PagePath, ComponentType> = {
  [PAGE.today]: Home,
  [PAGE.week]: WeekPage,
  [PAGE.targets]: Targets,
  [PAGE.account]: Account,
  [PAGE.history]: HistoryPage,
  [PAGE.signIn]: SignIn,
  [PAGE.signUp]: SignUp,
  [PAGE.newPassword]: NewPassword,
  [PAGE.start]: StartPage,
  [PAGE.calculate]: CalculateTargets,
  [PAGE.connect]: ConnectAssistant,
  [PAGE.consent]: Consent,
  [PAGE.privacy]: Privacy,
  [PAGE.error]: ErrorPage,
};

function App() {
  const Current = pages[useAddress().pathname as PagePath] ?? ErrorPage;
  return <Current />;
}

watchInstallOffer();
whenConsentRequired(() => location.replace(START_PAGE));

const root = document.getElementById("root");
if (!root) throw new Error("#root bulunamadı");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
