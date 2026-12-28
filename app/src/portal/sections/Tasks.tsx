import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
} from "react";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import { fmtDT } from "@/lib/dates";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { priorityStyle, fieldStyle } from "@/lib/theme";
import { Modal, useToast } from "../ui";
import { taskPct, taskStatus, nextStageStatus } from "../data/taskUtils";
import { demoTasks, demoMembers } from "../data/demo";
import { useIsMobile } from "../useIsMobile";
import TasksMobile from "./TasksMobile";
import type {
  TaskFull,
  TaskStage,
  TaskComment,
  StageStatus,
  TaskStatus,
} from "@/types/database";

type Member = { name: string; dept: string; init: string | null; avatar_bg: string };

// 업무 분야(안건) — 기본 목록. 과제에 쓰인 분야가 있으면 자동으로 추가됩니다.
const FIELD_BASE = [
  "탐대표 관련", "CG-BIO 관련", "현대차 밧데리", "GC 녹십자", "KT",
  "올리브오픈", "필러 정산", "신규사업", "IT", "계약", "영업", "인허가", "물류", "마케팅",
];
// 분야 색상 — theme.fieldStyle에 없는 사용자 분야는 팔레트에서 안정적으로 배정
const FIELD_PALETTE: { bg: string; color: string }[] = [
  { bg: "#E0EDFB", color: "#2A6FDB" }, { bg: "#E9F2EC", color: "#3E8E68" },
  { bg: "#EDE7FB", color: "#6B45C9" }, { bg: "#FFF1E0", color: "#C6803A" },
  { bg: "#FCE7F1", color: "#C43D7A" }, { bg: "#E6F6F4", color: "#0C9488" },
  { bg: "#FDE8E8", color: "#D14343" }, { bg: "#EAF0E6", color: "#5B8C2A" },
];
function fieldChip(f: string): { bg: string; color: string } {
  const known = fieldStyle(f);
  if (known.color !== "#6B7280") return known; // theme에 정의된 분야
  let h = 0;
  for (let i = 0; i < f.length; i++) h = (h * 31 + f.charCodeAt(i)) >>> 0;
  return FIELD_PALETTE[h % FIELD_PALETTE.length];
}

const COLUMNS: { st: "todo" | "doing" | "review" | "done"; label: string; color: string }[] = [
  { st: "todo", label: "대기", color: "#84908A" },
  { st: "doing", label: "진행 중", color: "#2A6FDB" },
  { st: "review", label: "검토", color: "#C6803A" },
  { st: "done", label: "완료", color: "#0E7B4E" },
];

const ST_LABEL: Record<StageStatus, string> = { done: "완료", doing: "진행 중", todo: "대기" };
const ST_COL: Record<StageStatus, { bg: string; color: string }> = {
  done: { bg: "#E9F2EC", color: "#3E8E68" },
  doing: { bg: "#E0EDFB", color: "#2A6FDB" },
  todo: { bg: "#EEF1EE", color: "#6B7280" },
};

type Editor = {
  id: string | null;
  title: string;
  field: string;
  priority: string;
  due: string;
  assignee: string;
  country: string;
  note: string;
};

const genId = () =>
  typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : String(Math.random());

const inputStyle: CSSProperties = {
  marginTop: 6,
  width: "100%",
  padding: "11px 13px",
  border: "1.5px solid rgba(12,15,13,0.12)",
  borderRadius: 9,
  fontSize: 14,
};
const selectStyle: CSSProperties = {
  marginTop: 6,
  width: "100%",
  padding: "11px 10px",
  border: "1.5px solid rgba(12,15,13,0.12)",
  borderRadius: 9,
  fontSize: 14,
  background: "#fff",
};
const labelStyle: CSSProperties = { fontSize: 12.5, color: "#4A4C55", fontWeight: 600 };

