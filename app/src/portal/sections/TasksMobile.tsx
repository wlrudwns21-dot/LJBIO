import { useRef, useState } from "react";
import { priorityStyle } from "@/lib/theme";
import { taskStatus } from "../data/taskUtils";
import type { TaskFull, TaskStatus } from "@/types/database";

/* 모바일(앱) 업무 과제 — 칸반 대신 한 줄 리스트.
 * · 상단: 분야 칩(가로 스크롤) + 상태 탭(건수)
 * · 행을 왼쪽으로 밀면 다음 상태, 오른쪽으로 밀면 이전 상태
 * · 상태 배지를 누르면 상태를 직접 선택 · 행을 누르면 상세 */

const ORDER: TaskStatus[] = ["todo", "doing", "review", "done"];
const ST: Record<TaskStatus, { label: string; color: string; bg: string }> = {
  todo: { label: "대기", color: "#6B7280", bg: "#EEF1EE" },
  doing: { label: "진행", color: "#2A6FDB", bg: "#E0EDFB" },
  review: { label: "검토", color: "#B5700F", bg: "#FFF2DE" },
  done: { label: "완료", color: "#0E7B4E", bg: "#E3F3EA" },
};
const DAY = 86400000;
const SWIPE = 72; // 이 거리 이상 밀면 상태 변경

function dueInfo(due: string | null, today: string, done: boolean) {
  if (!due) return null;
  const diff = Math.round((new Date(due).getTime() - new Date(today).getTime()) / DAY);
  if (isNaN(diff)) return null;
  const md = `${Number(due.slice(5, 7))}/${Number(due.slice(8, 10))}`;
  if (done) return { text: md, color: "#9AA29C" };
  if (diff < 0) return { text: `지연 ${-diff}일`, color: "#D14343" };
  if (diff === 0) return { text: "오늘 마감", color: "#B5700F" };
  if (diff <= 3) return { text: `D-${diff}`, color: "#B5700F" };
  return { text: md, color: "#84908A" };
}

type Props = {
  tasks: TaskFull[]; // 현재 범위(프로젝트)의 전체 과제
  fields: string[]; // ["전체", ...분야]
  field: string;
  onField: (f: string) => void;
  fieldChip: (f: string) => { bg: string; color: string };
  onOpen: (id: string) => void;
  onStatus: (id: string, st: TaskStatus) => void;
  onNew: () => void;
  onReport: () => void;
};

