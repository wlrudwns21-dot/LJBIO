import type { CapacitorConfig } from "@capacitor/cli";

/* LJ-BIO 워크스페이스 — 네이티브 앱(안드로이드·iOS) 껍데기.
 *
 * 앱은 운영 중인 웹 포털을 그대로 불러옵니다(server.url).
 *  - 웹을 배포하면 앱에도 즉시 반영되어, 화면을 고칠 때마다 앱을 다시 올릴 필요가 없습니다.
 *  - Supabase 키 등 환경 변수를 앱 빌드에 넣지 않아도 됩니다.
 * 주소가 바뀌면 아래 PORTAL_URL만 고치고 `npx cap sync` 하세요. */
const PORTAL_URL = "https://ljbio.vercel.app/portal";

const config: CapacitorConfig = {
  appId: "com.ljbio.workspace",
  appName: "LJ-BIO",
  webDir: "dist",
  server: {
    url: PORTAL_URL,
    cleartext: false,
  },
  android: {
    backgroundColor: "#0B0E0C",
  },
  ios: {
    backgroundColor: "#0B0E0C",
    contentInset: "never",
  },
};

export default config;
