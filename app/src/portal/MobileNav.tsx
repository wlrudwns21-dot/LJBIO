import { Link } from "react-router-dom";
import { roleLabel } from "@/lib/theme";
import type { SectionKey } from "./sections/registry";

/* 모바일(앱) 전용 내비게이션 — 하단 탭바 + '전체' 메뉴 화면.
 * 데스크탑에서는 portal.css에서 숨겨지고, 860px 이하에서만 보입니다. */

type NavItem = { key: SectionKey; icon: string; nav: string };
type Me = { name: string; role: string; dept: string; init?: string | null };

const ico = (d: React.ReactNode) => (
  <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    {d}
  </svg>
);
const ICON = {
  home: ico(<><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V20h5v-6h4v6h5V9.5" /></>),
  tasks: ico(<><rect x="4" y="3.5" width="16" height="17" rx="3" /><path d="m8.5 12 2.4 2.4 4.6-4.8" /></>),
  approvals: ico(<><path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z" /><path d="M14 3.5v5h5" /><path d="M8.5 15.5c1.2-2.4 2-2.4 2.6-.6.5 1.4 1.200 1.300 1.900.200.500-.800 1-.800 2.500.400" /></>),
  chat: ico(<path d="M20.500 11.500a8 8 0 0 1-11.800 7L4 20l1.500-4.500A8 8 0 1 1 20.500 11.500z" />),
  more: ico(<><rect x="4" y="4" width="6.500" height="6.500" rx="1.800" /><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.800" /><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.800" /><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.800" /></>),
};

const TABS: { key: SectionKey | "more"; label: string; icon: React.ReactNode }[] = [
  { key: "dashboard", label: "홈", icon: ICON.home },
  { key: "tasks", label: "업무", icon: ICON.tasks },
  { key: "approvals", label: "결재", icon: ICON.approvals },
  { key: "chat", label: "메시지", icon: ICON.chat },
  { key: "more", label: "전체", icon: ICON.more },
];
const TAB_KEYS = new Set<string>(["dashboard", "tasks", "approvals", "chat"]);

export function MobileTabBar({
  section,
  moreOpen,
  badges,
  onGo,
  onMore,
}: {
  section: SectionKey;
  moreOpen: boolean;
  badges: Partial<Record<string, number>>;
  onGo: (k: SectionKey) => void;
  onMore: () => void;
}) {
  // 탭에 없는 메뉴의 새 항목 합계 → '전체' 탭에 점 표시
  const otherBadge = Object.entries(badges).some(([k, v]) => !TAB_KEYS.has(k) && (v || 0) > 0);
  return (
    <nav className="m-tabbar" aria-label="주요 메뉴">
      {TABS.map((t) => {
        const on = t.key === "more" ? moreOpen || !TAB_KEYS.has(section) : !moreOpen && section === t.key;
        const badge = t.key === "more" ? 0 : badges[t.key] || 0;
        return (
          <button
            key={t.key}
            className={"m-tab" + (on ? " on" : "")}
            onClick={() => (t.key === "more" ? onMore() : onGo(t.key))}
            aria-current={on ? "page" : undefined}
          >
            <span className="m-tab-ico">
              {t.icon}
              {badge > 0 && <span className="m-tab-badge">{badge > 99 ? "99+" : badge}</span>}
              {t.key === "more" && otherBadge && <span className="m-tab-dot" />}
            </span>
            <span className="m-tab-label">{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function MobileMoreSheet({
  open,
  me,
  items,
  section,
  badges,
  onGo,
  onClose,
  onPassword,
  onLogout,
  push,
  onPush,
}: {
  open: boolean;
  me: Me;
  items: NavItem[];
  section: SectionKey;
  badges: Partial<Record<string, number>>;
  onGo: (k: SectionKey) => void;
  onClose: () => void;
  onPassword: () => void;
  onLogout: () => void;
  push: "on" | "off" | "denied" | "unsupported";
  onPush: () => void;
}) {
  if (!open) return null;
  return (
    <div className="m-more" role="dialog" aria-label="전체 메뉴">
      <div className="m-more-head">
        <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.02em" }}>전체 메뉴</div>
        <button className="m-more-close" onClick={onClose} aria-label="닫기">
          ×
        </button>
      </div>

      <div className="m-more-body">
        {/* 내 프로필 */}
        <div className="m-profile">
          <div className="m-avatar">{me.init || me.name.charAt(0)}</div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>{me.name}</div>
            <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", marginTop: 2 }}>
              {roleLabel(me.role as never)} · {me.dept}
            </div>
          </div>
        </div>

        {/* 모든 메뉴 */}
        <div className="m-grid">
          {items.map((s) => {
            const badge = badges[s.key] || 0;
            return (
              <button key={s.key} className={"m-cell" + (s.key === section ? " on" : "")} onClick={() => onGo(s.key)}>
                <span className="m-cell-ico">
                  {s.icon}
                  {badge > 0 && <span className="m-tab-badge">{badge > 99 ? "99+" : badge}</span>}
                </span>
                <span className="m-cell-label">{s.nav}</span>
              </button>
            );
          })}
        </div>

        {/* 계정 */}
        <div className="m-list">
          <button className="m-row" onClick={onPush}>
            <span>{push === "on" ? "🔔" : "🔕"}</span>
            <span style={{ flex: 1 }}>
              알림
              <span style={{ display: "block", fontSize: 12, fontWeight: 500, color: "#84908A", marginTop: 2 }}>
                {push === "on"
                  ? "새 프로젝트 · 결재 · 메시지 · 공지 · 일정"
                  : push === "denied"
                    ? "차단됨 · 눌러서 해결 방법 보기"
                    : push === "unsupported"
                      ? "이 브라우저에서는 사용 불가 · iPhone은 홈 화면에 추가 후 사용"
                      : "눌러서 이 기기의 알림 켜기"}
              </span>
            </span>
            <span className={"m-switch" + (push === "on" ? " on" : "")} />
          </button>
          <button className="m-row" onClick={onPassword}>
            <span>🔑</span>
            <span style={{ flex: 1 }}>비밀번호 변경</span>
            <span className="m-chev">›</span>
          </button>
          <Link className="m-row" to="/" style={{ textDecoration: "none" }}>
            <span>🌐</span>
            <span style={{ flex: 1 }}>고객 홈페이지</span>
            <span className="m-chev">›</span>
          </Link>
          <button className="m-row" onClick={onLogout} style={{ color: "#C4553E" }}>
            <span>⏻</span>
            <span style={{ flex: 1 }}>로그아웃</span>
          </button>
        </div>
      </div>
    </div>
  );
}
