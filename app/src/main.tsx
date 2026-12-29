import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./context/AuthContext";
import { LangProvider } from "./i18n/LangContext";
import ErrorBoundary from "./components/ErrorBoundary";
import "./global.css";

// PWA: 배포 환경에서만 서비스 워커 등록 (개발 중 캐시 혼선 방지)
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

// 새 버전 자동 반영: 앱(탭)으로 돌아올 때 배포된 버전이 바뀌었으면 새로고침.
// 홈 화면 앱은 열려 있는 동안 예전 화면을 계속 쓰기 때문에 필요합니다.
if (import.meta.env.PROD) {
  const current = () =>
    document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')?.getAttribute("src") || "";
  let checking = false;
  const check = async () => {
    if (checking || document.visibilityState !== "visible") return;
    if (!window.location.pathname.startsWith("/portal")) return; // 사내 포털에서만
    checking = true;
    try {
      const html = await fetch("/index.html", { cache: "no-store" }).then((r) => (r.ok ? r.text() : ""));
      const latest = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1] || "";
      // 입력 중인 글이 사라지지 않도록, 무언가 입력하고 있을 때는 건너뜀
      const el = document.activeElement as HTMLInputElement | null;
      const typing = !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName); // 입력창에 커서가 있으면(키보드가 열려 있으면) 건너뜀
      const busy = typing || !!document.querySelector(".modalbox"); // 작성 중인 팝업이 있으면 건너뜀
      if (latest && current() && latest !== current() && !busy) window.location.reload();
    } catch {
      /* 오프라인 등은 무시 */
    } finally {
      checking = false;
    }
  };
  document.addEventListener("visibilitychange", check);
  window.addEventListener("focus", check);
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <LangProvider>
        <AuthProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </AuthProvider>
      </LangProvider>
    </BrowserRouter>
  </React.StrictMode>,
);