export default function TasksMobile({ tasks, fields, field, onField, fieldChip, onOpen, onStatus, onNew, onReport }: Props) {
  const [tab, setTab] = useState<"open" | TaskStatus | "all">("open");
  const [picker, setPicker] = useState<TaskFull | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const inField = tasks.filter((t) => field === "전체" || t.field === field);
  const count = (s: TaskStatus) => inField.filter((t) => taskStatus(t) === s).length;
  const tabs: { k: typeof tab; label: string; n: number }[] = [
    { k: "open", label: "할 일", n: inField.length - count("done") },
    { k: "todo", label: "대기", n: count("todo") },
    { k: "doing", label: "진행", n: count("doing") },
    { k: "review", label: "검토", n: count("review") },
    { k: "done", label: "완료", n: count("done") },
  ];
  const list = inField
    .filter((t) => {
      const s = taskStatus(t);
      return tab === "all" ? true : tab === "open" ? s !== "done" : s === tab;
    })
    .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999"));

  return (
    <div>
      {/* 분야 칩 — 가로 스크롤 */}
      <div className="m-hscroll" style={{ display: "flex", gap: 8, overflowX: "auto", margin: "0 -14px", padding: "0 14px 4px" }}>
        {fields.map((f) => {
          const on = field === f;
          return (
            <button
              key={f}
              onClick={() => onField(f)}
              style={{ flexShrink: 0, padding: "9px 15px", borderRadius: 20, fontSize: 13.5, fontWeight: 600, whiteSpace: "nowrap", cursor: "pointer", border: `1px solid ${on ? "#0C0F0D" : "rgba(12,15,13,0.12)"}`, background: on ? "#0C0F0D" : "#fff", color: on ? "#fff" : "#4A4C55" }}
            >
              {f}
            </button>
          );
        })}
      </div>

      {/* 상태 탭 */}
      <div style={{ marginTop: 12, display: "grid", gridTemplateColumns: "repeat(5,1fr)", background: "rgba(12,15,13,0.06)", borderRadius: 14, padding: 3 }}>
        {tabs.map((t) => {
          const on = tab === t.k;
          return (
            <button
              key={t.k}
              onClick={() => setTab(t.k)}
              style={{ border: "none", borderRadius: 11, padding: "8px 0 7px", cursor: "pointer", background: on ? "#fff" : "transparent", boxShadow: on ? "0 1px 4px rgba(0,0,0,0.1)" : "none", color: on ? "#0C0F0D" : "#84908A" }}
            >
              <div className="mono" style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.1 }}>{t.n}</div>
              <div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 2 }}>{t.label}</div>
            </button>
          );
        })}
      </div>

      <div style={{ marginTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 12, color: "#9AA29C" }}>좌우로 밀어 상태 변경 (← 다음 · 이전 →)</span>
        <button onClick={onReport} style={{ border: "1px solid rgba(12,15,13,0.14)", background: "#fff", borderRadius: 10, padding: "8px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
          📄 주간보고
        </button>
      </div>

      {/* 리스트 */}
      <div style={{ marginTop: 10, borderRadius: 20, overflow: "hidden", background: "#fff", border: "1px solid rgba(12,15,13,0.06)" }}>
        {list.length === 0 && (
          <div style={{ padding: "34px 16px", textAlign: "center", fontSize: 14, color: "#84908A" }}>
            {tab === "open" ? "남은 할 일이 없습니다 🎉" : "해당하는 과제가 없습니다."}
          </div>
        )}
        {list.map((t, i) => (
          <Row
            key={t.id}
            t={t}
            first={i === 0}
            today={today}
            chip={fieldChip(t.field)}
            onOpen={() => onOpen(t.id)}
            onPick={() => setPicker(t)}
            onMove={(dir) => {
              const idx = ORDER.indexOf(taskStatus(t)) + dir;
              if (idx >= 0 && idx < ORDER.length) onStatus(t.id, ORDER[idx]);
            }}
          />
        ))}
      </div>

      {/* 새 과제 (떠 있는 버튼) */}
      <button className="m-fab" onClick={onNew} aria-label="새 과제">
        +
      </button>

      {/* 상태 선택 시트 */}
      {picker && (
        <div className="m-sheet-wrap" onClick={() => setPicker(null)}>
          <div className="m-sheet" onClick={(e) => e.stopPropagation()}>
            <div className="m-sheet-grip" />
            <div style={{ fontSize: 12.5, color: "#84908A", fontWeight: 600 }}>상태 변경</div>
            <div style={{ marginTop: 4, fontSize: 16, fontWeight: 700, lineHeight: 1.35 }}>{picker.title}</div>
            <div style={{ marginTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
              {ORDER.map((s) => {
                const on = taskStatus(picker) === s;
                return (
                  <button
                    key={s}
                    onClick={() => { onStatus(picker.id, s); setPicker(null); }}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "15px 16px", borderRadius: 14, cursor: "pointer", fontSize: 15.5, fontWeight: 600, textAlign: "left", border: `1.5px solid ${on ? ST[s].color : "rgba(12,15,13,0.1)"}`, background: on ? ST[s].bg : "#fff", color: "#1A1C1F" }}
                  >
                    <span style={{ width: 11, height: 11, borderRadius: "50%", background: ST[s].color }} />
                    <span style={{ flex: 1 }}>{ST[s].label}</span>
                    {on && <span style={{ color: ST[s].color, fontWeight: 800 }}>✓</span>}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({
  t, first, today, chip, onOpen, onPick, onMove,
}: {
  t: TaskFull;
  first: boolean;
  today: string;
  chip: { bg: string; color: string };
  onOpen: () => void;
  onPick: () => void;
  onMove: (dir: 1 | -1) => void;
}) {
  const [dx, setDx] = useState(0);
  const start = useRef<{ x: number; y: number; lock: "h" | "v" | null } | null>(null);
  const moved = useRef(false);
  const s = taskStatus(t);
  const idx = ORDER.indexOf(s);
  const next = ORDER[idx + 1];
  const prev = ORDER[idx - 1];
  const d = dueInfo(t.due, today, s === "done");
  const p = priorityStyle(t.priority);

  // 밀 수 없는 방향(첫/마지막 상태)은 저항감만 줌
  const clamp = (v: number) => (v < 0 ? (next ? Math.max(v, -120) : v / 5) : prev ? Math.min(v, 120) : v / 5);
  const hint = dx < 0 ? next : dx > 0 ? prev : undefined;
  const armed = Math.abs(dx) >= SWIPE && !!hint;

  return (
    <div style={{ position: "relative", borderTop: first ? "none" : "1px solid rgba(12,15,13,0.06)", overflow: "hidden" }}>
      {/* 밀 때 뒤에 보이는 안내 */}
      {hint && (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: dx < 0 ? "flex-end" : "flex-start", padding: "0 20px", background: armed ? ST[hint].color : ST[hint].bg, color: armed ? "#fff" : ST[hint].color, fontSize: 13.5, fontWeight: 700, transition: "background 0.15s" }}>
          {dx < 0 ? `${ST[hint].label}(으)로 →` : `← ${ST[hint].label}(으)로`}
        </div>
      )}
      <div
        onTouchStart={(e) => {
          const c = e.touches[0];
          start.current = { x: c.clientX, y: c.clientY, lock: null };
          moved.current = false;
        }}
        onTouchMove={(e) => {
          const st = start.current;
          if (!st) return;
          const c = e.touches[0];
          const mx = c.clientX - st.x;
          const my = c.clientY - st.y;
          if (!st.lock && (Math.abs(mx) > 8 || Math.abs(my) > 8)) st.lock = Math.abs(mx) > Math.abs(my) ? "h" : "v";
          if (st.lock === "h") {
            moved.current = true;
            setDx(clamp(mx));
          }
        }}
        onTouchEnd={() => {
          if (armed) onMove(dx < 0 ? 1 : -1);
          start.current = null;
          setDx(0);
        }}
        onClick={() => { if (!moved.current) onOpen(); }}
        style={{ position: "relative", display: "flex", alignItems: "center", gap: 12, padding: "14px 14px 14px 16px", background: "#fff", cursor: "pointer", transform: `translateX(${dx}px)`, transition: dx === 0 ? "transform 0.22s cubic-bezier(0.2,0.7,0.2,1)" : "none", touchAction: "pan-y" }}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 5 }}>
            <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: chip.bg, color: chip.color, whiteSpace: "nowrap", maxWidth: "60%", overflow: "hidden", textOverflow: "ellipsis" }}>{t.field}</span>
            {t.priority !== "보통" && (
              <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: p.bg, color: p.color }}>{t.priority}</span>
            )}
          </div>
          <div style={{ fontSize: 15, fontWeight: 600, lineHeight: 1.35, letterSpacing: "-0.01em", color: s === "done" ? "#9AA29C" : "#1A1C1F", textDecoration: s === "done" ? "line-through" : "none" }}>
            {t.title}
          </div>
          <div style={{ marginTop: 5, fontSize: 12.5, color: "#84908A", display: "flex", gap: 8, alignItems: "center" }}>
            <span>{t.assignee}</span>
            {d && <span style={{ color: d.color, fontWeight: 700 }}>{d.text}</span>}
          </div>
        </div>
        <button
          onClick={(e) => { e.stopPropagation(); onPick(); }}
          style={{ flexShrink: 0, border: "none", borderRadius: 10, padding: "9px 11px", minWidth: 52, fontSize: 12.5, fontWeight: 700, cursor: "pointer", background: ST[s].bg, color: ST[s].color }}
        >
          {ST[s].label}
        </button>
      </div>
    </div>
  );
}
