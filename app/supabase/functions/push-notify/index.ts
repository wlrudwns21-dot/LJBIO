// Supabase Edge Function: push-notify
// DB 트리거(0024_push.sql)가 새 프로젝트·결재·메시지·공지·일정이 생길 때 호출합니다.
// 받을 직원을 정해, 그 직원이 '알림 켜기'로 등록한 기기(push_subscriptions)에 웹 푸시를 보냅니다.
//
// - 인증: DB 트리거만 아는 x-hook-secret 헤더 (verify_jwt = false)
// - 키: VAPID 개인키·훅 비밀값은 Supabase Vault에 보관, push_secrets() RPC로 읽음 (service_role 전용)
// Deploy: supabase functions deploy push-notify --no-verify-jwt

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import webpush from "npm:web-push@3.6.7";

const VAPID_PUBLIC =
  "BMvux3165I0qkiMrlcnlZg7Oh0eK3U3UtDfE_gJnnRy52WnsFbhWoJeCCoAY3iZAPch54oIMLTCkoLBIhpkFwqU";
const CONTACT = "mailto:kyungjun.ji@bio-lj.com";

type Profile = { id: string; user_id: string | null; name: string; email: string };
type Step = { name?: string; email?: string; status?: string };
type Note = { title: string; body: string; section: string; tag: string };

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const cut = (s: unknown, n = 90) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n) + "…" : t;
};
const same = (s: Step | undefined, p: Profile) =>
  !!s &&
  ((!!s.email && !!p.email && s.email.toLowerCase() === p.email.toLowerCase()) ||
    (!!s.name && s.name === p.name));
const curStep = (rec: any): Step | undefined =>
  rec?.status === "pending"
    ? ((rec.approval_line as Step[] | null) || []).find((s) => s.status === "pending")
    : undefined;

Deno.serve(async (req) => {
  try {
    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    const { data: sec, error: secErr } = await admin.rpc("push_secrets");
    if (secErr || !sec?.vapid_private) return json({ error: "secrets unavailable" }, 500);
    if (req.headers.get("x-hook-secret") !== sec.hook_secret) return json({ error: "forbidden" }, 403);

    const { table, op, record: r, old } = await req.json();
    const { data: profs } = await admin
      .from("profiles")
      .select("id,user_id,name,email")
      .eq("status", "approved");
    const all = (profs || []) as Profile[];
    const except = (pred: (p: Profile) => boolean) => all.filter((p) => !pred(p));

    // 누구에게 무엇을 보낼지
    const jobs: { to: Profile[]; note: Note }[] = [];
    if (table === "projects" && op === "INSERT") {
      jobs.push({
        to: except((p) => p.name === r.created_by),
        note: { title: "새 프로젝트", body: cut(r.name), section: "tasks", tag: "project-" + r.id },
      });
    } else if (table === "notices" && op === "INSERT") {
      jobs.push({
        to: except((p) => p.name === r.author),
        note: { title: `새 공지${r.tag ? " · " + r.tag : ""}`, body: cut(r.title), section: "notices", tag: "notice-" + r.id },
      });
    } else if (table === "calendar_events" && op === "INSERT") {
      const when = [r.event_date, r.time].filter(Boolean).join(" ");
      jobs.push({
        to: all,
        note: { title: `새 일정${r.type ? " · " + r.type : ""}`, body: cut(`${r.title}${when ? " (" + when + ")" : ""}`), section: "schedule", tag: "event-" + r.id },
      });
    } else if (table === "messages" && op === "INSERT") {
      const { data: conv } = await admin
        .from("conversations")
        .select("name,is_group,member_ids")
        .eq("id", r.conversation_id)
        .maybeSingle();
      const notMe = (p: Profile) => p.id !== r.sender_id && p.name !== r.author;
      let to: Profile[] = [];
      const ids = (conv?.member_ids as string[] | null) || null;
      if (ids) {
        // 참여자가 지정된 대화방: 참여자에게만
        to = all.filter((p) => ids.includes(p.id) && notMe(p));
      } else if (conv?.is_group) {
        to = all.filter(notMe);
      } else if (conv) {
        // 1:1 대화: 대화 상대(대화방 이름) + 이 대화에 글을 쓴 적 있는 사람
        const { data: prev } = await admin
          .from("messages")
          .select("author")
          .eq("conversation_id", r.conversation_id)
          .limit(200);
        const names = new Set<string>([conv.name, ...((prev || []) as { author: string }[]).map((m) => m.author)]);
        to = all.filter((p) => names.has(p.name) && notMe(p));
      }
      jobs.push({
        to,
        note: {
          title: conv?.is_group ? `${r.author} · ${conv.name}` : String(r.author || "새 메시지"),
          body: cut(r.body) || "새 메시지가 도착했습니다",
          section: "chat",
          tag: "chat-" + r.conversation_id,
        },
      });
    } else if (table === "approvals") {
      // 결재 내 차례: 현재 결재 단계의 승인자가 바뀌었을 때만
      const now = curStep(r);
      const before = op === "UPDATE" ? curStep(old) : undefined;
      const changed = !!now && (!before || before.name !== now.name || before.email !== now.email);
      if (changed) {
        jobs.push({
          to: all.filter((p) => same(now, p)),
          note: { title: "결재 요청 · 내 차례", body: cut(`${r.drafter}: ${r.title}`), section: "approvals", tag: "approval-" + r.id },
        });
      }
      // 결과 통보: 최종 승인·반려 시 상신자에게
      if (op === "UPDATE" && old?.status === "pending" && r.status !== "pending") {
        jobs.push({
          to: all.filter((p) => p.name === r.drafter),
          note: { title: r.status === "approved" ? "결재 승인 완료" : "결재 반려", body: cut(r.title), section: "approvals", tag: "approval-" + r.id },
        });
      }
    }

    const ids = [...new Set(jobs.flatMap((j) => j.to.map((p) => p.id)))];
    if (!ids.length) return json({ sent: 0, reason: "no recipients" });

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("id,profile_id,endpoint,p256dh,auth")
      .in("profile_id", ids);
    if (!subs?.length) return json({ sent: 0, reason: "no subscriptions" });

    webpush.setVapidDetails(CONTACT, VAPID_PUBLIC, sec.vapid_private);
    let sent = 0;
    const dead: string[] = [];
    await Promise.all(
      jobs.flatMap((j) => {
        const pid = new Set(j.to.map((p) => p.id));
        return subs
          .filter((s) => pid.has(s.profile_id))
          .map(async (s) => {
            try {
              await webpush.sendNotification(
                { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
                JSON.stringify(j.note),
                { TTL: 60 * 60 * 24 },
              );
              sent++;
            } catch (e) {
              const code = (e as { statusCode?: number }).statusCode;
              if (code === 404 || code === 410) dead.push(s.id); // 만료된 기기
            }
          });
      }),
    );
    if (dead.length) await admin.from("push_subscriptions").delete().in("id", dead);
    return json({ sent, removed: dead.length });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
