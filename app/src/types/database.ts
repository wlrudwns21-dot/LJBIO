// Hand-written row types matching supabase/migrations/0001_schema.sql.
// (You can later replace this with `supabase gen types typescript`.)

export type Role = "staff" | "manager" | "admin";
export type ApprovalStatus = "pending" | "approved" | "rejected";

export interface Profile {
  id: string;
  user_id: string | null;
  name: string;
  email: string;
  dept: string;
  role: Role;
  status: ApprovalStatus;
  init: string | null;
  avatar_bg: string;
  /** 결제(전자결재) 승인 권한 — 마스터 계정이 계정관리에서 지정 */
  can_approve?: boolean;
  /** 대표자(최종 승인자) — 마스터 계정이 계정관리에서 1명 지정 */
  is_ceo?: boolean;
  created_at: string;
}

export interface Segment {
  id: string;
  name: string;
  color: string;
  orders: number;
  revenue: number;
  sort: number;
  created_at: string;
}

/** 재무 거래/장부 (ERP). 사업부문·계정유형별 수익·비용·자산·부채·자본·이익분배 기록. */
export type AcctType = "수익" | "비용" | "자산" | "부채" | "자본" | "분배";
export interface FinAccount {
  id: string;
  acct_type: AcctType;
  name: string;
  seg_id: string | null;
  sort: number;
  created_at: string;
}
export interface FinTxn {
  id: string;
  tx_date: string;
  seg_id: string | null;
  acct_type: AcctType;
  account: string;
  partner: string;
  amount: number;
  memo: string;
  attachment: string | null;
  attachment_name: string;
  is_voucher?: boolean;
  status?: string;
  requester?: string;
  created_by: string;
  created_at: string;
}

export interface Notice {
  id: string;
  tag: string;
  title: string;
  body: string;
  author: string;
  created_at: string;
}

export type StageStatus = "todo" | "doing" | "done";
export type TaskStatus = "todo" | "doing" | "review" | "done";

export interface Task {
  id: string;
  title: string;
  country: string;
  field: string;
  assignee: string;
  priority: "긴급" | "높음" | "보통";
  due: string | null;
  /** 칸반 상태(대기/진행중/검토/완료). 담당자가 직접 지정합니다. */
  status: TaskStatus;
  /** 소속 프로젝트 (없으면 미분류) */
  project_id?: string | null;
  /** 확인사항 / 비고 (주간보고에 표시) */
  note?: string;
  /** 완료 처리된 시각 (DB 트리거가 기록). 2주 지나면 목록에서 자동 숨김 */
  done_at?: string | null;
  created_at: string;
}

export interface TaskStage {
  id: string;
  task_id: string;
  name: string;
  status: StageStatus;
  sort: number;
}

export interface TaskComment {
  id: string;
  stage_id: string;
  author: string;
  init: string | null;
  avatar_bg: string;
  body: string;
  created_at: string;
}

export interface TaskFull extends Task {
  stages: (TaskStage & { comments: TaskComment[] })[];
}

export interface Conversation {
  id: string;
  name: string;
  is_group: boolean;
  role_label: string;
  init: string | null;
  avatar_bg: string;
  members: number;
  sort: number;
  /** 참여자(프로필 id). null이면 전 직원 공개 대화방 */
  member_ids?: string[] | null;
  created_by?: string | null;
  created_at: string;
}

export interface Message {
  id: string;
  conversation_id: string;
  sender_id: string | null;
  author: string;
  init: string | null;
  avatar_bg: string;
  body: string;
  created_at: string;
}

export interface Attachment {
  name: string;
  /** 레거시/데모: base64 data URL. */
  url?: string;
  /** Supabase Storage 경로(현재 방식). */
  path?: string;
}

export interface Mail {
  id: string;
  owner_id: string | null;
  folder: "inbox" | "sent" | "drafts" | "trash";
  from_name: string;
  from_email: string;
  from_init: string | null;
  avatar_bg: string;
  to_addr: string;
  subject: string;
  preview: string;
  body: string;
  unread: boolean;
  starred: boolean;
  attachments: Attachment[];
  sent_at: string;
}