export default function Tasks({ projectId }: { projectId?: string | "none" | null } = {}) {
  const toast = useToast();
  const isMobile = useIsMobile();
  const { profile } = useAuth();
  // 이 프로젝트에 저장할 project_id ("none"/미지정 → null)
  const pid = projectId && projectId !== "none" ? projectId : null;
  // 댓글 작성자 = 로그인한 사용자 (데모 모드에서만 지경준)
  const meName = profile?.name ?? "지경준";
  const meInit = profile?.init ?? meName.charAt(0);
  const meBg = profile?.avatar_bg ?? "#0E7B4E";
  const [tasks, setTasks] = useState<TaskFull[]>(isSupabaseConfigured ? [] : demoTasks);
  const [taskFilter, setTaskFilter] = useState("전체");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [reportOpen, setReportOpen] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const reportRef = useRef<HTMLDivElement>(null);
  // 담당자 후보: 실제 가입·승인된 직원만 (미설정 시 데모 명단)
  const [members, setMembers] = useState<Member[]>(isSupabaseConfigured ? [] : (demoMembers as Member[]));

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase
      .from("tasks")
      .select("*, stages:task_stages(*, comments:task_comments(*))")
      .order("created_at", { ascending: false })
      .then(({ data }) => {
        if (data) setTasks(data as unknown as TaskFull[]);
      });
    supabase
      .from("profiles")
      .select("name,dept,init,avatar_bg")
      .eq("status", "approved")
      .then(({ data }) => data && setMembers(data as Member[]));
  }, []);

  async function persist(fn: () => PromiseLike<unknown>) {
    if (isSupabaseConfigured) {
      try {
        await fn();
      } catch {
        /* ignore */
      }
    }
  }

  const sel = tasks.find((t) => t.id === selectedTaskId) || null;
  // 프로젝트 범위: projectId 미지정=전체 · "none"=미분류 · 그 외=해당 프로젝트
  const matchProject = (t: TaskFull) =>
    projectId === undefined
      ? true
      : projectId === "none"
        ? !t.project_id
        : t.project_id === projectId;

  // 이 화면 범위(프로젝트)의 과제들에 실제로 쓰인 분야 + 기본 분야
  const allScopeTasks = useMemo(() => tasks.filter(matchProject), [tasks, projectId]);
  // 완료한 지 2주 지난 과제는 자동으로 숨김 (필요하면 '보기'로 펼침)
  const [showOld, setShowOld] = useState(false);
  const isOldDone = (t: TaskFull) =>
    taskStatus(t) === "done" &&
    !!t.done_at &&
    Date.now() - new Date(t.done_at).getTime() > 14 * 86400000;
  const oldDoneCount = useMemo(() => allScopeTasks.filter(isOldDone).length, [allScopeTasks]);
  const scopeTasks = useMemo(
    () => (showOld ? allScopeTasks : allScopeTasks.filter((t) => !isOldDone(t))),
    [allScopeTasks, showOld],
  );
  const filtered = scopeTasks.filter((t) => taskFilter === "전체" || t.field === taskFilter);
  const allFields = useMemo(() => {
    const used = scopeTasks.map((t) => t.field).filter(Boolean);
    return Array.from(new Set([...used, ...FIELD_BASE]));
  }, [scopeTasks]);
  // 필터 바: 전체 + (쓰인 분야 먼저) — 과제가 하나도 없는 기본 분야는 숨겨 깔끔하게
  const usedFields = useMemo(
    () => Array.from(new Set(scopeTasks.map((t) => t.field).filter(Boolean))),
    [scopeTasks],
  );
  const taskFilters = ["전체", ...usedFields];

  /* ---------------------------------------------------------- mutations */
  function cycleStage(taskId: string, idx: number) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const stage = task.stages[idx];
    const next = nextStageStatus(stage.status);
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== taskId
          ? t
          : { ...t, stages: t.stages.map((s, i) => (i === idx ? { ...s, status: next } : s)) },
      ),
    );
    persist(() => supabase.from("task_stages").update({ status: next }).eq("id", stage.id));
  }

  // 칸반 상태(대기/진행중/검토/완료)를 담당자가 직접 지정
  function setTaskStatus(taskId: string, status: TaskStatus) {
    setTasks((prev) =>
      prev.map((t) =>
        t.id === taskId
          ? { ...t, status, done_at: status === "done" ? (taskStatus(t) === "done" ? t.done_at : new Date().toISOString()) : null }
          : t,
      ),
    );
    persist(() => supabase.from("tasks").update({ status }).eq("id", taskId));
  }

  /* ------------------------------------------------------- 단계(스텝) 편집 */
  async function addStage(taskId: string) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const sort = task.stages.length;
    const name = "새 단계 " + (sort + 1);
    let stage: TaskStage & { comments: TaskComment[] } = {
      id: genId(),
      task_id: taskId,
      name,
      status: "todo" as StageStatus,
      sort,
      comments: [],
    };
    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from("task_stages")
          .insert({ task_id: taskId, name, status: "todo", sort })
          .select()
          .single();
        if (data) stage = { ...(data as TaskStage), comments: [] };
      } catch {
        /* ignore */
      }
    }
    setTasks((prev) =>
      prev.map((t) => (t.id !== taskId ? t : { ...t, stages: [...t.stages, stage] })),
    );
  }

  function removeStage(taskId: string, idx: number) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.stages.length <= 1) {
      toast("단계는 최소 1개가 필요합니다");
      return;
    }
    const stage = task.stages[idx];
    if (!window.confirm(`'${stage.name}' 단계를 삭제할까요? 이 단계의 코멘트도 함께 삭제됩니다.`))
      return;
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== taskId ? t : { ...t, stages: t.stages.filter((_, i) => i !== idx) },
      ),
    );
    persist(() => supabase.from("task_stages").delete().eq("id", stage.id));
  }

  // 이름 편집: 입력 중에는 로컬만, 포커스 아웃 시 저장
  function renameStage(taskId: string, idx: number, name: string) {
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== taskId
          ? t
          : { ...t, stages: t.stages.map((s, i) => (i === idx ? { ...s, name } : s)) },
      ),
    );
  }
  function commitStage(taskId: string, idx: number) {
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const stage = task.stages[idx];
    persist(() =>
      supabase.from("task_stages").update({ name: stage.name }).eq("id", stage.id),
    );
  }

  async function addComment(taskId: string, idx: number) {
    const key = taskId + ":" + idx;
    const text = (drafts[key] || "").trim();
    if (!text) return;
    const task = tasks.find((t) => t.id === taskId);
    if (!task) return;
    const stage = task.stages[idx];
    let comment: TaskComment = {
      id: genId(),
      stage_id: stage.id,
      author: meName,
      init: meInit,
      avatar_bg: meBg,
      body: text,
      created_at: "방금",
    };
    if (isSupabaseConfigured) {
      try {
        const { data } = await supabase
          .from("task_comments")
          .insert({ stage_id: stage.id, author: meName, init: meInit, avatar_bg: meBg, body: text })
          .select()
          .single();
        if (data) comment = data as TaskComment;
      } catch {
        /* ignore */
      }
    }
    setTasks((prev) =>
      prev.map((t) =>
        t.id !== taskId
          ? t
          : {
              ...t,
              stages: t.stages.map((s, i) =>
                i === idx ? { ...s, comments: [...s.comments, comment] } : s,
              ),
            },
      ),
    );
    setDrafts((d) => ({ ...d, [key]: "" }));
  }

  function newTask() {
    const today = new Date().toISOString().slice(0, 10);
    setEditor({
      id: null,
      title: "",
      field: taskFilter !== "전체" ? taskFilter : allFields[0] || "신규사업",
      priority: "보통",
      due: today,
      assignee: members[0]?.name || "",
      country: "",
      note: "",
    });
  }

  function editTask() {
    if (!sel) return;
    setEditor({
      id: sel.id,
      title: sel.title,
      field: sel.field,
      priority: sel.priority,
      due: sel.due || "",
      assignee: sel.assignee,
      country: sel.country,
      note: sel.note || "",
    });
    setSelectedTaskId(null);
  }

  function deleteTask() {
    if (!sel) return;
    const id = sel.id;
    setTasks((prev) => prev.filter((t) => t.id !== id));
    setSelectedTaskId(null);
    toast("과제를 삭제했습니다");
    persist(() => supabase.from("tasks").delete().eq("id", id));
  }

  async function saveTask() {
    const te = editor;
    if (!te) return;
    if (!te.title.trim()) {
      toast("과제명을 입력하세요");
      return;
    }
    if (te.id != null) {
      const patch = {
        title: te.title,
        field: te.field,
        priority: te.priority as TaskFull["priority"],
        due: te.due,
        assignee: te.assignee,
        country: te.country,
        note: te.note,
      };
      setTasks((prev) => prev.map((t) => (t.id === te.id ? { ...t, ...patch } : t)));
      setEditor(null);
      toast("과제를 수정했습니다");
      persist(() => supabase.from("tasks").update(patch).eq("id", te.id as string));
      return;
    }
    const country = te.country || te.field;
    const stageNames = ["준비", "진행", "완료"];
    if (isSupabaseConfigured) {
      try {
        const { data: t } = await supabase
          .from("tasks")
          .insert({
            title: te.title,
            country,
            field: te.field,
            assignee: te.assignee,
            priority: te.priority,
            due: te.due,
            note: te.note,
            project_id: pid,
          })
          .select()
          .single();
        if (t) {
          const { data: st } = await supabase
            .from("task_stages")
            .insert(stageNames.map((name, i) => ({ task_id: t.id, name, status: "todo", sort: i })))
            .select();
          const stages = ((st as TaskStage[]) || []).map((s) => ({ ...s, comments: [] }));
          setTasks((prev) => [{ ...(t as TaskFull), stages }, ...prev]);
        }
        setEditor(null);
        toast("새 과제를 등록했습니다");
        return;
      } catch {
        /* fall through to local */
      }
    }
    const tid = genId();
    const nt: TaskFull = {
      id: tid,
      title: te.title,
      country,
      field: te.field,
      assignee: te.assignee,
      priority: te.priority as TaskFull["priority"],
      due: te.due,
      status: "todo",
      note: te.note,
      project_id: pid,
      created_at: "",
      stages: stageNames.map((name, i) => ({
        id: genId(),
        task_id: tid,
        name,
        status: "todo" as StageStatus,
        sort: i,
        comments: [],
      })),
    };
    setTasks((prev) => [nt, ...prev]);
    setEditor(null);
    toast("새 과제를 등록했습니다");
  }

  /* ---------------------------------------------------- 주간보고 (PDF) */
  const todayStr = new Date().toISOString().slice(0, 10);
  const isOverdue = (t: TaskFull) => taskStatus(t) !== "done" && !!t.due && t.due < todayStr;
  const reportTasks = scopeTasks;
  const todoTasks = reportTasks.filter((t) => taskStatus(t) !== "done");
  const doneTasks = reportTasks.filter((t) => taskStatus(t) === "done");
  const counts = {
    all: reportTasks.length,
    done: doneTasks.length,
    doing: reportTasks.filter((t) => taskStatus(t) === "doing").length,
    todo: reportTasks.filter((t) => ["todo", "review"].includes(taskStatus(t))).length,
    overdue: reportTasks.filter(isOverdue).length,
  };
  const groupByField = (list: TaskFull[]): [string, TaskFull[]][] => {
    const m = new Map<string, TaskFull[]>();
    list.forEach((t) => {
      const k = t.field || "미분류";
      (m.get(k) ?? m.set(k, []).get(k)!).push(t);
    });
    return Array.from(m.entries());
  };
  const stLabel: Record<string, string> = { todo: "대기", doing: "진행중", review: "검토", done: "완료" };

  async function exportReportPDF() {
    const el = reportRef.current;
    if (!el) return;
    setPdfBusy(true);
    try {
      const canvas = await html2canvas(el, { scale: 2, backgroundColor: "#ffffff" });
      const img = canvas.toDataURL("image/png");
      const pdf = new jsPDF("p", "mm", "a4");
      const pw = 210, ph = 297;
      const imgH = (canvas.height * pw) / canvas.width;
      let heightLeft = imgH;
      let pos = 0;
      pdf.addImage(img, "PNG", 0, pos, pw, imgH);
      heightLeft -= ph;
      while (heightLeft > 0) {
        pos = heightLeft - imgH;
        pdf.addPage();
        pdf.addImage(img, "PNG", 0, pos, pw, imgH);
        heightLeft -= ph;
      }
      pdf.save(`LJ-BIO_주간업무보고_${todayStr}.pdf`);
      toast("주간보고 PDF를 저장했습니다");
    } catch {
      toast("PDF 생성에 실패했습니다. 다시 시도해 주세요.");
    } finally {
      setPdfBusy(false);
    }
  }

  /* ---------------------------------------------------------- render */
  return (
    <div className="fade" style={{ maxWidth: 1240, margin: "0 auto" }}>
      {oldDoneCount > 0 && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 14,
            padding: "10px 14px",
            borderRadius: 12,
            background: "rgba(12,15,13,0.04)",
            fontSize: 13,
            color: "#5A5C65",
          }}
        >
          <span>
            {showOld ? "완료 후 2주 지난 과제를 함께 보는 중" : "완료 후 2주 지난 과제"}{" "}
            <b style={{ color: "#0C0F0D" }}>{oldDoneCount}건</b>
            {showOld ? "" : " 숨김"}
          </span>
          <button
            onClick={() => setShowOld((v) => !v)}
            style={{ border: "1px solid rgba(12,15,13,0.14)", background: "#fff", borderRadius: 8, padding: "6px 12px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
          >
            {showOld ? "다시 숨기기" : "보기"}
          </button>
        </div>
      )}
      {isMobile ? (
        <TasksMobile
          tasks={scopeTasks}
          fields={taskFilters}
          field={taskFilter}
          onField={setTaskFilter}
          fieldChip={fieldChip}
          onOpen={setSelectedTaskId}
          onStatus={setTaskStatus}
          onNew={newTask}
          onReport={() => setReportOpen(true)}
        />
      ) : (
      <>
      <div
        className="g-toolbar"
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 10,
          marginBottom: 18,
        }}
      >
        <div style={{ display: "flex", gap: 9, flexWrap: "wrap" }}>
          {taskFilters.map((f) => {
            const on = taskFilter === f;
            return (
              <button
                key={f}
                onClick={() => setTaskFilter(f)}
                style={{
                  padding: "8px 15px",
                  borderRadius: 20,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  border: `1px solid ${on ? "#0C0F0D" : "rgba(12,15,13,0.14)"}`,
                  background: on ? "#0C0F0D" : "#fff",
                  color: on ? "#fff" : "#4A4C55",
                }}
              >
                {f}
              </button>
            );
          })}
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <button
            className="gbtn"
            onClick={() => setReportOpen(true)}
            style={{
              padding: "10px 16px",
              border: "1px solid rgba(12,15,13,0.16)",
              borderRadius: 10,
              background: "#fff",
              color: "#0C0F0D",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            📄 주간보고
          </button>
          <button
            className="pbtn"
            onClick={newTask}
            style={{
              padding: "10px 18px",
              border: "none",
              borderRadius: 10,
              background: "#0C0F0D",
              color: "#fff",
              fontSize: 13.5,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            + 새 과제
          </button>
        </div>
      </div>

      <div
        className="g-kanban"
        style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, alignItems: "start" }}
      >
        {COLUMNS.map((col) => {
          const items = filtered.filter((t) => taskStatus(t) === col.st);
          return (
            <div
              key={col.st}
              style={{
                background: "rgba(12,15,13,0.03)",
                border: "1px solid rgba(12,15,13,0.06)",
                borderRadius: 16,
                padding: 14,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12, padding: "0 4px" }}>
                <span style={{ width: 9, height: 9, borderRadius: "50%", background: col.color }} />
                <span style={{ fontSize: 13.5, fontWeight: 700 }}>{col.label}</span>
                <span className="mono" style={{ fontSize: 12, color: "#84908A" }}>
                  {items.length}
                </span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {items.map((t) => {
                  const p = priorityStyle(t.priority);
                  const fs = fieldChip(t.field);
                  const commentCount = t.stages.reduce((a, s) => a + s.comments.length, 0);
                  return (
                    <div
                      key={t.id}
                      onClick={() => setSelectedTaskId(t.id)}
                      className="lift"
                      style={{
                        background: "#fff",
                        border: "1px solid rgba(12,15,13,0.08)",
                        borderRadius: 12,
                        padding: 14,
                        cursor: "pointer",
                      }}
                    >
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                        <span style={{ display: "flex", gap: 5, alignItems: "center" }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: fs.bg, color: fs.color }}>
                            {t.field}
                          </span>
                          <span style={{ fontSize: 10.5, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: p.bg, color: p.color }}>
                            {t.priority}
                          </span>
                        </span>
                        <span className="mono" style={{ fontSize: 11, color: "#84908A" }}>
                          {t.country}
                        </span>
                      </div>
                      <div style={{ marginTop: 10, fontSize: 13.5, fontWeight: 600, lineHeight: 1.4 }}>{t.title}</div>
                      <div style={{ marginTop: 12, height: 6, borderRadius: 20, background: "rgba(12,15,13,0.08)", overflow: "hidden" }}>
                        <div style={{ height: "100%", width: taskPct(t), background: "linear-gradient(90deg,#0E7B4E,#46D08A)" }} />
                      </div>
                      <div style={{ marginTop: 11, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, color: "#5A5C65" }}>
                          <span style={{ width: 22, height: 22, borderRadius: "50%", background: "linear-gradient(135deg,#0E7B4E,#46D08A)", color: "#fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 700 }}>
                            {t.assignee.charAt(0)}
                          </span>
                          {t.assignee}
                        </span>
                        <span style={{ fontSize: 11.5, color: "#84908A" }}>💬 {commentCount}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
      </>
      )}

      {/* ============ TASK DETAIL MODAL ============ */}
      <Modal open={!!sel} onClose={() => setSelectedTaskId(null)} width={640} padded={false}>
        {sel && <TaskDetail
          task={sel}
          drafts={drafts}
          setDrafts={setDrafts}
          onClose={() => setSelectedTaskId(null)}
          onEdit={editTask}
          onDelete={deleteTask}
          onStatus={(st) => setTaskStatus(sel.id, st)}
          onToggle={(idx) => cycleStage(sel.id, idx)}
          onSend={(idx) => addComment(sel.id, idx)}
          onAddStage={() => addStage(sel.id)}
          onRemoveStage={(idx) => removeStage(sel.id, idx)}
          onRenameStage={(idx, name) => renameStage(sel.id, idx, name)}
          onCommitStage={(idx) => commitStage(sel.id, idx)}
        />}
      </Modal>

      {/* ============ TASK EDITOR MODAL ============ */}
      <Modal open={!!editor} onClose={() => setEditor(null)} width={540} padded={false}>
        {editor && (
          <div>
            <div style={{ padding: "20px 26px", borderBottom: "1px solid rgba(12,15,13,0.08)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <h2 style={{ fontSize: 19, fontWeight: 700, letterSpacing: "-0.01em" }}>
                {editor.id == null ? "새 과제 등록" : "과제 편집"}
              </h2>
              <span onClick={() => setEditor(null)} style={{ cursor: "pointer", fontSize: 22, color: "#84908A", lineHeight: 1 }}>
                ×
              </span>
            </div>
            <div className="m-pad-lg" style={{ padding: "24px 26px", display: "flex", flexDirection: "column", gap: 15 }}>
              <div>
                <label style={labelStyle}>과제명</label>
                <input
                  value={editor.title}
                  onChange={(e) => setEditor({ ...editor, title: e.target.value })}
                  placeholder="예: 중국 첨단 의료기기 NMPA 인허가"
                  style={inputStyle}
                />
              </div>
              <div className="g-form2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>
                    업무 분야 <span style={{ color: "#84908A", fontWeight: 500 }}>(선택 또는 새로 입력)</span>
                  </label>
                  <input
                    list="task-field-list"
                    value={editor.field}
                    onChange={(e) => setEditor({ ...editor, field: e.target.value })}
                    placeholder="예: 신규사업"
                    style={inputStyle}
                  />
                  <datalist id="task-field-list">
                    {allFields.map((f) => (
                      <option key={f} value={f} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label style={labelStyle}>우선순위</label>
                  <select value={editor.priority} onChange={(e) => setEditor({ ...editor, priority: e.target.value })} style={selectStyle}>
                    {["긴급", "높음", "보통"].map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="g-form2" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <label style={labelStyle}>국가 · 분류</label>
                  <input
                    value={editor.country}
                    onChange={(e) => setEditor({ ...editor, country: e.target.value })}
                    placeholder="예: CN · 의료기기"
                    style={inputStyle}
                  />
                </div>
                <div>
                  <label style={labelStyle}>마감일</label>
                  <input
                    type="date"
                    value={editor.due}
                    onChange={(e) => setEditor({ ...editor, due: e.target.value })}
                    placeholder="2026-08-01"
                    style={inputStyle}
                  />
                </div>
              </div>
              <div>
                <label style={labelStyle}>
                  주요 담당자 <span style={{ color: "#84908A", fontWeight: 500 }}>(등록 직원 선택 또는 입력)</span>
                </label>
                <input
                  list="task-assignee-list"
                  value={editor.assignee}
                  onChange={(e) => setEditor({ ...editor, assignee: e.target.value })}
                  placeholder="담당자 이름"
                  style={inputStyle}
                />
                <datalist id="task-assignee-list">
                  {members.map((m) => (
                    <option key={m.name} value={m.name}>
                      {m.dept}
                    </option>
                  ))}
                </datalist>
              </div>
              <div>
                <label style={labelStyle}>
                  확인사항 / 비고 <span style={{ color: "#84908A", fontWeight: 500 }}>(주간보고에 표시)</span>
                </label>
                <textarea
                  value={editor.note}
                  onChange={(e) => setEditor({ ...editor, note: e.target.value })}
                  placeholder="예: 시지바이오 송부 완료, 회신 대기중"
                  rows={2}
                  style={{ ...inputStyle, resize: "vertical", fontFamily: "inherit" }}
                />
              </div>
            </div>
            <div style={{ padding: "16px 26px", borderTop: "1px solid rgba(12,15,13,0.08)", display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                onClick={() => setEditor(null)}
                className="gbtn"
                style={{ padding: "11px 20px", border: "1px solid rgba(12,15,13,0.14)", borderRadius: 9, background: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                취소
              </button>
              <button
                onClick={saveTask}
                className="pbtn"
                style={{ padding: "11px 24px", border: "none", borderRadius: 9, background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                저장
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* ============ 주간보고 PDF 모달 ============ */}
      <Modal open={reportOpen} onClose={() => setReportOpen(false)} width={860} padded={false}>
        <div>
          <div style={{ padding: "18px 24px", borderBottom: "1px solid rgba(12,15,13,0.08)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <h2 style={{ fontSize: 18, fontWeight: 700 }}>주간 업무 보고 미리보기</h2>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <button
                onClick={exportReportPDF}
                disabled={pdfBusy}
                className="pbtn"
                style={{ padding: "10px 18px", border: "none", borderRadius: 9, background: pdfBusy ? "#9AA29C" : "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 13.5, fontWeight: 600, cursor: pdfBusy ? "default" : "pointer" }}
              >
                {pdfBusy ? "PDF 생성 중…" : "⬇ PDF로 저장"}
              </button>
              <span onClick={() => setReportOpen(false)} style={{ cursor: "pointer", fontSize: 22, color: "#84908A", lineHeight: 1 }}>×</span>
            </div>
          </div>
          <div style={{ padding: 18, background: "#EBEEEC", maxHeight: "74vh", overflow: "auto" }}>
            {/* 캡처 대상 시트 (A4 비율) */}
            <div ref={reportRef} style={{ width: 760, margin: "0 auto", background: "#fff", padding: "40px 44px", boxSizing: "border-box", color: "#1A1C1F", fontSize: 13 }}>
              {/* 헤더 */}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", borderBottom: "2.5px solid #0C0F0D", paddingBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700, letterSpacing: "0.06em", color: "#0E7B4E" }}>LJ-BIO</div>
                  <div style={{ fontSize: 25, fontWeight: 800, letterSpacing: "-0.02em", marginTop: 4 }}>주간 업무 보고</div>
                </div>
                <div style={{ textAlign: "right", fontSize: 12, color: "#5A5C65", lineHeight: 1.7 }}>
                  <div>기준일 <b style={{ color: "#1A1C1F" }}>{todayStr}</b></div>
                  <div>작성 <b style={{ color: "#1A1C1F" }}>{meName}</b></div>
                  {projectId !== undefined && <div style={{ color: "#84908A" }}>{projectId === "none" ? "주요 업무 과제" : "프로젝트 범위"}</div>}
                </div>
              </div>

              {/* 요약 */}
              <div style={{ display: "flex", gap: 10, marginTop: 20 }}>
                {[
                  { k: "전체", v: counts.all, c: "#2A6FDB" },
                  { k: "완료", v: counts.done, c: "#0E7B4E" },
                  { k: "진행중", v: counts.doing, c: "#C6803A" },
                  { k: "대기", v: counts.todo, c: "#6B7280" },
                  { k: "지연", v: counts.overdue, c: "#D14343" },
                ].map((s) => (
                  <div key={s.k} style={{ flex: 1, border: "1px solid rgba(12,15,13,0.1)", borderRadius: 10, padding: "12px 8px", textAlign: "center" }}>
                    <div style={{ fontSize: 23, fontWeight: 800, color: s.c, fontFamily: "'Space Grotesk',sans-serif" }}>{s.v}</div>
                    <div style={{ fontSize: 11.5, color: "#84908A", marginTop: 2 }}>{s.k}</div>
                  </div>
                ))}
              </div>

              <ReportSection title="이번 주 해야 할 일" sub="미완료 · 진행 예정" accent="#C6803A" groups={groupByField(todoTasks)} stLabel={stLabel} isOverdue={isOverdue} empty="미완료 과제가 없습니다." />
              <ReportSection title="완료한 일" sub="금주 완료" accent="#0E7B4E" groups={groupByField(doneTasks)} stLabel={stLabel} isOverdue={isOverdue} empty="완료된 과제가 없습니다." />

              <div style={{ marginTop: 26, paddingTop: 12, borderTop: "1px solid rgba(12,15,13,0.1)", fontSize: 11, color: "#9AA29C", display: "flex", justifyContent: "space-between" }}>
                <span>LJ-BIO 업무기획팀</span>
                <span>생성 {todayStr}</span>
              </div>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* -------------------------------------------------------- 주간보고 섹션 */
function ReportSection({
  title, sub, accent, groups, stLabel, isOverdue, empty,
}: {
  title: string;
  sub: string;
  accent: string;
  groups: [string, TaskFull[]][];
  stLabel: Record<string, string>;
  isOverdue: (t: TaskFull) => boolean;
  empty: string;
}) {
  return (
    <div style={{ marginTop: 26 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 12 }}>
        <span style={{ width: 5, height: 18, borderRadius: 3, background: accent }} />
        <span style={{ fontSize: 16, fontWeight: 800 }}>{title}</span>
        <span style={{ fontSize: 11.5, color: "#84908A", fontWeight: 600 }}>{sub}</span>
        <span style={{ marginLeft: "auto", fontSize: 12, color: "#84908A" }}>
          {groups.reduce((a, [, l]) => a + l.length, 0)}건
        </span>
      </div>
      {groups.length === 0 ? (
        <div style={{ fontSize: 12.5, color: "#9AA29C", padding: "10px 2px" }}>{empty}</div>
      ) : (
        groups.map(([field, list]) => {
          const fc = fieldChip(field);
          return (
            <div key={field} style={{ marginBottom: 14 }}>
              <div style={{ display: "inline-block", fontSize: 11.5, fontWeight: 700, padding: "3px 10px", borderRadius: 6, background: fc.bg, color: fc.color, marginBottom: 6 }}>
                {field} · {list.length}
              </div>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr style={{ color: "#84908A", fontSize: 10.5, textAlign: "left" }}>
                    <th style={{ padding: "5px 6px", fontWeight: 600, width: "34%" }}>세부 업무</th>
                    <th style={{ padding: "5px 6px", fontWeight: 600, width: "10%" }}>담당</th>
                    <th style={{ padding: "5px 6px", fontWeight: 600, width: "13%" }}>기한</th>
                    <th style={{ padding: "5px 6px", fontWeight: 600, width: "9%" }}>상태</th>
                    <th style={{ padding: "5px 6px", fontWeight: 600 }}>확인사항 · 비고</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((t) => {
                    const over = isOverdue(t);
                    const cur = taskStatus(t);
                    return (
                      <tr key={t.id} style={{ borderTop: "1px solid rgba(12,15,13,0.08)" }}>
                        <td style={{ padding: "7px 6px", fontWeight: 600, verticalAlign: "top" }}>{t.title}</td>
                        <td style={{ padding: "7px 6px", verticalAlign: "top", color: "#3A3C45" }}>{t.assignee}</td>
                        <td style={{ padding: "7px 6px", verticalAlign: "top", color: over ? "#D14343" : "#3A3C45", fontWeight: over ? 700 : 400, whiteSpace: "nowrap" }}>
                          {t.due || "-"}{over ? " ⚠" : ""}
                        </td>
                        <td style={{ padding: "7px 6px", verticalAlign: "top" }}>
                          <span style={{ fontSize: 10.5, fontWeight: 700, color: cur === "done" ? "#0E7B4E" : cur === "doing" ? "#C6803A" : "#6B7280" }}>
                            {stLabel[cur] || cur}
                          </span>
                        </td>
                        <td style={{ padding: "7px 6px", verticalAlign: "top", color: "#5A5C65", lineHeight: 1.45 }}>{t.note || "-"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        })
      )}
    </div>
  );
}

/* -------------------------------------------------------- detail modal body */
function TaskDetail({
  task,
  drafts,
  setDrafts,
  onClose,
  onEdit,
  onDelete,
  onStatus,
  onToggle,
  onSend,
  onAddStage,
  onRemoveStage,
  onRenameStage,
  onCommitStage,
}: {
  task: TaskFull;
  drafts: Record<string, string>;
  setDrafts: Dispatch<SetStateAction<Record<string, string>>>;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onStatus: (st: TaskStatus) => void;
  onToggle: (idx: number) => void;
  onSend: (idx: number) => void;
  onAddStage: () => void;
  onRemoveStage: (idx: number) => void;
  onRenameStage: (idx: number, name: string) => void;
  onCommitStage: (idx: number) => void;
}) {
  const p = priorityStyle(task.priority);
  const fs = fieldChip(task.field);
  const cur = taskStatus(task);
  return (
    <div>
      <div className="m-pad-md" style={{ position: "sticky", top: 0, background: "#fff", padding: "24px 30px 18px", borderBottom: "1px solid rgba(12,15,13,0.08)", zIndex: 2 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 10 }}>
              <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 20, background: fs.bg, color: fs.color }}>{task.field}</span>
              <span style={{ fontSize: 11, fontWeight: 700, padding: "3px 10px", borderRadius: 20, background: p.bg, color: p.color }}>{task.priority}</span>
              <span className="mono" style={{ fontSize: 12, color: "#84908A" }}>{task.country}</span>
            </div>
            <h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-0.02em", lineHeight: 1.25 }}>{task.title}</h2>
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
            <button onClick={onEdit} className="gbtn" style={{ padding: "7px 13px", border: "1px solid rgba(12,15,13,0.14)", borderRadius: 8, background: "#fff", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
              ✎ 편집
            </button>
            <button onClick={onDelete} className="gbtn" style={{ padding: "7px 13px", border: "1px solid rgba(196,85,62,0.3)", borderRadius: 8, background: "#fff", color: "#C4553E", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>
              🗑 삭제
            </button>
            <span onClick={onClose} style={{ cursor: "pointer", fontSize: 24, color: "#84908A", lineHeight: 1, marginLeft: 4 }}>
              ×
            </span>
          </div>
        </div>
        <div style={{ marginTop: 16, display: "flex", gap: 26, flexWrap: "wrap", fontSize: 13 }}>
          <div>
            <span style={{ color: "#84908A" }}>담당자</span> <b style={{ marginLeft: 6 }}>{task.assignee}</b>
          </div>
          <div>
            <span style={{ color: "#84908A" }}>마감</span> <b style={{ marginLeft: 6 }}>{task.due}</b>
          </div>
          <div>
            <span style={{ color: "#84908A" }}>진행률</span> <b style={{ marginLeft: 6, color: "#0E7B4E" }}>{taskPct(task)}</b>
          </div>
        </div>
        {task.note && (
          <div style={{ marginTop: 14, background: "#F7FAF8", border: "1px solid rgba(12,15,13,0.07)", borderRadius: 10, padding: "11px 14px", fontSize: 13, lineHeight: 1.5 }}>
            <span style={{ color: "#84908A", fontWeight: 600 }}>확인사항 · 비고</span>
            <div style={{ marginTop: 4, color: "#3A3C45" }}>{task.note}</div>
          </div>
        )}
        <div style={{ marginTop: 16 }}>
          <div style={{ fontSize: 12, color: "#84908A", fontWeight: 600, marginBottom: 8 }}>상태 변경</div>
          <div style={{ display: "flex", gap: 7, flexWrap: "wrap" }}>
            {COLUMNS.map((col) => {
              const on = cur === col.st;
              return (
                <button
                  key={col.st}
                  onClick={() => onStatus(col.st)}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 6,
                    padding: "7px 14px",
                    borderRadius: 20,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                    border: `1.5px solid ${on ? col.color : "rgba(12,15,13,0.14)"}`,
                    background: on ? col.color : "#fff",
                    color: on ? "#fff" : "#5A5C65",
                    transition: "all 0.15s",
                  }}
                >
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: on ? "#fff" : col.color }} />
                  {col.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="m-pad-lg" style={{ padding: "24px 30px 40px" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "#84908A", letterSpacing: "0.02em", marginBottom: 16 }}>단계별 진행 · 코멘트</h3>
        <div style={{ display: "flex", flexDirection: "column" }}>
          {task.stages.map((s, idx) => {
            const done = s.status === "done";
            const doing = s.status === "doing";
            const c = ST_COL[s.status];
            const key = task.id + ":" + idx;
            const dotStyle: CSSProperties = done
              ? { background: "#0E7B4E", color: "#fff" }
              : doing
                ? { background: "#fff", color: "#2A6FDB", border: "2px solid #2A6FDB" }
                : { background: "#fff", color: "#84908A", border: "2px solid rgba(12,15,13,0.16)" };
            return (
              <div key={s.id} style={{ display: "flex", gap: 16 }}>
                <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
                  <div
                    onClick={() => onToggle(idx)}
                    style={{ width: 30, height: 30, borderRadius: "50%", flexShrink: 0, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, fontWeight: 700, ...dotStyle }}
                  >
                    {done ? "✓" : idx + 1}
                  </div>
                  {idx < task.stages.length - 1 && (
                    <div style={{ width: 2, flex: 1, minHeight: 24, background: done ? "#0E7B4E" : "rgba(12,15,13,0.12)" }} />
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0, paddingBottom: 22 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <input
                      value={s.name}
                      onChange={(e) => onRenameStage(idx, e.target.value)}
                      onBlur={() => onCommitStage(idx)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                      }}
                      title="단계 이름 (클릭하여 수정)"
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontSize: 15,
                        fontWeight: 600,
                        color: done || doing ? "#0C0F0D" : "#84908A",
                        border: "1px solid transparent",
                        borderRadius: 7,
                        padding: "4px 8px",
                        marginLeft: -8,
                        background: "transparent",
                      }}
                      onFocus={(e) => {
                        e.target.style.border = "1px solid rgba(12,15,13,0.14)";
                        e.target.style.background = "#fff";
                      }}
                      onBlurCapture={(e) => {
                        e.target.style.border = "1px solid transparent";
                        e.target.style.background = "transparent";
                      }}
                    />
                    <span style={{ fontSize: 11.5, fontWeight: 600, padding: "2px 9px", borderRadius: 20, background: c.bg, color: c.color, flexShrink: 0 }}>{ST_LABEL[s.status]}</span>
                    <button
                      onClick={() => onRemoveStage(idx)}
                      title="단계 삭제"
                      style={{
                        flexShrink: 0,
                        width: 24,
                        height: 24,
                        borderRadius: 7,
                        border: "1px solid rgba(196,85,62,0.28)",
                        background: "#fff",
                        color: "#C4553E",
                        fontSize: 14,
                        lineHeight: 1,
                        cursor: "pointer",
                      }}
                    >
                      ×
                    </button>
                  </div>
                  {s.comments.length > 0 && (
                    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
                      {s.comments.map((cm: TaskComment) => (
                        <div key={cm.id} style={{ display: "flex", gap: 10 }}>
                          <div style={{ width: 28, height: 28, borderRadius: "50%", background: cm.avatar_bg, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 11, fontWeight: 700 }}>
                            {cm.init}
                          </div>
                          <div style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", background: "#F4F7F5", borderRadius: 12, borderTopLeftRadius: 3, padding: "10px 13px" }}>
                            <div style={{ display: "flex", gap: 8, alignItems: "baseline" }}>
                              <span style={{ fontSize: 12.5, fontWeight: 600 }}>{cm.author}</span>
                              <span style={{ fontSize: 11, color: "#9AA29C" }}>{fmtDT(cm.created_at)}</span>
                            </div>
                            <div style={{ marginTop: 3, fontSize: 13, lineHeight: 1.5, color: "#3A3C45" }}>{cm.body}</div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  <div style={{ marginTop: 12, display: "flex", gap: 8 }}>
                    <input
                      value={drafts[key] || ""}
                      onChange={(e) => setDrafts((d) => ({ ...d, [key]: e.target.value }))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          onSend(idx);
                        }
                      }}
                      placeholder="코멘트 남기기…"
                      style={{ flex: 1, minWidth: 0, padding: "9px 13px", border: "1.5px solid rgba(12,15,13,0.12)", borderRadius: 20, fontSize: 13 }}
                    />
                    <button
                      onClick={() => onSend(idx)}
                      className="pbtn"
                      style={{ padding: "0 16px", border: "none", borderRadius: 20, background: "#0E7B4E", color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer" }}
                    >
                      등록
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <button
          onClick={onAddStage}
          className="gbtn"
          style={{
            marginTop: 4,
            marginLeft: 46,
            padding: "9px 16px",
            border: "1.5px dashed rgba(14,123,78,0.4)",
            borderRadius: 10,
            background: "rgba(14,123,78,0.04)",
            color: "#0E7B4E",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          + 단계 추가
        </button>
      </div>
    </div>
  );
}
