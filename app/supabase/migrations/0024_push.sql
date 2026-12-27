-- ============================================================================
-- LJ-BIO — update 24: 웹 푸시 알림
-- 새 프로젝트 · 결재 내 차례 · 사내 메시지 · 새 공지 · 새 일정이 생기면
-- Edge Function(push-notify)을 호출해 직원 기기로 알림을 보냅니다.
--
-- ※ 비밀값 2개는 이 파일에 넣지 않습니다(저장소 공개). 한 번만 직접 등록:
--   select vault.create_secret('<VAPID 개인키>', 'push_vapid_private');
--   select vault.create_secret('<임의의 긴 문자열>', 'push_hook_secret');
-- ============================================================================

create extension if not exists pg_net;

-- 1) 직원 기기별 푸시 구독 정보
create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text not null default '',
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_profile_idx on public.push_subscriptions (profile_id);

alter table public.push_subscriptions enable row level security;
-- 본인 기기만 등록·조회·삭제 (발송은 service_role 로 수행)
drop policy if exists push_sub_own on public.push_subscriptions;
create policy push_sub_own on public.push_subscriptions for all to authenticated
  using (profile_id in (select id from public.profiles where user_id = auth.uid()))
  with check (profile_id in (select id from public.profiles where user_id = auth.uid()));

-- 2) Edge Function 이 비밀값을 읽는 통로 (service_role 전용)
create or replace function public.push_secrets() returns json
language sql security definer set search_path = '' as $$
  select json_build_object(
    'vapid_private', (select decrypted_secret from vault.decrypted_secrets where name = 'push_vapid_private'),
    'hook_secret',   (select decrypted_secret from vault.decrypted_secrets where name = 'push_hook_secret')
  );
$$;
revoke all on function public.push_secrets() from public, anon, authenticated;
grant execute on function public.push_secrets() to service_role;

-- 3) 변경이 생기면 Edge Function 호출 (실패해도 원래 저장은 막지 않음)
create or replace function public.push_notify_trigger() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  secret text;
begin
  select decrypted_secret into secret from vault.decrypted_secrets where name = 'push_hook_secret';
  if secret is null then return new; end if;
  perform net.http_post(
    url     := 'https://zmdbqfvndyecsqkoqmgm.supabase.co/functions/v1/push-notify',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', secret),
    body    := jsonb_build_object(
      'table', tg_table_name, 'op', tg_op, 'record', to_jsonb(new),
      'old', case when tg_op = 'UPDATE' then to_jsonb(old) else null end)
  );
  return new;
exception when others then
  return new;
end;
$$;

drop trigger if exists push_projects on public.projects;
create trigger push_projects after insert on public.projects
  for each row execute function public.push_notify_trigger();
drop trigger if exists push_notices on public.notices;
create trigger push_notices after insert on public.notices
  for each row execute function public.push_notify_trigger();
drop trigger if exists push_events on public.calendar_events;
create trigger push_events after insert on public.calendar_events
  for each row execute function public.push_notify_trigger();
drop trigger if exists push_messages on public.messages;
create trigger push_messages after insert on public.messages
  for each row execute function public.push_notify_trigger();
drop trigger if exists push_approvals on public.approvals;
create trigger push_approvals after insert or update of approval_line, status on public.approvals
  for each row execute function public.push_notify_trigger();
