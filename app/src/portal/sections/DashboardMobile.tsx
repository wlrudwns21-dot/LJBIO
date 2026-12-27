import { fmtDT } from "@/lib/dates";
import { noticeTagStyle } from "@/lib/theme";
import { taskStatus } from "../data/taskUtils";
import type { SectionKey } from "./registry";
import type { TaskFull, Notice, CalendarEvent } from "@/types/database";

/* 모바일(앱) 홈 — 한 손으로 훑어보는 순서로 배치:
 * 인사 → 오늘 요약(진행률·지연·마감·결재) → 바로가기 → 내 할 일 → 일정 → 공지 */

type DashEvent = CalendarEvent & { day?: string | null; mon?: string | null };

const EVENT_COLOR: Record<string, string> = {
  회의: "#2A6FDB", 마감: "#D14343", 출장: "#C6803A", 점검: "#84908A", 제출: "#0E7B4E",
};
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const DAY = 86400000;

/** 마감일 → 'D-3' · '오늘' · '지연 2일' */
function dueLabel(due: string | null, today: string): { text: string; tone: "late" | "soon" | "normal" } | null {
  if (!due) return null;
  const diff = Math.round((new Date(due).getTime() - new Date(today).getTime()) / DAY);
  if (isNaN(diff)) return null;
  if (diff < 0) return { text: `지연 ${-diff}일`, tone: "late" };
  if (diff === 0) return { text: "오늘 마감", tone: "soon" };
  return { text: `D-${diff}`, tone: diff <= 3 ? "soon" : "normal" };
}
const TONE = {
  late: { bg: "#FDECEC", color: "#D14343" },
  soon: { bg: "#FFF2DE", color: "#B5700F" },
  normal: { bg: "#EEF1EE", color: "#6B7280" },
};
const ST = {
  todo: { label: "대기", color: "#9AA29C" },
  doing: { label: "진행", color: "#2A6FDB" },
  review: { label: "검토", color: "#C6803A" },
  done: { label: "완료", color: "#0E7B4E" },
};

const card: React.CSSProperties = {
  background: "#fff",
  border: "1px solid rgba(12,15,13,0.06)",
  borderRadius: 20,
  padding: "18px 16px",
};
const secHead: React.CSSProperties = {
  display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10,
};
const more: React.CSSProperties = {
  border: "none", background: "transparent", color: "#0E7B4E", fontSize: 13, fontWeight: 600, padding: "6px 2px", cursor: "pointer",
};