/** 결재선의 한 단계(승인자). 마지막 단계는 항상 대표자입니다. */
export interface ApprovalStep {
  name: string;
  email: string;
  init: string | null;
  avatar_bg: string;
  role_label?: string;
  is_ceo?: boolean;
  status: ApprovalStatus; // pending | approved | rejected
  acted_at?: string | null;
  /** 승인/반려 시 남긴 의견 */
  comment?: string | null;
}

export interface Approval {
  id: string;
  seq: number;
  type: string;
  title: string;
  seg_id: string | null;
  drafter: string;
  drafter_id: string | null;
  d_init: string | null;
  d_bg: string;
  amount: string;
  due: string | null;
  content: string;
  status: ApprovalStatus;
  approver: string | null;
  approved_at: string | null;
  /** 첨부 문서 (파일명 + data URL) */
  attachments?: Attachment[];
  /** 결재선(순서대로 승인 단계). 마지막은 대표자. */
  approval_line?: ApprovalStep[];
  created_at: string;
}

export interface ContractType {
  id: string;
  name: string;
  sort: number;
  /** Uploaded template file (stored as a base64 data URL) + its filename. */
  template_url?: string | null;
  template_name?: string | null;
}

/** 문서 슬롯 값: 없음 · 단일(과거) · 복수(현재) */
export type DocSlotValue = Attachment | Attachment[] | null;

export interface PartnerDocs {
  bizReg: DocSlotValue;
  bankbook: DocSlotValue;
  /** 계약서는 보안상 거래처에서 분리 — 문서관리에서 관리합니다. (과거 데이터 호환용) */
  contract?: DocSlotValue;
}

export interface Partner {
  id: string;
  name: string;
  rep: string;
  biz_no: string;
  biz_type: string;
  biz_item: string;
  address: string;
  phone: string;
  contact_name: string;
  contact_email: string;
  deal_type: "매출" | "매입" | "매입·매출";
  seg_id: string | null;
  contract_type: string;
  memo: string;
  docs: PartnerDocs;
  created_at: string;
}

export interface FileRow {
  id: string;
  name: string;
  ext: string;
  category: string;
  seg_id: string | null;
  /** 2차 분류 (사업 부문별 세부 분류 = 사업계약) */
  subcat_id?: string | null;
  size: string;
  uploader: string;
  /** data URL (다운로드용) 또는 스토리지 경로 */
  storage_path: string | null;
  /** 거래계약 문서의 연결 거래처명 */
  partner?: string;
  /** 일반재무 등 자유 태그 */
  tag?: string;
  /** 보안등급 1(기밀·제한) · 2(관리자) · 3(전체). 기본 3 */
  grade?: number;
  /** 기밀 1급 개별 열람 허용자(이메일 목록) */
  allowed?: string[];
  /** 소속 프로젝트 (없으면 전사 공용) */
  project_id?: string | null;
  created_at: string;
}

/** 파일 관리 2차 분류 — 사업 부문(프로젝트)별 세부 분류(사업계약). 관리자 화면에서 관리. */
export interface FileSubcat {
  id: string;
  seg_id: string;
  name: string;
  sort: number;
  created_at: string;
}

export interface Leave {
  id: string;
  name: string;
  dept: string;
  init: string | null;
  avatar_bg: string;
  type: string;
  range: string;
  days: string;
  status: ApprovalStatus;
  created_at: string;
}

export interface Inquiry {
  id: string;
  name: string;
  company: string;
  email: string;
  phone: string;
  type: string;
  message: string;
  status: "new" | "read" | "replied" | "archived";
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  color: string;
  status: "active" | "done" | "archived";
  created_by: string;
  created_at: string;
}

export interface GiftOrder {
  id: string;
  product: string;
  price: number;
  quantity: number;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  address_detail: string;
  delivery_date: string | null;
  sender_name: string;
  sender_phone: string;
  memo: string;
  status: "new" | "confirmed" | "shipped" | "done" | "canceled";
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  title: string;
  type: string;
  event_date: string | null;
  day: string | null;
  mon: string | null;
  time: string;
  /** 회의 결과(회의록) */
  minutes?: string;
  minutes_author?: string;
  minutes_at?: string | null;
  created_at: string;
}
