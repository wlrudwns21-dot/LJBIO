import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { roleLabel } from "@/lib/theme";
import { isMaster } from "@/lib/access";
import { SECTIONS, type SectionKey } from "./sections/registry";
import { SectionNavContext } from "./nav";
import { Modal, useToast } from "./ui";
import { MobileTabBar, MobileMoreSheet } from "./MobileNav";
import { getPushState, enablePush, disablePush, needsInstall, inAppBrowser, platform, externalBrowserUrl, type PushState } from "@/lib/push";

/* 로그인한 사용자가 스스로 비밀번호를 바꾸는 모달 (임시 비번 → 새 비번) */
function ChangePasswordModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { changePassword } = useAuth();
  const flash = useToast();
  const [pw1, setPw1] = useState("");
  const [pw2, setPw2] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (open) { setPw1(""); setPw2(""); setErr(""); }
  }, [open]);

  async function submit() {
    setErr("");
    if (pw1.length < 6) { setErr("새 비밀번호는 6자 이상이어야 합니다."); return; }
    if (pw1 !== pw2) { setErr("두 비밀번호가 일치하지 않습니다."); return; }
    setBusy(true);
    const { error } = await changePassword(pw1);
    setBusy(false);
    if (error) { setErr("변경 실패: " + error); return; }
    flash("비밀번호가 변경되었습니다");
    onClose();
  }

  const fld: React.CSSProperties = {
    marginTop: 5, width: "100%", padding: "11px 13px",
    border: "1.5px solid rgba(12,15,13,0.14)", borderRadius: 9, fontSize: 16,
  };
  const lbl: React.CSSProperties = { fontSize: 12.5, fontWeight: 600, color: "#4A4C55" };

  return (
    <Modal open={open} onClose={onClose} width={420}>
      <h2 style={{ fontSize: 19, fontWeight: 700 }}>🔑 비밀번호 변경</h2>
      <div style={{ fontSize: 12.5, color: "#84908A", marginTop: 4, lineHeight: 1.5 }}>
        임시 비밀번호로 로그인하셨다면, 여기서 본인만 아는 새 비밀번호로 바꿔주세요.
      </div>
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <label style={lbl}>새 비밀번호</label>
          <input type="password" value={pw1} onChange={(e) => setPw1(e.target.value)} placeholder="6자 이상" style={fld} autoFocus />
        </div>
        <div>
          <label style={lbl}>새 비밀번호 확인</label>
          <input
            type="password" value={pw2} onChange={(e) => setPw2(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && submit()}
            placeholder="다시 입력" style={fld}
          />
        </div>
        {err && <div style={{ fontSize: 12.5, color: "#C4553E", fontWeight: 600 }}>{err}</div>}
      </div>
      <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 10 }}>
        <button onClick={onClose} className="gbtn" style={{ padding: "11px 20px", border: "1px solid rgba(12,15,13,0.14)", borderRadius: 9, background: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
          취소
        </button>
        <button onClick={submit} disabled={busy} className="pbtn" style={{ padding: "11px 24px", border: "none", borderRadius: 9, background: busy ? "#9AA29C" : "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 14, fontWeight: 600, cursor: busy ? "default" : "pointer" }}>
          {busy ? "변경 중…" : "변경"}
        </button>
      </div>
    </Modal>
  );
}

/* 알림을 켤 수 없을 때: 상황(다른 앱 안 브라우저 · 미설치 · 차단)과 기종에 맞는 해결 방법 안내 */
type PushHelpKind = "inapp" | "install" | "denied" | "unsupported";
function PushHelpModal({ kind, onClose, onRetry }: { kind: PushHelpKind | null; onClose: () => void; onRetry: () => void }) {
  if (!kind) return null;
  const os = platform();
  const ext = externalBrowserUrl();
  const title =
    kind === "inapp" ? "다른 앱 안에서 열려 있습니다"
    : kind === "install" ? "홈 화면에 추가한 뒤 켤 수 있습니다"
    : kind === "denied" ? "알림이 차단되어 있습니다"
    : "이 브라우저는 알림을 지원하지 않습니다";
  const steps: string[] =
    kind === "inapp"
      ? [
          "카카오톡·네이버 등 앱 안의 화면에서는 알림을 켤 수 없습니다.",
          os === "ios" ? "Safari를 열어 www.bio-lj.com/portal 에 접속하세요." : "Chrome을 열어 www.bio-lj.com/portal 에 접속하세요.",
          os === "ios" ? "공유 버튼 → '홈 화면에 추가' 후 그 아이콘으로 실행해 알림을 켭니다." : "⋮ 메뉴 → '앱 설치' 후 알림을 켭니다.",
        ]
      : kind === "install"
        ? [
            "Safari로 www.bio-lj.com/portal 에 접속합니다.",
            "아래쪽 공유 버튼 → '홈 화면에 추가'를 누릅니다.",
            "홈 화면의 LJ-BIO 아이콘으로 실행한 뒤 알림 스위치를 누릅니다.",
            "iOS 16.4 이상이어야 합니다. (설정 → 일반 → 정보에서 확인)",
          ]
        : kind === "denied"
          ? os === "android"
            ? [
                "주소창 왼쪽 자물쇠(조절) 아이콘 → 권한 → 알림 → '허용'으로 바꿉니다.",
                "안 보이면 Chrome ⋮ → 설정 → 사이트 설정 → 알림 → 차단됨 목록의 bio-lj.com → 허용",
                "폰 설정 → 애플리케이션 → Chrome(설치했다면 LJ-BIO도) → 알림 → 허용",
                "이 화면으로 돌아와 아래 '다시 시도'를 누릅니다.",
              ]
            : os === "ios"
              ? [
                  "iPhone 설정 → 알림 → LJ-BIO → '알림 허용'을 켭니다.",
                  "목록에 LJ-BIO가 없으면 홈 화면 아이콘을 삭제하고 Safari에서 다시 '홈 화면에 추가'합니다.",
                  "이 화면으로 돌아와 아래 '다시 시도'를 누릅니다.",
                ]
              : [
                  "주소창 왼쪽 자물쇠(조절) 아이콘을 누릅니다.",
                  "'알림'을 '허용'으로 바꿉니다. (또는 '권한 재설정')",
                  "아래 '다시 시도'를 누릅니다.",
                ]
          : ["Chrome, Edge, Safari 최신 버전에서 열어 주세요."];
  return (
    <Modal open onClose={onClose} width={440}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.35 }}>🔔 {title}</h2>
        <span onClick={onClose} style={{ cursor: "pointer", fontSize: 22, color: "#84908A", lineHeight: 1 }}>×</span>
      </div>
      <ol style={{ margin: "14px 0 0", paddingLeft: 20, display: "flex", flexDirection: "column", gap: 9, fontSize: 14, lineHeight: 1.55, color: "#2A2D33" }}>
        {steps.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ol>
      <div style={{ marginTop: 20, display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap" }}>
        {kind === "inapp" && ext && (
          <a href={ext} className="pbtn" style={{ textDecoration: "none", padding: "11px 18px", borderRadius: 9, background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 14, fontWeight: 600 }}>
            {os === "ios" ? "Safari에서 열기" : "Chrome에서 열기"}
          </a>
        )}
        {kind === "denied" && (
          <button onClick={onRetry} className="pbtn" style={{ padding: "11px 18px", border: "none", borderRadius: 9, background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            다시 시도
          </button>
        )}
        <button onClick={onClose} className="gbtn" style={{ padding: "11px 18px", border: "1px solid rgba(12,15,13,0.14)", borderRadius: 9, background: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
          닫기
        </button>
      </div>
    </Modal>
  );
}

type Badges = Partial<Record<string, number>>;

const DEMO_BADGES: Badges = { chat: 5, mail: 2, approvals: 3, hr: 2, admin: 3, inquiries: 1 };

/** 계정별 새 항목 뱃지 — 각 섹션의 '마지막 확인 시각(section_seen)' 이후
 *  등록된 건수를 세고, 그 계정이 메뉴를 열면 확인 시각을 갱신해 뱃지를 지웁니다.
 *  계정마다 확인 기록이 달라 뱃지도 계정별로 다르게 표시됩니다. */
const SEEN_DEFS: {
  key: SectionKey;
  table: string;
  /** 본인이 등록한 건 제외하는 필터 */
  exclude?: (q: any, me: { id: string; name: string }) => any;
}[] = [
  { key: "notices", table: "notices" },
  { key: "inquiries", table: "inquiries" },
  { key: "tasks", table: "tasks" },
  { key: "schedule", table: "calendar_events" },
  { key: "chat", table: "messages", exclude: (q, me) => q.neq("sender_id", me.id) },
  { key: "approvals", table: "approvals", exclude: (q, me) => q.neq("drafter", me.name) },
  { key: "files", table: "files", exclude: (q, me) => q.neq("uploader", me.name) },
  { key: "partners", table: "partners" },
  { key: "hr", table: "leaves", exclude: (q, me) => q.neq("name", me.name) },
];

const EPOCH = "1970-01-01T00:00:00Z";

function useNavBadges(profile: { id: string; name: string } | null) {
  const [b, setB] = useState<Badges>(isSupabaseConfigured ? {} : DEMO_BADGES);

  useEffect(() => {
    if (!isSupabaseConfigured || !profile?.id) return;
    let stop = false;
    const load = async () => {
      try {
        const { data: seenRows } = await supabase
          .from("section_seen")
          .select("section,seen_at")
          .eq("profile_id", profile.id);
        const seen = Object.fromEntries(
          ((seenRows || []) as { section: string; seen_at: string }[]).map((r) => [
            r.section,
            r.seen_at,
          ]),
        );
        const counts = await Promise.all([
          ...SEEN_DEFS.map(async (d) => {
            let q: any = supabase
              .from(d.table)
              .select("*", { count: "exact", head: true })
              .gt("created_at", seen[d.key] || EPOCH);
            if (d.exclude) q = d.exclude(q, profile);
            const { count } = await q;
            return [d.key, count || 0] as const;
          }),
          // 관리자: 가입 승인 대기(처리 전까지 유지) · 메일: 안 읽음
          (async () => {
            const { count } = await supabase
              .from("profiles")
              .select("*", { count: "exact", head: true })
              .eq("status", "pending");
            return ["admin", count || 0] as const;
          })(),
          (async () => {
            const { count } = await supabase
              .from("mails")
              .select("*", { count: "exact", head: true })
              .eq("folder", "inbox")
              .eq("unread", true);
            return ["mail", count || 0] as const;
          })(),
        ]);
        if (!stop) setB(Object.fromEntries(counts));
      } catch {
        /* ignore */
      }
    };
    load();
    const t = setInterval(load, 60000); // 1분마다 갱신
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [profile?.id]);

  const markSeen = (k: SectionKey) => {
    setB((prev) => (prev[k] ? { ...prev, [k]: 0 } : prev));
    if (isSupabaseConfigured && profile?.id && SEEN_DEFS.some((d) => d.key === k)) {
      supabase
        .from("section_seen")
        .upsert({ profile_id: profile.id, section: k, seen_at: new Date().toISOString() })
        .then(() => {});
    }
  };

  return { badges: b, markSeen };
}

export default function PortalShell() {
  const { profile, logout } = useAuth();
  const [section, setSection] = useState<SectionKey>("dashboard");
  const [drawer, setDrawer] = useState(false);
  const [pwOpen, setPwOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false); // 모바일 '전체' 메뉴
  const { badges, markSeen } = useNavBadges(
    profile ? { id: profile.id, name: profile.name } : null,
  );

  // 모바일: A4 문서 시트를 화면 폭에 맞춰 축소 (portal.css의 --a4zoom 사용)
  useEffect(() => {
    const set = () =>
      document.documentElement.style.setProperty(
        "--a4zoom",
        String(Math.min(1, (window.innerWidth - 28) / 794)),
      );
    set();
    window.addEventListener("resize", set);
    return () => window.removeEventListener("resize", set);
  }, []);

  // 푸시 알림: 이 기기의 수신 상태 + 켜기/끄기
  const flash = useToast();
  const [push, setPush] = useState<PushState>("unsupported");
  const [pushHelp, setPushHelp] = useState<PushHelpKind | null>(null);
  // 기기 설정에서 알림을 바꾸고 돌아오면 바로 반영되도록, 앱으로 돌아올 때마다 상태를 다시 확인
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") getPushState().then(setPush);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);
  async function togglePush() {
    // 저장해 둔 값이 아니라 지금 기기의 실제 권한 상태를 기준으로 판단
    const st = await getPushState();
    setPush(st);
    if (inAppBrowser()) return setPushHelp("inapp");
    if (st === "unsupported") return setPushHelp(needsInstall() ? "install" : "unsupported");
    if (st === "denied") return setPushHelp("denied");
    try {
      if (st === "on") {
        setPush(await disablePush());
        flash("이 기기의 알림을 껐습니다");
      } else if (profile?.id) {
        const r = await enablePush(profile.id);
        setPush(r);
        if (r === "on") {
          setPushHelp(null);
          flash("알림을 켰습니다");
        } else if (r === "denied") setPushHelp("denied");
        else flash("알림을 켜지 못했습니다. 허용 창에서 '허용'을 눌러 주세요");
      }
    } catch {
      flash("알림 설정에 실패했습니다. 잠시 후 다시 시도해 주세요");
    }
  }
  // 알림을 눌러 들어온 경우 해당 메뉴로 이동
  const goRef = useRef<(k: SectionKey) => void>(() => {});
  useEffect(() => {
    const valid = (k: string | null): k is SectionKey => !!k && SECTIONS.some((x) => x.key === k);
    // 메시지 알림이면 열어야 할 대화방을 메시지 화면에 전달
    const openConv = (conv?: string | null) => {
      if (!conv) return;
      try {
        sessionStorage.setItem("ljbio_open_conv", conv);
      } catch {
        /* ignore */
      }
      window.dispatchEvent(new Event("ljbio-open-conv"));
    };
    const params = new URLSearchParams(window.location.search);
    const q = params.get("go");
    if (valid(q)) {
      goRef.current(q);
      openConv(params.get("conv"));
      window.history.replaceState(null, "", window.location.pathname);
    }
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === "push-go" && valid(e.data.section)) {
        goRef.current(e.data.section);
        openConv(e.data.conv);
      }
    };
    navigator.serviceWorker?.addEventListener("message", onMsg);
    return () => navigator.serviceWorker?.removeEventListener("message", onMsg);
  }, []);

  // 네이티브 앱(Capacitor): 안드로이드 뒤로가기 버튼 처리
  // 열린 것부터 닫고(전체 메뉴 → 팝업 → 대화방·메일) → 홈으로 → 홈에서는 앱 종료
  const backRef = useRef<() => void>(() => {});
  backRef.current = () => {
    const cap = (window as any).Capacitor?.Plugins?.App;
    if (moreOpen) return setMoreOpen(false);
    const sheet = document.querySelector<HTMLElement>(".m-sheet-wrap");
    if (sheet) return sheet.click();
    const boxes = document.querySelectorAll<HTMLElement>(".modalbox");
    const box = boxes[boxes.length - 1];
    if (box) {
      const x = [...box.querySelectorAll<HTMLElement>("span,button")].find(
        (el) => el.textContent?.trim() === "×",
      );
      if (x) return x.click();
    }
    const back = document.querySelector<HTMLElement>(
      ".g-chat.chat-open .chat-back, .g-mail.mail-open .mail-back",
    );
    if (back) return back.click();
    if (section !== "dashboard") return go("dashboard");
    cap?.exitApp?.();
  };
  useEffect(() => {
    const cap = (window as any).Capacitor?.Plugins?.App;
    if (!cap?.addListener) return;
    let handle: { remove?: () => void } | undefined;
    Promise.resolve(cap.addListener("backButton", () => backRef.current())).then(
      (h: { remove?: () => void }) => (handle = h),
    );
    return () => handle?.remove?.();
  }, []);

  const me = profile ?? {
    name: "지경준",
    role: "admin" as const,
    dept: "경영지원",
    init: "지",
    email: "kyungjun.ji@bio-lj.com",
  };
  const meInit = me.init || me.name.charAt(0);
  const isManagerUp = me.role === "admin" || me.role === "manager";
  const meIsMaster = isMaster(me);
  // 파일 관리·재무 현황은 팀장급 이상만, 관리자 메뉴는 마스터(지경준)만 노출
  const navSections = SECTIONS.filter((s) => {
    if (s.key === "files" || s.key === "finance") return isManagerUp;
    if (s.key === "admin") return meIsMaster;
    return true;
  });

  const active = useMemo(
    () => SECTIONS.find((s) => s.key === section) || SECTIONS[0],
    [section],
  );
  const Active = active.Component;

  const go = (k: SectionKey) => {
    setSection(k);
    setDrawer(false);
    setMoreOpen(false);
    window.scrollTo(0, 0);
    markSeen(k); // 이 계정의 확인 기록 → 뱃지 제거 (계정별 독립)
  };
  goRef.current = go;

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      {/* SIDEBAR */}
      <aside
        className={"app-sidebar" + (drawer ? " open" : "")}
        style={{
          width: 250,
          flexShrink: 0,
          background: "#0B0E0C",
          display: "flex",
          flexDirection: "column",
          position: "sticky",
          top: 0,
          height: "100vh",
        }}
      >
        <div style={{ padding: "24px 22px 18px", borderBottom: "1px solid rgba(255,255,255,0.08)" }}>
          <Link
            to="/"
            style={{
              textDecoration: "none",
              fontFamily: "'Space Grotesk',sans-serif",
              fontSize: 21,
              fontWeight: 700,
              letterSpacing: "-0.02em",
              color: "#fff",
            }}
          >
            LJ<span style={{ color: "#46D08A" }}>-BIO</span>
          </Link>
          <div className="mono" style={{ marginTop: 3, fontSize: 10, letterSpacing: "0.18em", color: "rgba(255,255,255,0.4)" }}>
            WORKSPACE
          </div>
        </div>
        <nav style={{ flex: 1, overflowY: "auto", padding: "14px 12px", display: "flex", flexDirection: "column", gap: 3 }}>
          {navSections.map((s) => {
            const on = s.key === section;
            const badge = badges[s.key] || 0;
            return (
              <a
                key={s.key}
                className="navitem"
                onClick={() => go(s.key)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: "11px 13px",
                  borderRadius: 11,
                  cursor: "pointer",
                  fontSize: 14,
                  fontWeight: on ? 600 : 500,
                  color: on ? "#fff" : "rgba(255,255,255,0.62)",
                  background: on
                    ? "linear-gradient(110deg,rgba(14,123,78,0.9),rgba(70,208,138,0.55))"
                    : "transparent",
                }}
              >
                <span style={{ width: 20, textAlign: "center", fontSize: 15 }}>{s.icon}</span>
                <span style={{ flex: 1 }}>{s.nav}</span>
                {badge > 0 && (
                  <span
                    style={{
                      minWidth: 19,
                      height: 19,
                      padding: "0 5px",
                      borderRadius: 20,
                      background: "#0E7B4E",
                      color: "#fff",
                      fontSize: 11,
                      fontWeight: 700,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {badge}
                  </span>
                )}
              </a>
            );
          })}
        </nav>
        <div style={{ padding: "14px 16px", borderTop: "1px solid rgba(255,255,255,0.08)", display: "flex", alignItems: "center", gap: 11 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 11,
              background: "linear-gradient(135deg,#0E7B4E,#46D08A)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#fff",
              fontWeight: 700,
              fontSize: 15,
              flexShrink: 0,
            }}
          >
            {meInit}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: "#fff", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
              {me.name}
            </div>
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.5)" }}>
              {roleLabel(me.role)} · {me.dept}
            </div>
          </div>
          <span
            onClick={togglePush}
            title={push === "on" ? "알림 켜짐 (눌러서 끄기)" : "알림 켜기"}
            style={{ cursor: "pointer", fontSize: 16, marginRight: 4, opacity: push === "on" ? 1 : 0.45 }}
          >
            {push === "on" ? "🔔" : "🔕"}
          </span>
          <span
            onClick={() => setPwOpen(true)}
            title="비밀번호 변경"
            style={{ cursor: "pointer", color: "rgba(255,255,255,0.5)", fontSize: 16, marginRight: 4 }}
          >
            🔑
          </span>
          <span onClick={() => logout()} title="로그아웃" style={{ cursor: "pointer", color: "rgba(255,255,255,0.5)", fontSize: 17 }}>
            ⏻
          </span>
        </div>
      </aside>
      <ChangePasswordModal open={pwOpen} onClose={() => setPwOpen(false)} />
      <PushHelpModal kind={pushHelp} onClose={() => setPushHelp(null)} onRetry={togglePush} />
      <div className={"sb-overlay" + (drawer ? " open" : "")} onClick={() => setDrawer(false)} />

      {/* MAIN */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", background: "#EEF2EF" }}>
        <header
          className="app-topbar"
          style={{
            position: "sticky",
            top: 0,
            zIndex: 40,
            background: "rgba(255,255,255,0.85)",
            backdropFilter: "blur(18px)",
            borderBottom: "1px solid rgba(12,15,13,0.08)",
            padding: "14px 30px",
            display: "flex",
            alignItems: "center",
            gap: 20,
          }}
        >
          <button
            className="nav-burger"
            aria-label="메뉴"
            onClick={() => setDrawer(true)}
            style={{
              width: 40,
              height: 40,
              flexShrink: 0,
              border: "1px solid rgba(12,15,13,0.12)",
              background: "#fff",
              borderRadius: 10,
              alignItems: "center",
              justifyContent: "center",
              flexDirection: "column",
              gap: 4,
              cursor: "pointer",
              padding: 0,
            }}
          >
            <span style={{ display: "block", width: 17, height: 2, background: "#0C0F0D", borderRadius: 2 }} />
            <span style={{ display: "block", width: 17, height: 2, background: "#0C0F0D", borderRadius: 2 }} />
            <span style={{ display: "block", width: 17, height: 2, background: "#0C0F0D", borderRadius: 2 }} />
          </button>
          {/* 모바일 홈에서는 화면 제목 대신 브랜드 표시 */}
          {section === "dashboard" && (
            <div className="m-brand" style={{ fontFamily: "'Space Grotesk',sans-serif", fontSize: 21, fontWeight: 700, letterSpacing: "-0.02em" }}>
              LJ<span style={{ color: "#0E7B4E" }}>-BIO</span>
            </div>
          )}
          <div className={section === "dashboard" ? "m-hide-title" : undefined}>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.02em" }}>{active.title}</div>
            <div style={{ fontSize: 12.5, color: "#84908A", marginTop: 1 }}>{active.sub}</div>
          </div>
          <div style={{ flex: 1 }} />
          <Link
            to="/"
            className="gbtn topbar-home"
            title="고객 홈페이지로 이동"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 7,
              textDecoration: "none",
              padding: "9px 15px",
              border: "1px solid rgba(12,15,13,0.14)",
              borderRadius: 10,
              background: "#fff",
              color: "#0C0F0D",
              fontSize: 13,
              fontWeight: 600,
              whiteSpace: "nowrap",
            }}
          >
            🌐 고객 홈페이지
          </Link>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 11,
              background: "linear-gradient(135deg,#0E7B4E,#46D08A)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              color: "#fff",
              fontWeight: 700,
              fontSize: 15,
            }}
          >
            {meInit}
          </div>
        </header>

        <main className="app-main" style={{ flex: 1, overflowY: "auto", padding: 30 }}>
          <SectionNavContext.Provider value={go}>
            <Active />
          </SectionNavContext.Provider>
        </main>
      </div>

      {/* 모바일(앱) 전용: 하단 탭바 + 전체 메뉴 */}
      <MobileMoreSheet
        open={moreOpen}
        me={me}
        items={navSections}
        section={section}
        badges={badges}
        onGo={go}
        onClose={() => setMoreOpen(false)}
        onPassword={() => { setMoreOpen(false); setPwOpen(true); }}
        push={push}
        onPush={togglePush}
        onLogout={() => logout()}
      />
      <MobileTabBar
        section={section}
        moreOpen={moreOpen}
        badges={badges}
        onGo={go}
        onMore={() => setMoreOpen((v) => !v)}
      />
    </div>
  );
}