export default function DashboardMobile({
  meName,
  tasks,
  notices,
  events,
  approvalsPending,
  loading,
  go,
}: {
  meName: string;
  tasks: TaskFull[];
  notices: Notice[];
  events: DashEvent[];
  approvalsPending: number;
  loading: boolean;
  go: (k: SectionKey) => void;
}) {
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const weekEnd = new Date(now.getTime() + 7 * DAY).toISOString().slice(0, 10);

  const active = tasks.filter((t) => taskStatus(t) !== "done");
  const doneCount = tasks.length - active.length;
  const pct = tasks.length ? Math.round((doneCount / tasks.length) * 100) : 0;
  const late = active.filter((t) => t.due && t.due < today);
  const dueWeek = active.filter((t) => t.due && t.due >= today && t.due <= weekEnd);

  // 내 할 일: 내 담당 과제 우선(없으면 전체), 지연 → 마감 임박 순
  const mine = active.filter((t) => t.assignee === meName);
  const pool = mine.length ? mine : active;
  const todo = [...pool]
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"))
    .slice(0, 5);

  const upcoming = [...events]
    .filter((e) => (e.event_date || "").slice(0, 10) >= today)
    .sort((a, b) => (a.event_date || "").localeCompare(b.event_date || ""))
    .slice(0, 3);
  const evDate = (e: DashEvent) => {
    const d = e.event_date ? new Date(e.event_date) : null;
    return d && !isNaN(d.getTime())
      ? { day: String(d.getDate()), wk: WEEK[d.getDay()], today: e.event_date!.slice(0, 10) === today }
      : { day: e.day || "", wk: "", today: false };
  };

  const hour = now.getHours();
  const hello = hour < 12 ? "좋은 아침입니다" : hour < 18 ? "안녕하세요" : "오늘도 수고하셨습니다";

  const quick: { k: SectionKey; icon: string; label: string }[] = [
    { k: "docs", icon: "📄", label: "문서 생성" },
    { k: "schedule", icon: "📅", label: "일정" },
    { k: "hr", icon: "🏖", label: "휴가 신청" },
    { k: "mail", icon: "✉️", label: "메일" },
  ];

  return (
    <div className="fade" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {/* 인사 */}
      <div style={{ padding: "2px 4px 0" }}>
        <div style={{ fontSize: 13, color: "#84908A", fontWeight: 500 }}>
          {now.getMonth() + 1}월 {now.getDate()}일 {WEEK[now.getDay()]}요일
        </div>
        <div style={{ marginTop: 3, fontSize: 22, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.3 }}>
          {hello}, {meName}님
        </div>
      </div>

      {/* 오늘 요약 */}
      <div
        onClick={() => go("tasks")}
        style={{ borderRadius: 22, padding: "20px 18px 16px", color: "#fff", background: "linear-gradient(150deg,#0B0E0C 0%,#0A2217 70%,#0E5A3A 130%)", cursor: "pointer" }}
      >
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 12.5, color: "rgba(255,255,255,0.6)", fontWeight: 500 }}>진행 중인 과제</div>
            <div style={{ marginTop: 4, display: "flex", alignItems: "baseline", gap: 6 }}>
              <span className="mono" style={{ fontSize: 40, fontWeight: 700, lineHeight: 1 }}>{loading ? "–" : active.length}</span>
              <span style={{ fontSize: 14, color: "rgba(255,255,255,0.6)" }}>건</span>
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: "#46D08A" }}>{pct}%</div>
            <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.55)", marginTop: 2 }}>완료 {doneCount} / {tasks.length}</div>
          </div>
        </div>
        <div style={{ marginTop: 14, height: 6, borderRadius: 6, background: "rgba(255,255,255,0.14)", overflow: "hidden" }}>
          <div style={{ height: "100%", width: pct + "%", borderRadius: 6, background: "linear-gradient(90deg,#46D08A,#9AF0C4)" }} />
        </div>
        <div style={{ marginTop: 14, display: "grid", gridTemplateColumns: "repeat(3,1fr)", gap: 8 }}>
          {[
            { label: "지연", v: late.length, hot: late.length > 0, k: "tasks" as SectionKey },
            { label: "이번 주 마감", v: dueWeek.length, hot: false, k: "tasks" as SectionKey },
            { label: "결재 대기", v: approvalsPending, hot: false, k: "approvals" as SectionKey },
          ].map((s) => (
            <button
              key={s.label}
              onClick={(e) => { e.stopPropagation(); go(s.k); }}
              style={{ border: "none", borderRadius: 14, padding: "11px 6px", background: s.hot ? "rgba(229,72,77,0.22)" : "rgba(255,255,255,0.08)", color: "#fff", cursor: "pointer" }}
            >
              <div className="mono" style={{ fontSize: 20, fontWeight: 700, color: s.hot ? "#FF9A9E" : "#fff" }}>{s.v}</div>
              <div style={{ fontSize: 11.5, color: "rgba(255,255,255,0.62)", marginTop: 2 }}>{s.label}</div>
            </button>
          ))}
        </div>
      </div>

      {/* 바로가기 */}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 8 }}>
        {quick.map((q) => (
          <button key={q.k} onClick={() => go(q.k)} style={{ border: "1px solid rgba(12,15,13,0.06)", borderRadius: 18, background: "#fff", padding: "13px 4px 11px", cursor: "pointer", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
            <span style={{ fontSize: 22, lineHeight: 1 }}>{q.icon}</span>
            <span style={{ fontSize: 12, fontWeight: 600, color: "#2A2D33", letterSpacing: "-0.02em" }}>{q.label}</span>
          </button>
        ))}
      </div>

      {/* 내 할 일 */}
      <div style={card}>
        <div style={secHead}>
          <h3 style={{ fontSize: 16.5, fontWeight: 700 }}>
            {mine.length ? "내 할 일" : "진행 중인 과제"}
            <span className="mono" style={{ marginLeft: 6, fontSize: 13, color: "#84908A", fontWeight: 600 }}>{pool.length}</span>
          </h3>
          <button style={more} onClick={() => go("tasks")}>전체 ›</button>
        </div>
        {loading && <div style={{ padding: "10px 2px", fontSize: 13.5, color: "#84908A" }}>불러오는 중…</div>}
        {!loading && todo.length === 0 && (
          <div style={{ padding: "14px 2px", fontSize: 13.5, color: "#84908A" }}>남은 할 일이 없습니다 🎉</div>
        )}
        {todo.map((t, i) => {
          const d = dueLabel(t.due, today);
          const st = ST[taskStatus(t)];
          return (
            <div
              key={t.id}
              onClick={() => go("tasks")}
              style={{ display: "flex", alignItems: "center", gap: 12, padding: "13px 2px", borderTop: i ? "1px solid rgba(12,15,13,0.06)" : "none", cursor: "pointer" }}
            >
              <span style={{ width: 9, height: 9, borderRadius: "50%", background: st.color, flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600, letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.title}</div>
                <div style={{ marginTop: 3, fontSize: 12, color: "#84908A", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {t.field} · {st.label}{mine.length ? "" : ` · ${t.assignee}`}
                </div>
              </div>
              {d && (
                <span style={{ flexShrink: 0, fontSize: 11.5, fontWeight: 700, padding: "4px 9px", borderRadius: 8, background: TONE[d.tone].bg, color: TONE[d.tone].color }}>
                  {d.text}
                </span>
              )}
            </div>
          );
        })}
      </div>

      {/* 일정 */}
      <div style={card}>
        <div style={secHead}>
          <h3 style={{ fontSize: 16.5, fontWeight: 700 }}>다가오는 일정</h3>
          <button style={more} onClick={() => go("schedule")}>캘린더 ›</button>
        </div>
        {!loading && upcoming.length === 0 && (
          <div style={{ padding: "14px 2px", fontSize: 13.5, color: "#84908A" }}>예정된 일정이 없습니다.</div>
        )}
        {upcoming.map((e, i) => {
          const d = evDate(e);
          return (
            <div key={e.id} onClick={() => go("schedule")} style={{ display: "flex", alignItems: "center", gap: 13, padding: "11px 2px", borderTop: i ? "1px solid rgba(12,15,13,0.06)" : "none", cursor: "pointer" }}>
              <div style={{ width: 44, height: 46, borderRadius: 13, flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: d.today ? "#0E7B4E" : "#F1F5F2", color: d.today ? "#fff" : "#1A1C1F" }}>
                <span className="mono" style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.1 }}>{d.day}</span>
                <span style={{ fontSize: 10.5, opacity: 0.7 }}>{d.today ? "오늘" : d.wk}</span>
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{e.title}</div>
                <div style={{ marginTop: 3, fontSize: 12, color: "#84908A", display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 7, height: 7, borderRadius: 2, background: EVENT_COLOR[e.type] || "#84908A" }} />
                  {e.type} · {e.time}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* 공지 */}
      <div style={card}>
        <div style={secHead}>
          <h3 style={{ fontSize: 16.5, fontWeight: 700 }}>공지사항</h3>
          <button style={more} onClick={() => go("notices")}>전체 ›</button>
        </div>
        {!loading && notices.length === 0 && (
          <div style={{ padding: "14px 2px", fontSize: 13.5, color: "#84908A" }}>등록된 공지가 없습니다.</div>
        )}
        {notices.slice(0, 3).map((n, i) => {
          const c = noticeTagStyle(n.tag);
          return (
            <div key={n.id} onClick={() => go("notices")} style={{ padding: "12px 2px", borderTop: i ? "1px solid rgba(12,15,13,0.06)" : "none", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 6, background: c.bg, color: c.color, whiteSpace: "nowrap" }}>{n.tag}</span>
                <span style={{ fontSize: 12, color: "#9AA29C" }}>{fmtDT((n as { date?: string }).date || n.created_at)}</span>
              </div>
              <div style={{ marginTop: 6, fontSize: 14.5, fontWeight: 600, lineHeight: 1.4 }}>{n.title}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
