-- ============================================================================
-- LJ-BIO — update 26: 대화방 안 읽음 표시 + 사진·파일 첨부
-- ============================================================================

-- 계정별·대화방별 마지막으로 읽은 시각
create table if not exists public.conversation_reads (
  profile_id      uuid not null references public.profiles (id) on delete cascade,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (profile_id, conversation_id)
);
alter table public.conversation_reads enable row level security;
drop policy if exists conv_reads_own on public.conversation_reads;
create policy conv_reads_own on public.conversation_reads for all to authenticated
  using (profile_id = public.my_profile_id())
  with check (profile_id = public.my_profile_id());

-- 메시지 첨부 (Storage 'documents' 버킷의 chat/ 경로 + 원본 파일명)
alter table public.messages add column if not exists attachment text;
alter table public.messages add column if not exists attachment_name text not null default '';

-- 읽음 표시: 같은 대화방 참여자는 서로의 읽은 시각을 볼 수 있음 (기록·수정은 본인 것만)
drop policy if exists conv_reads_own on public.conversation_reads;
drop policy if exists conv_reads_select on public.conversation_reads;
create policy conv_reads_select on public.conversation_reads for select to authenticated
  using (public.can_see_conversation(conversation_id));
drop policy if exists conv_reads_insert on public.conversation_reads;
create policy conv_reads_insert on public.conversation_reads for insert to authenticated
  with check (profile_id = public.my_profile_id() and public.can_see_conversation(conversation_id));
drop policy if exists conv_reads_update on public.conversation_reads;
create policy conv_reads_update on public.conversation_reads for update to authenticated
  using (profile_id = public.my_profile_id())
  with check (profile_id = public.my_profile_id());
