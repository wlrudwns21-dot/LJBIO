-- ============================================================================
-- LJ-BIO — update 23: 파일 관리 2차 분류(사업부문별 세부 분류 = 사업계약)
-- 사업 부문(프로젝트)마다 사업계약이 달라, 부문 아래 세부 분류를 두고 파일을 분류.
-- 세부 분류는 관리자 화면(사업 부문 관리)에서 부문별로 추가·관리. 한 번만 실행.
-- ============================================================================

-- 1) 세부 분류 테이블 (부문별)
create table if not exists public.file_subcats (
  id         uuid primary key default gen_random_uuid(),
  seg_id     text not null references public.segments (id) on delete cascade,
  name       text not null,
  sort       int  not null default 0,
  created_at timestamptz not null default now()
);

alter table public.file_subcats enable row level security;
drop policy if exists file_subcats_select on public.file_subcats;
create policy file_subcats_select on public.file_subcats for select using (public.is_approved());
drop policy if exists file_subcats_insert on public.file_subcats;
create policy file_subcats_insert on public.file_subcats for insert to authenticated with check (public.is_approved());
drop policy if exists file_subcats_update on public.file_subcats;
create policy file_subcats_update on public.file_subcats for update using (public.is_approved());
drop policy if exists file_subcats_delete on public.file_subcats;
create policy file_subcats_delete on public.file_subcats for delete using (public.is_approved());

-- 2) 파일에 2차 분류 연결
alter table public.files
  add column if not exists subcat_id uuid references public.file_subcats (id) on delete set null;
