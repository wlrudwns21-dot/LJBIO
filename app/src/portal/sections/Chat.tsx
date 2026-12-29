import { useEffect, useRef, useState } from "react";
import { supabase, isSupabaseConfigured } from "@/lib/supabase";
import { useAuth } from "@/context/AuthContext";
import { Modal, useToast } from "../ui";
import { useIsMobile } from "../useIsMobile";
import { storeUpload, storedValue, attFrom, downloadAttachment, isDataUrl, BUCKET } from "@/lib/storage";
import { demoConversations, demoMembers, demoMe } from "../data/demo";
import type { Conversation } from "@/types/database";

type Member = { id?: string; name: string; email: string; dept: string; init: string | null; avatar_bg: string };
type Creator = { mode: "dm" | "group"; name: string; memberEmail: string; everyone: boolean; groupEmails: string[] };

type ChatMsg = {
  id?: string;
  /** DB의 created_at 원본 (정렬·안 읽음 계산용) */
  at?: string;
  attachment?: string | null;
  attachment_name?: string;
  author?: string;
  init?: string | null;
  avatar_bg?: string;
  body: string;
  created_at: string;
  me?: boolean;
};

type Conv = Conversation & {
  online?: boolean;
  unread?: number;
  last?: string;
  messages: ChatMsg[];
};

const cloneDemo = (): Conv[] =>
  demoConversations.map((d) => ({
    ...d,
    messages: d.messages.map((m) => ({ ...m })) as ChatMsg[],
  }));

/** ISO 타임스탬프 → "14:05" (오늘) / "7/15 14:05" (이전). 그 외 문자열은 그대로 */
function fmtTime(s: string): string {
  const d = new Date(s);
  if (isNaN(d.getTime())) return s;
  const hm =
    String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
  const now = new Date();
  return d.toDateString() === now.toDateString()
    ? hm
    : `${d.getMonth() + 1}/${d.getDate()} ${hm}`;
}

/** DB 메시지 행 → 화면 메시지 (본인 여부 판별 포함) */
function mapMsgs(rows: unknown[], myProfileId?: string | null): ChatMsg[] {
  return (rows || []).map((raw) => {
    const m = raw as Record<string, unknown>;
    return {
      id: m.id as string,
      at: String(m.created_at || ""),
      attachment: (m.attachment as string) ?? null,
      attachment_name: (m.attachment_name as string) || "",
      author: (m.author as string) || "",
      init: (m.init as string) ?? null,
      avatar_bg: (m.avatar_bg as string) || "#84908A",
      body: (m.body as string) || "",
      created_at: fmtTime(String(m.created_at || "")),
      me: !!myProfileId && m.sender_id === myProfileId,
    };
  });
}

const ms = (s?: string) => (s ? new Date(s).getTime() || 0 : 0);
/** 내가 보내지 않았고, 마지막으로 읽은 시각 이후에 온 메시지 수 */
const countUnread = (messages: ChatMsg[], readAt?: string) =>
  messages.filter((m) => !m.me && ms(m.at) > ms(readAt)).length;
const isImage = (name?: string) => /\.(png|jpe?g|gif|webp|bmp|heic)$/i.test(name || "");
const groupByConv = (rows: unknown[]) => {
  const by: Record<string, unknown[]> = {};
  for (const r of rows) {
    const k = (r as { conversation_id: string }).conversation_id;
    (by[k] ||= []).push(r);
  }
  return by;
};

/** 대화 속 이미지 — Storage 경로면 서명 URL을 받아 표시 */
function ChatImage({ stored, name }: { stored: string; name: string }) {
  const [url, setUrl] = useState<string>(isDataUrl(stored) ? stored : "");
  useEffect(() => {
    if (isDataUrl(stored) || !isSupabaseConfigured) return;
    let off = false;
    supabase.storage
      .from(BUCKET)
      .createSignedUrl(stored, 3600)
      .then(({ data }) => !off && data?.signedUrl && setUrl(data.signedUrl));
    return () => {
      off = true;
    };
  }, [stored]);
  if (!url)
    return <div style={{ width: 180, height: 120, borderRadius: 12, background: "rgba(12,15,13,0.08)" }} />;
  return (
    <img
      src={url}
      alt={name}
      onClick={() => window.open(url, "_blank")}
      style={{ display: "block", maxWidth: "100%", maxHeight: 260, borderRadius: 12, cursor: "zoom-in" }}
    />
  );
}

