-- ============================================================================
-- LJ-BIO — update 25
-- (1) 대화방 참여자: 본인이 참여한 대화방·메시지만 조회 가능 (기존에는 전 직원에게 노출)
-- (2) 과제 완료 시각(done_at): 2주 지난 완료 과제 자동 숨김용
-- ============================================================================

-- ---- (1) 대화방 참여자 -----------------------------------------------------
alter table public.conversations add column if not exists member_ids uuid[];  -- null = 전 직원 공개 방
alter table public.conversations add column if not exists created_by uuid;

-- 기존 1:1 대화: 대화방 이름의 직원 + 그 방에 글을 쓴 직원을 참여자로 지정
update public.conversations c set member_ids = (
  select array_agg(distinct pid) from (
    select p.id pid from public.profiles p where p.name = c.name
    union
    select m.sender_id from public.messages m where m.conversation_id = c.id and m.sender_id is not null
    union
    select p2.id from public.messages m2 join public.profiles p2 on p2.name = m2.author where m2.conversation_id = c.id
  ) x
) where c.is_group = false and c.member_ids is null;

create or replace function public.my_profile_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.profiles where user_id = auth.uid() and status = 'approved' limit 1;
$$;
create or replace function public.can_see_conversation(cid uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = cid and (c.member_ids is null or public.my_profile_id() = any (c.member_ids))
  );
$$;

drop policy if exists conversations_select on public.conversations;
create policy conversations_select on public.conversations for select
  using (public.is_approved() and (member_ids is null or public.my_profile_id() = any (member_ids)));
drop policy if exists conversations_insert on public.conversations;
create policy conversations_insert on public.conversations for insert to authenticated
  with check (public.is_approved()
    and (is_group or member_ids is not null)
    and (member_ids is null or public.my_profile_id() = any (member_ids)));
drop policy if exists conversations_update on public.conversations;
create policy conversations_update on public.conversations for update
  using (public.is_approved() and (member_ids is null or public.my_profile_id() = any (member_ids)));
drop policy if exists conversations_delete on public.conversations;
create policy conversations_delete on public.conversations for delete
  using (public.is_approved() and (member_ids is null or public.my_profile_id() = any (member_ids)));

drop policy if exists messages_select on public.messages;
create policy messages_select on public.messages for select
  using (public.is_approved() and public.can_see_conversation(conversation_id));
drop policy if exists messages_insert on public.messages;
create policy messages_insert on public.messages for insert to authenticated
  with check (public.is_approved() and public.can_see_conversation(conversation_id)
    and (sender_id is null or sender_id = public.my_profile_id()));
drop policy if exists messages_update on public.messages;
create policy messages_update on public.messages for update
  using (public.is_approved() and public.can_see_conversation(conversation_id));
drop policy if exists messages_delete on public.messages;
create policy messages_delete on public.messages for delete
  using (public.is_approved() and public.can_see_conversation(conversation_id));

-- ---- (2) 과제 완료 시각 ----------------------------------------------------
alter table public.tasks add column if not exists done_at timestamptz;
-- 기존 완료 과제: 완료 시각 기록이 없어 마감일·등록일 중 늦은 날로 추정
update public.tasks set done_at = greatest(coalesce(due::timestamptz, created_at), created_at)
  where status = 'done' and done_at is null;

create or replace function public.tasks_set_done_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'done' then
    if tg_op = 'INSERT' or old.status is distinct from 'done' or new.done_at is null then
      new.done_at := coalesce(new.done_at, now());
      if tg_op = 'UPDATE' and old.status is distinct from 'done' then new.done_at := now(); end if;
    end if;
  else
    new.done_at := null;
  end if;
  return new;
end;
$$;
drop trigger if exists tasks_done_at on public.tasks;
create trigger tasks_done_at before insert or update on public.tasks
  for each row execute function public.tasks_set_done_at();
