import { supabase, isSupabaseConfigured } from "@/lib/supabase";

/* 웹 푸시 알림 — 이 기기를 알림 수신 기기로 등록/해제합니다.
 * 발송은 서버(Edge Function push-notify)가 DB 트리거로 수행합니다. */

// 공개키(노출돼도 안전). 개인키는 Supabase Vault에만 있습니다.
const VAPID_PUBLIC =
  "BMvux3165I0qkiMrlcnlZg7Oh0eK3U3UtDfE_gJnnRy52WnsFbhWoJeCCoAY3iZAPch54oIMLTCkoLBIhpkFwqU";

export type PushState = "on" | "off" | "denied" | "unsupported";

export const pushSupported = () =>
  isSupabaseConfigured &&
  typeof window !== "undefined" &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

/** iPhone/iPad에서 홈 화면에 추가하지 않고 Safari로 연 경우 (푸시 불가) */
export const needsInstall = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) &&
  !(window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone);

function keyBytes(b64: string) {
  const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ?? (await navigator.serviceWorker.register("/sw.js"));
}

export async function getPushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    return sub ? "on" : "off";
  } catch {
    return "off";
  }
}

/** 알림 허용을 요청하고 이 기기를 등록합니다. 성공하면 "on". */
export async function enablePush(profileId: string): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return perm === "denied" ? "denied" : "off";
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(VAPID_PUBLIC) }));
  const j = sub.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      profile_id: profileId,
      endpoint: sub.endpoint,
      p256dh: j.keys?.p256dh ?? "",
      auth: j.keys?.auth ?? "",
      user_agent: navigator.userAgent.slice(0, 180),
    },
    { onConflict: "endpoint" },
  );
  if (error) {
    await sub.unsubscribe().catch(() => {});
    throw new Error(error.message);
  }
  return "on";
}

export async function disablePush(): Promise<PushState> {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await supabase.from("push_subscriptions").delete().eq("endpoint", sub.endpoint);
    await sub.unsubscribe().catch(() => {});
  }
  return "off";
}

/** 카카오톡·네이버 등 다른 앱 안에서 열린 브라우저 (알림 권한을 받을 수 없음) */
export const inAppBrowser = (): "kakao" | "other" | null => {
  const ua = navigator.userAgent;
  if (/KAKAOTALK/i.test(ua)) return "kakao";
  if (/NAVER\(inapp|Instagram|FBAN|FBAV|Line\/|DaumApps|everytimeApp/i.test(ua)) return "other";
  return null;
};
export const platform = (): "ios" | "android" | "pc" =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) ? "ios" : /android/i.test(navigator.userAgent) ? "android" : "pc";

/** 지금 페이지를 기기의 기본 브라우저(Chrome/Safari)에서 여는 주소. 불가능하면 null */
export function externalBrowserUrl(): string | null {
  const here = window.location.origin + "/portal";
  if (inAppBrowser() === "kakao") return "kakaotalk://web/openExternal?url=" + encodeURIComponent(here);
  if (platform() === "android")
    return `intent://${window.location.host}/portal#Intent;scheme=https;package=com.android.chrome;end`;
  return null;
}