export default function Chat() {
  const { profile } = useAuth();
  const flash = useToast();
  // 실서버에서는 빈 상태로 시작(예시 대화방이 잠깐 보였다 사라지는 현상 방지)
  const [convs, setConvs] = useState<Conv[]>(() => (isSupabaseConfigured ? [] : cloneDemo()));
  const [loaded, setLoaded] = useState(!isSupabaseConfigured);
  const [activeId, setActiveId] = useState<string>(isSupabaseConfigured ? "" : demoConversations[0]?.id ?? "");
  const [draft, setDraft] = useState("");
  const [threadOpen, setThreadOpen] = useState(false); // mobile: show thread full-screen
  const [members, setMembers] = useState<Member[]>(isSupabaseConfigured ? [] : (demoMembers as Member[]));
  const [creator, setCreator] = useState<Creator | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [uploading, setUploading] = useState(false);
  const isMobile = useIsMobile();
  const myEmail = profile?.email ?? demoMe.email;
  // 대화방별 마지막으로 읽은 시각 / 가장 최근 메시지 시각(새 메시지 조회 기준)
  const readRef = useRef<Record<string, string>>({});
  // 읽음 표시용: 대화방별 참여자들의 마지막 읽은 시각 { 대화방: { 프로필: 시각 } }
  const [reads, setReads] = useState<Record<string, Record<string, string>>>({});
  const applyReads = (rows: { conversation_id: string; profile_id: string; read_at: string }[]) => {
    const map: Record<string, Record<string, string>> = {};
    for (const r of rows) (map[r.conversation_id] ||= {})[r.profile_id] = r.read_at;
    setReads(map);
  };
  const lastAtRef = useRef<string>("");
  // 지금 화면에 펼쳐져 있는 대화방 (모바일은 대화방을 열었을 때만)
  const visibleId = !isMobile || threadOpen ? activeId : "";
  const visibleRef = useRef(visibleId);
  visibleRef.current = visibleId;

  /** 이 대화방을 지금 읽은 것으로 기록 (계정별) */
  function markRead(id: string, lastAt?: string) {
    if (!id) return;
    const now = new Date(Math.max(Date.now(), ms(lastAt))).toISOString();
    readRef.current[id] = now;
    setConvs((prev) => prev.map((c) => (c.id === id && c.unread ? { ...c, unread: 0 } : c)));
    if (isSupabaseConfigured && profile?.id) {
      supabase
        .from("conversation_reads")
        .upsert({ profile_id: profile.id, conversation_id: id, read_at: now })
        .then(() => {});
    }
  }

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    (async () => {
      const [{ data: cs }, { data: all }, { data: rs }] = await Promise.all([
        supabase.from("conversations").select("*").order("sort", { ascending: true }),
        supabase.from("messages").select("*").order("created_at", { ascending: true }),
        supabase.from("conversation_reads").select("conversation_id,profile_id,read_at"),
      ]);
      if (!cs) return;
      const allReads = (rs || []) as { conversation_id: string; profile_id: string; read_at: string }[];
      applyReads(allReads);
      readRef.current = Object.fromEntries(
        allReads.filter((r) => r.profile_id === profile?.id).map((r) => [r.conversation_id, r.read_at]),
      );
      const rows = (all || []) as { created_at: string }[];
      lastAtRef.current = rows.length ? rows[rows.length - 1].created_at : new Date(0).toISOString();
      const by = groupByConv(rows);
      const list: Conv[] = (cs as Conversation[]).map((c) => {
        const messages = mapMsgs(by[c.id] || [], profile?.id);
        return {
          ...c,
          messages,
          last: messages[messages.length - 1]?.created_at ?? "",
          unread: countUnread(messages, readRef.current[c.id]),
        };
      });
      setConvs(list);
      // 가장 최근에 대화한 방을 먼저 엶
      const recent = [...list].sort(
        (a, b) => ms(b.messages[b.messages.length - 1]?.at) - ms(a.messages[a.messages.length - 1]?.at),
      )[0];
      setActiveId((id) => (list.some((c) => c.id === id) ? id : recent?.id ?? ""));
    })()
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, [profile]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    supabase
      .from("profiles")
      .select("id,name,email,dept,init,avatar_bg")
      .eq("status", "approved")
      .then(({ data }) => data && setMembers(data as Member[]));
  }, []);

  // 실시간 수신: 5초마다 새 대화방·새 메시지를 가져와 목록(안 읽음·순서)과 열린 대화에 반영
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let stop = false;
    const tick = async () => {
      if (!lastAtRef.current) return; // 첫 로딩 전
      const [{ data: cs }, { data: fresh }, { data: rs }] = await Promise.all([
        supabase.from("conversations").select("*").order("sort", { ascending: true }),
        supabase.from("messages").select("*").gt("created_at", lastAtRef.current).order("created_at", { ascending: true }),
        supabase.from("conversation_reads").select("conversation_id,profile_id,read_at"),
      ]);
      if (stop) return;
      if (rs) applyReads(rs as { conversation_id: string; profile_id: string; read_at: string }[]);
      const rows = (fresh || []) as { created_at: string }[];
      if (rows.length) lastAtRef.current = rows[rows.length - 1].created_at;
      const by = groupByConv(rows);
      const seen = visibleRef.current;
      let sawNew = "";
      setConvs((prev) => {
        let next = prev;
        if (cs) {
          const ids = new Set((cs as Conversation[]).map((c) => c.id));
          next = next.filter((c) => ids.has(c.id));
          for (const c of cs as Conversation[])
            if (!next.some((x) => x.id === c.id)) next = [...next, { ...c, messages: [], unread: 0, last: "" }];
        }
        if (!rows.length) return next === prev ? prev : next;
        return next.map((c) => {
          const add = mapMsgs(by[c.id] || [], profile?.id).filter((m) => !c.messages.some((x) => x.id === m.id));
          if (!add.length) return c;
          // 내가 방금 보낸 임시 메시지는 서버 메시지로 교체
          const kept = c.messages.filter(
            (x) => !(x.id?.startsWith("tmp") && add.some((a) => a.me && a.body === x.body)),
          );
          const messages = [...kept, ...add];
          const incoming = add.filter((m) => !m.me).length;
          if (c.id === seen && incoming) sawNew = messages[messages.length - 1]?.at || "now";
          return {
            ...c,
            messages,
            last: messages[messages.length - 1]?.created_at ?? c.last,
            unread: c.id === seen ? 0 : (c.unread || 0) + incoming,
          };
        });
      });
      if (sawNew) {
        markRead(seen, sawNew);
        scrollToBottom();
      }
    };
    const t = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  // 알림을 눌러 들어온 경우: 해당 대화방을 바로 엶 (목록을 불러온 뒤 적용)
  const [pendingConv, setPendingConv] = useState(() => {
    try {
      return sessionStorage.getItem("ljbio_open_conv") || "";
    } catch {
      return "";
    }
  });
  useEffect(() => {
    const h = () => {
      try {
        setPendingConv(sessionStorage.getItem("ljbio_open_conv") || "");
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("ljbio-open-conv", h);
    return () => window.removeEventListener("ljbio-open-conv", h);
  }, []);
  useEffect(() => {
    if (!pendingConv || !convs.some((c) => c.id === pendingConv)) return;
    try {
      sessionStorage.removeItem("ljbio_open_conv");
    } catch {
      /* ignore */
    }
    setPendingConv("");
    openConv(pendingConv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingConv, convs]);

  // 대화방이 화면에 펼쳐지면 읽음 처리
  useEffect(() => {
    const c = convs.find((x) => x.id === visibleId);
    if (c?.unread) markRead(c.id, c.messages[c.messages.length - 1]?.at);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleId, convs]);

  async function createConv() {
    if (!creator) return;
    const maxSort = convs.reduce((a, c) => Math.max(a, c.sort || 0), 0);
    let row: Omit<Conversation, "id" | "created_at">;
    if (creator.mode === "group") {
      const nm = creator.name.trim();
      if (!nm) {
        flash("대화방 이름을 입력하세요");
        return;
      }
      const picked = members.filter((x) => creator.groupEmails.includes(x.email));
      if (!creator.everyone && picked.length === 0) {
        flash("참여할 직원을 선택하세요");
        return;
      }
      // 전 직원 방은 member_ids = null, 그 외에는 나 + 선택한 직원만 볼 수 있음
      const ids = creator.everyone
        ? null
        : [profile?.id, ...picked.map((x) => x.id)].filter((x): x is string => !!x);
      row = {
        name: nm,
        is_group: true,
        role_label: "",
        init: nm.charAt(0),
        avatar_bg: "#0C0F0D",
        members: creator.everyone ? members.length : picked.length + 1,
        sort: maxSort + 1,
        member_ids: ids,
        created_by: profile?.id ?? null,
      };
    } else {
      const m = members.find((x) => x.email === creator.memberEmail);
      if (!m) {
        flash("대화 상대를 선택하세요");
        return;
      }
      if (
        convs.some(
          (c) =>
            !c.is_group &&
            (c.member_ids ? !!m.id && c.member_ids.includes(m.id) : c.name === m.name),
        )
      ) {
        flash("이미 대화방이 있습니다");
        return;
      }
      row = {
        name: m.name,
        is_group: false,
        role_label: m.dept || "",
        init: m.init || m.name.charAt(0),
        avatar_bg: m.avatar_bg || "#7A4DD1",
        members: 0,
        sort: maxSort + 1,
        // 1:1 대화는 나와 상대 두 사람만 볼 수 있음
        member_ids: [profile?.id, m.id].filter((x): x is string => !!x),
        created_by: profile?.id ?? null,
      };
    }
    if (isSupabaseConfigured) {
      const { data, error } = await supabase.from("conversations").insert(row).select().single();
      if (error) {
        flash("대화방을 만들지 못했습니다");
        return;
      }
      if (data) {
        const c = { ...(data as Conversation), messages: [], unread: 0, last: "" } as Conv;
        setConvs((prev) => [...prev, c]);
        setActiveId(c.id);
      }
    } else {
      const c = {
        ...row,
        id: "c" + Date.now(),
        created_at: "",
        messages: [],
        unread: 0,
        last: "",
      } as Conv;
      setConvs((prev) => [...prev, c]);
      setActiveId(c.id);
    }
    setCreator(null);
    flash("대화방을 만들었습니다");
  }

  // 1:1 대화는 '나'가 아닌 상대방의 이름·아바타로 표시 (양쪽 모두 올바른 상대가 보이도록)
  const view: Conv[] = convs.map((c) => {
    if (c.is_group || !c.member_ids) return c;
    const other = members.find((m) => !!m.id && c.member_ids!.includes(m.id) && m.id !== profile?.id);
    return other
      ? { ...c, name: other.name, init: other.init || other.name.charAt(0), avatar_bg: other.avatar_bg || c.avatar_bg, role_label: other.dept || "" }
      : c;
  });
  // 최근 대화가 맨 위로 (메시지가 없는 방은 만든 순서)
  const lastMs = (c: Conv) => ms(c.messages[c.messages.length - 1]?.at) || ms(c.created_at);
  view.sort((a, b) => lastMs(b) - lastMs(a));
  const active = view.find((c) => c.id === activeId) || view[0];
  const isGroup = !!active?.is_group;

  function scrollToBottom() {
    setTimeout(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }, 40);
  }

  useEffect(() => {
    scrollToBottom();
  }, [activeId, threadOpen]);

  // 입력창 높이를 내용에 맞춰 늘림 (최대 5줄 정도)
  useEffect(() => {
    const el = taRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight + 3, 120) + "px";
  }, [draft]);

  function openConv(id: string) {
    setActiveId(id);
    setThreadOpen(true);
    const c = convs.find((x) => x.id === id);
    markRead(id, c?.messages[c.messages.length - 1]?.at);
  }

  function deleteConv(id: string) {
    const target = convs.find((c) => c.id === id);
    if (!target) return;
    if (!window.confirm(`'${target.name}' 채팅방을 삭제할까요? 대화 내용도 함께 삭제됩니다.`))
      return;
    const rest = convs.filter((c) => c.id !== id);
    setConvs(rest);
    setActiveId((cur) => (cur === id ? rest[0]?.id ?? "" : cur));
    if (isSupabaseConfigured) {
      // messages are removed via ON DELETE CASCADE
      supabase.from("conversations").delete().eq("id", id).then(() => {});
    }
    flash("채팅방을 삭제했습니다");
  }

  async function send(file?: { stored: string; name: string }) {
    const body = file ? "" : draft.trim();
    if ((!body && !file) || !active) return;
    const tmpId = "tmp" + Date.now();
    const msg: ChatMsg = {
      id: tmpId,
      at: new Date().toISOString(),
      me: true,
      body,
      created_at: "방금",
      attachment: file?.stored ?? null,
      attachment_name: file?.name ?? "",
    };
    const convId = active.id;
    setConvs((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, messages: [...c.messages, msg], last: "방금" } : c)),
    );
    if (!file) setDraft("");
    scrollToBottom();
    if (isSupabaseConfigured) {
      const { data, error } = await supabase
        .from("messages")
        .insert({
          conversation_id: convId,
          sender_id: profile?.id ?? null,
          author: profile?.name ?? "",
          init: profile?.init ?? null,
          avatar_bg: profile?.avatar_bg ?? "#84908A",
          body,
          attachment: file?.stored ?? null,
          attachment_name: file?.name ?? "",
        })
        .select()
        .single();
      if (error) {
        flash("메시지를 보내지 못했습니다");
        setConvs((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, messages: c.messages.filter((x) => x.id !== tmpId) } : c)),
        );
        return;
      }
      // 임시 메시지를 서버 메시지로 교체 (이미 폴링으로 들어왔으면 임시만 제거)
      const real = mapMsgs([data], profile?.id)[0];
      setConvs((prev) =>
        prev.map((c) => {
          if (c.id !== convId) return c;
          const has = c.messages.some((x) => x.id === real.id);
          return {
            ...c,
            messages: has
              ? c.messages.filter((x) => x.id !== tmpId)
              : c.messages.map((x) => (x.id === tmpId ? real : x)),
          };
        }),
      );
      markRead(convId, real.at);
    }
  }

  async function pickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f || !active) return;
    if (f.size > 30 * 1024 * 1024) {
      flash("30MB 이하 파일만 보낼 수 있습니다");
      return;
    }
    setUploading(true);
    try {
      const att = await storeUpload(f, "chat");
      await send({ stored: storedValue(att), name: f.name });
    } catch {
      flash("파일을 올리지 못했습니다");
    } finally {
      setUploading(false);
    }
  }

  /** 내가 보낸 메시지의 읽음 표시 — 안 읽은 사람 수(모두 읽으면 1:1은 '읽음', 단체방은 표시 없음) */
  function receipt(m: ChatMsg): string {
    if (!isSupabaseConfigured || !active || !m.at || m.id?.startsWith("tmp")) return "";
    const others = (active.member_ids ?? members.map((x) => x.id || "")).filter((id) => id && id !== profile?.id);
    if (!others.length) return "";
    const r = reads[active.id] || {};
    const unread = others.filter((id) => ms(r[id]) < ms(m.at)).length;
    if (unread > 0) return String(unread);
    return isGroup ? "" : "읽음";
  }

  const activeStatus = isGroup
    ? `👥 임직원 ${active?.members || 0}명 참여`
    : isSupabaseConfigured
      ? active?.role_label || "" // 접속 상태는 집계하지 않으므로 부서만 표시
      : active?.online
        ? "● 온라인"
        : "오프라인";

  return (
    <div
      className={"fade g-chat" + (threadOpen ? " chat-open" : "")}
      style={{
        maxWidth: 1240,
        margin: "0 auto",
        height: "calc(100vh - 152px)",
        background: "#fff",
        border: "1px solid rgba(12,15,13,0.07)",
        borderRadius: 18,
        overflow: "hidden",
        display: "grid",
        gridTemplateColumns: "288px 1fr",
      }}
    >
      {/* conversation list */}
      <div className="chat-list" style={{ borderRight: "1px solid rgba(12,15,13,0.08)", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ padding: "18px 18px 12px" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <h3 style={{ fontSize: 16, fontWeight: 700 }}>메시지</h3>
            <button
              className="pbtn"
              onClick={() => setCreator({ mode: "dm", name: "", memberEmail: "", everyone: false, groupEmails: [] })}
              style={{ padding: "7px 12px", border: "none", borderRadius: 8, background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 12.5, fontWeight: 600, cursor: "pointer", whiteSpace: "nowrap" }}
            >
              + 새 대화
            </button>
          </div>
          <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 8, background: "rgba(12,15,13,0.05)", borderRadius: 9, padding: "8px 11px" }}>
            <span style={{ color: "#84908A" }}>⌕</span>
            <input placeholder="직원 검색…" style={{ border: "none", background: "transparent", outline: "none", fontSize: 13, width: "100%" }} />
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 8px 12px" }}>
          {!loaded && (
            <div style={{ padding: "26px 12px", textAlign: "center", fontSize: 13, color: "#84908A" }}>대화방을 불러오는 중…</div>
          )}
          {loaded && view.length === 0 && (
            <div style={{ padding: "26px 12px", textAlign: "center", fontSize: 13, color: "#84908A", lineHeight: 1.6 }}>
              아직 대화방이 없습니다.<br />+ 새 대화로 시작해 보세요.
            </div>
          )}
          {view.map((d) => {
            const lastMsg = d.messages[d.messages.length - 1];
            const preview =
              (d.is_group && lastMsg?.author ? lastMsg.author + ": " : "") +
              (lastMsg?.body ||
                (lastMsg?.attachment ? (isImage(lastMsg.attachment_name) ? "📷 사진" : "📎 " + lastMsg.attachment_name) : ""));
            const showOnline = d.online && !d.is_group;
            return (
              <div
                key={d.id}
                onClick={() => openConv(d.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 11,
                  padding: 11,
                  borderRadius: 12,
                  cursor: "pointer",
                  marginBottom: 2,
                  background: d.id === activeId ? "rgba(14,123,78,0.08)" : "transparent",
                }}
              >
                <div style={{ position: "relative", width: 42, height: 42, flexShrink: 0 }}>
                  <div style={{ width: 42, height: 42, borderRadius: "50%", background: d.avatar_bg, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 15 }}>
                    {d.init}
                  </div>
                  {showOnline && (
                    <span style={{ position: "absolute", bottom: 1, right: 1, width: 11, height: 11, borderRadius: "50%", background: "#46D08A", border: "2px solid #fff" }} />
                  )}
                  {d.is_group && (
                    <span style={{ position: "absolute", bottom: -2, right: -2, width: 17, height: 17, borderRadius: "50%", background: "#46D08A", border: "2px solid #fff", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 9 }}>
                      👥
                    </span>
                  )}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 13.5, fontWeight: d.unread ? 800 : 600, whiteSpace: "nowrap" }}>{d.name}</span>
                    <span style={{ fontSize: 11, color: "#84908A", whiteSpace: "nowrap" }}>{d.last}</span>
                  </div>
                  <div style={{ fontSize: 12.5, color: d.unread ? "#1A1C1F" : "#84908A", fontWeight: d.unread ? 600 : 400, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>
                    {preview}
                  </div>
                </div>
                {!!d.unread && (
                  <span style={{ minWidth: 20, height: 20, padding: "0 6px", borderRadius: 20, background: "#E5484D", color: "#fff", fontSize: 11, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                    {d.unread > 99 ? "99+" : d.unread}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* active conversation */}
      <div className="chat-thread" style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0 }}>
        <div style={{ padding: "15px 22px", borderBottom: "1px solid rgba(12,15,13,0.08)", display: "flex", alignItems: "center", gap: 12 }}>
          <button
            className="chat-back"
            onClick={() => setThreadOpen(false)}
            aria-label="목록"
            style={{ alignItems: "center", justifyContent: "center", width: 34, height: 34, flexShrink: 0, border: "1px solid rgba(12,15,13,0.12)", borderRadius: 9, background: "#fff", fontSize: 16, cursor: "pointer" }}
          >
            ‹
          </button>
          <div style={{ width: 38, height: 38, borderRadius: "50%", background: active?.avatar_bg, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 14 }}>
            {active?.init}
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700 }}>{active?.name}</div>
            <div style={{ fontSize: 12, color: isGroup ? "#46D08A" : "#84908A", fontWeight: 500 }}>{activeStatus}</div>
          </div>
          <div style={{ flex: 1 }} />
          {active && (
            <button
              onClick={() => deleteConv(active.id)}
              className="gbtn"
              title="채팅방 삭제"
              style={{
                padding: "8px 13px",
                border: "1px solid rgba(196,85,62,0.3)",
                borderRadius: 9,
                background: "#fff",
                color: "#C4553E",
                fontSize: 12.5,
                fontWeight: 600,
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              🗑 삭제
            </button>
          )}
        </div>

        <div
          id="chatScroll"
          ref={scrollRef}
          style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: 24, background: "#F6F8F6", display: "flex", flexDirection: "column", gap: 12 }}
        >
          {active?.messages.map((m, i) => {
            const showSender = isGroup && !m.me;
            return (
              <div key={m.id || i} style={{ display: "flex", gap: 9, justifyContent: m.me ? "flex-end" : "flex-start" }}>
                {showSender && (
                  <div style={{ width: 30, height: 30, borderRadius: "50%", background: m.avatar_bg || "#84908A", flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontSize: 12, fontWeight: 700, alignSelf: "flex-end" }}>
                    {m.init}
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", alignItems: m.me ? "flex-end" : "flex-start", maxWidth: "74%", minWidth: 0 }}>
                  {showSender && (
                    <div style={{ fontSize: 11.5, color: "#84908A", fontWeight: 600, marginBottom: 3, paddingLeft: 3 }}>
                      {m.author}
                    </div>
                  )}
                  {m.attachment &&
                    (isImage(m.attachment_name) ? (
                      <ChatImage stored={m.attachment} name={m.attachment_name || "image"} />
                    ) : (
                      <button
                        onClick={() =>
                          downloadAttachment(attFrom(m.attachment_name || "file", m.attachment)).then(
                            (r) => !r.ok && flash("다운로드 실패: " + (r.error || "")),
                          )
                        }
                        style={{ display: "flex", alignItems: "center", gap: 10, maxWidth: "100%", padding: "11px 14px", borderRadius: 14, cursor: "pointer", textAlign: "left", background: "#fff", border: "1px solid rgba(12,15,13,0.12)", color: "#0C0F0D" }}
                      >
                        <span style={{ fontSize: 20 }}>📎</span>
                        <span style={{ minWidth: 0 }}>
                          <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.attachment_name}</span>
                          <span style={{ display: "block", fontSize: 11.5, color: "#84908A", marginTop: 1 }}>눌러서 내려받기</span>
                        </span>
                      </button>
                    ))}
                  {m.body && (
                    <div
                      style={{
                        marginTop: m.attachment ? 6 : 0,
                        padding: "11px 15px",
                        fontSize: 14,
                        lineHeight: 1.5,
                        borderRadius: 16,
                        wordBreak: "break-word",
                        whiteSpace: "pre-wrap",
                        ...(m.me
                          ? { background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", borderBottomRightRadius: 4 }
                          : { background: "#fff", color: "#0C0F0D", border: "1px solid rgba(12,15,13,0.08)", borderBottomLeftRadius: 4 }),
                      }}
                    >
                      {m.body}
                    </div>
                  )}
                  <div style={{ fontSize: 10.5, color: "#9AA29C", marginTop: 4, textAlign: m.me ? "right" : "left" }}>
                    {m.me && receipt(m) && (
                      <span style={{ marginRight: 6, fontWeight: 700, color: receipt(m) === "읽음" ? "#9AA29C" : "#E0A100" }}>
                        {receipt(m)}
                      </span>
                    )}
                    {m.created_at}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div style={{ padding: "14px 18px", borderTop: "1px solid rgba(12,15,13,0.08)", display: "flex", alignItems: "flex-end", gap: 10 }}>
          <input ref={fileRef} type="file" hidden onChange={pickFile} />
          <button
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            title="사진·파일 첨부"
            aria-label="사진·파일 첨부"
            style={{ width: 44, height: 44, flexShrink: 0, border: "1.5px solid rgba(12,15,13,0.12)", borderRadius: "50%", background: "#fff", fontSize: 18, cursor: uploading ? "default" : "pointer", opacity: uploading ? 0.5 : 1 }}
          >
            {uploading ? "…" : "📎"}
          </button>
          <textarea
            ref={taRef}
            className="fld"
            rows={1}
            enterKeyHint="enter"
            autoComplete="off"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // PC: Enter 전송 · Shift+Enter 줄바꿈 / 모바일: Enter는 줄바꿈, 전송은 버튼으로만
              if (e.key === "Enter" && !e.shiftKey && !isMobile && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            placeholder="메시지를 입력하세요…"
            style={{ flex: 1, minWidth: 0, padding: "12px 15px", border: "1.5px solid rgba(12,15,13,0.12)", borderRadius: 22, fontSize: 14, lineHeight: 1.4, fontFamily: "inherit", resize: "none", maxHeight: 120, display: "block" }}
          />
          <button
            className="pbtn"
            // 버튼을 눌러도 입력창 포커스를 유지해 키보드가 내려가지 않게 함 (연속 입력)
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              send();
              taRef.current?.focus();
            }}
            aria-label="전송"
            style={{ width: 44, height: 44, border: "none", borderRadius: "50%", background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 17, cursor: "pointer", flexShrink: 0 }}
          >
            ➤
          </button>
        </div>
      </div>

      <Modal open={!!creator} onClose={() => setCreator(null)} width={460}>
        {creator && (
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-0.01em" }}>새 대화 시작</h2>
            <div style={{ marginTop: 16, display: "flex", gap: 8 }}>
              {(["dm", "group"] as const).map((mode) => {
                const on = creator.mode === mode;
                return (
                  <button
                    key={mode}
                    onClick={() => setCreator({ ...creator, mode })}
                    style={{
                      flex: 1,
                      padding: "10px 12px",
                      borderRadius: 9,
                      border: `1.5px solid ${on ? "#0E7B4E" : "rgba(12,15,13,0.12)"}`,
                      background: on ? "rgba(14,123,78,0.08)" : "#fff",
                      color: on ? "#0E7B4E" : "#4A4C55",
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {mode === "dm" ? "1:1 대화" : "그룹 채팅"}
                  </button>
                );
              })}
            </div>

            {creator.mode === "group" ? (
              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#4A4C55" }}>대화방 이름</label>
                <input
                  value={creator.name}
                  onChange={(e) => setCreator({ ...creator, name: e.target.value })}
                  placeholder="예: 태국 수출 TF"
                  autoFocus
                  style={{ marginTop: 5, width: "100%", padding: "11px 13px", border: "1.5px solid rgba(12,15,13,0.12)", borderRadius: 9, fontSize: 14 }}
                />
                <label style={{ display: "block", marginTop: 14, fontSize: 12.5, fontWeight: 600, color: "#4A4C55" }}>
                  참여자 <span style={{ color: "#84908A", fontWeight: 500 }}>(선택한 사람만 이 대화방을 볼 수 있습니다)</span>
                </label>
                <label style={{ marginTop: 8, display: "flex", alignItems: "center", gap: 8, fontSize: 13.5, fontWeight: 600, cursor: "pointer" }}>
                  <input type="checkbox" checked={creator.everyone} onChange={(e) => setCreator({ ...creator, everyone: e.target.checked })} />
                  전 직원 공개 대화방
                </label>
                {!creator.everyone && (
                  <div style={{ marginTop: 8, maxHeight: 200, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                    {members
                      .filter((m) => m.email !== myEmail)
                      .map((m) => {
                        const sel = creator.groupEmails.includes(m.email);
                        return (
                          <div
                            key={m.email}
                            onClick={() =>
                              setCreator({
                                ...creator,
                                groupEmails: sel ? creator.groupEmails.filter((x) => x !== m.email) : [...creator.groupEmails, m.email],
                              })
                            }
                            style={{ display: "flex", alignItems: "center", gap: 11, padding: "8px 11px", borderRadius: 10, cursor: "pointer", border: `1.5px solid ${sel ? "#0E7B4E" : "transparent"}`, background: sel ? "rgba(14,123,78,0.06)" : "transparent" }}
                          >
                            <div style={{ width: 30, height: 30, borderRadius: "50%", background: m.avatar_bg, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 12 }}>
                              {m.init || m.name.charAt(0)}
                            </div>
                            <div style={{ flex: 1, fontSize: 13.5, fontWeight: 600 }}>
                              {m.name} <span style={{ fontSize: 11.5, color: "#84908A", fontWeight: 500 }}>{m.dept}</span>
                            </div>
                            {sel && <span style={{ color: "#0E7B4E", fontWeight: 700 }}>✓</span>}
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>
            ) : (
              <div style={{ marginTop: 16 }}>
                <label style={{ fontSize: 12.5, fontWeight: 600, color: "#4A4C55" }}>대화 상대 선택</label>
                <div style={{ marginTop: 8, maxHeight: 260, overflowY: "auto", display: "flex", flexDirection: "column", gap: 4 }}>
                  {members
                    .filter((m) => m.email !== myEmail)
                    .map((m) => {
                      const sel = creator.memberEmail === m.email;
                      return (
                        <div
                          key={m.email}
                          onClick={() => setCreator({ ...creator, memberEmail: m.email })}
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 11,
                            padding: "9px 11px",
                            borderRadius: 10,
                            cursor: "pointer",
                            border: `1.5px solid ${sel ? "#0E7B4E" : "transparent"}`,
                            background: sel ? "rgba(14,123,78,0.06)" : "transparent",
                          }}
                        >
                          <div style={{ width: 34, height: 34, borderRadius: "50%", background: m.avatar_bg, display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", fontWeight: 700, fontSize: 13 }}>
                            {m.init || m.name.charAt(0)}
                          </div>
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 13.5, fontWeight: 600 }}>{m.name}</div>
                            <div style={{ fontSize: 11.5, color: "#84908A" }}>{m.dept}</div>
                          </div>
                          {sel && <span style={{ color: "#0E7B4E", fontWeight: 700 }}>✓</span>}
                        </div>
                      );
                    })}
                  {members.filter((m) => m.email !== myEmail).length === 0 && (
                    <div style={{ padding: 20, textAlign: "center", color: "#9AA29C", fontSize: 13 }}>
                      대화할 직원이 없습니다.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div style={{ marginTop: 22, display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <button
                onClick={() => setCreator(null)}
                className="gbtn"
                style={{ padding: "11px 20px", border: "1px solid rgba(12,15,13,0.14)", borderRadius: 9, background: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                취소
              </button>
              <button
                onClick={createConv}
                className="pbtn"
                style={{ padding: "11px 24px", border: "none", borderRadius: 9, background: "linear-gradient(110deg,#0E7B4E,#46D08A)", color: "#fff", fontSize: 14, fontWeight: 600, cursor: "pointer" }}
              >
                대화방 만들기
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
