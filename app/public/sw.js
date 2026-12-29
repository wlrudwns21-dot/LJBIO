/* LJ-BIO 워크스페이스 서비스 워커
 * - 화면 이동(HTML)은 항상 네트워크 우선 → 배포 즉시 새 버전 반영, 오프라인이면 캐시된 화면
 * - 빌드 산출물(/assets/*, 파일명에 해시 포함)은 캐시 우선 → 재실행이 빠름
 * - Supabase 등 외부 API 요청은 건드리지 않음 (항상 실시간) */
const CACHE = "ljbio-v3";

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html")),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/") && /\.(js|css|woff2?)$/.test(url.pathname)) {
    e.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ||
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(req, copy));
            }
            return res;
          }),
      ),
    );
  }
});

/* ---- 푸시 알림 ---- */
self.addEventListener("push", (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = { title: "LJ-BIO", body: e.data ? e.data.text() : "" };
  }
  e.waitUntil(
    self.registration.showNotification(d.title || "LJ-BIO", {
      body: d.body || "",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: d.tag, // 같은 대화·문서의 알림은 하나로 합침
      renotify: !!d.tag,
      data: { section: d.section || "dashboard", tag: d.tag || "" },
    }),
  );
});

// 알림을 누르면 열려 있는 포털로 이동(없으면 새로 열기)하고 해당 메뉴로 보냄
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const section = (e.notification.data && e.notification.data.section) || "dashboard";
  // 메시지 알림이면 어느 대화방인지 함께 전달 (tag = "chat-<대화방 id>")
  const tag = (e.notification.data && e.notification.data.tag) || "";
  const conv = tag.indexOf("chat-") === 0 ? tag.slice(5) : "";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => new URL(c.url).pathname.startsWith("/portal"));
      if (open) {
        open.postMessage({ type: "push-go", section, conv });
        return open.focus();
      }
      return self.clients.openWindow(
        "/portal?go=" + encodeURIComponent(section) + (conv ? "&conv=" + encodeURIComponent(conv) : ""),
      );
    }),
  );
});
