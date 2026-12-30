import { sql } from "drizzle-orm";
import {
  boolean, customType, date, doublePrecision, index, integer, jsonb, numeric, pgEnum, pgTable,
  primaryKey, text, timestamp, uniqueIndex, uuid, type AnyPgColumn,
} from "drizzle-orm/pg-core";
import type { Expected, QuestionContent, Rubric } from "@/domain/questions";
import type { PlanData } from "@/domain/plan";
import type { ReviewKey } from "@/domain/book-review";
import type { BookIssue, OutlineChapter, TocEntry } from "@/domain/book-outline";
import type { BlockKind } from "@/domain/book-text";

const id = () => uuid("id").primaryKey().defaultRandom();
const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const createdAt = () => ts("created_at").notNull().defaultNow();
const updatedAt = () => ts("updated_at").notNull().defaultNow().$onUpdate(() => new Date());
const tsvector = customType<{ data: string }>({ dataType: () => "tsvector" });

// ---------- enums ----------
export const roleEnum = pgEnum("user_role", ["super_admin", "admin", "supervisor", "student"]);
export const userStatusEnum = pgEnum("user_status", ["active", "disabled", "blocked"]);
export const activeEnum = pgEnum("active_status", ["active", "disabled"]);
export const assessmentStatusEnum = pgEnum("initial_assessment_status", ["not_started", "in_progress", "completed"]);
export const requestStatusEnum = pgEnum("request_status", ["pending", "approved", "rejected"]);
export const filePurposeEnum = pgEnum("file_purpose", ["chat_attachment", "curriculum_source", "topic_media"]);
export const sourceTypeEnum = pgEnum("source_type", ["official_book", "supplementary", "handout", "sample_questions"]);
export const processingEnum = pgEnum("processing_status", ["queued", "processing", "ready_for_review", "failed", "indexed"]);
export const approvalEnum = pgEnum("approval_status", ["pending", "approved", "rejected"]);
export const providerKindEnum = pgEnum("ai_provider_kind", ["cloudflare", "anthropic", "openai_compatible"]);
export const agentStatusEnum = pgEnum("ai_agent_status", ["active", "disabled"]);
export const promptStatusEnum = pgEnum("prompt_status", ["draft", "published", "archived"]);
export const messageRoleEnum = pgEnum("message_role", ["student", "teacher", "system"]);
export const questionTypeEnum = pgEnum("question_type", [
  "multiple_choice", "fill_blank", "true_false", "short_answer", "descriptive",
  "problem_solving", "translation", "sentence_building", "reading_comprehension",
]);
export const originEnum = pgEnum("content_origin", ["system", "admin", "ai"]);
export const questionStatusEnum = pgEnum("question_status", ["active", "draft", "disabled"]);
export const assessmentKindEnum = pgEnum("assessment_kind", [
  "placement", "practice", "chat_exercise", "session_quiz", "chapter", "weekly", "monthly", "school_mock", "comprehensive",
]);
export const attemptStatusEnum = pgEnum("attempt_status", ["in_progress", "pending_review", "graded"]);
export const gradingStatusEnum = pgEnum("grading_status", ["unanswered", "graded", "pending_review"]);
export const gradedByEnum = pgEnum("graded_by", ["engine", "ai", "human"]);
export const levelEnum = pgEnum("learning_level", ["unknown", "zero", "beginner", "intermediate", "advanced"]);
export const mistakeStatusEnum = pgEnum("correction_status", ["open", "corrected"]);
export const safetyStatusEnum = pgEnum("safety_status", ["open", "reviewed"]);
/** "unchanged" ends a check that found the very file that is already stored */
export const syncJobStatusEnum = pgEnum("sync_job_status", ["pending", "discovering", "downloading", "validating", "extracting", "indexing", "awaiting_review", "approved", "failed", "unchanged"]);
export const syncJobKindEnum = pgEnum("sync_job_kind", ["sync", "import"]);
export const bookStateEnum = pgEnum("book_version_state", ["candidate", "approved", "active", "historical", "rejected"]);
export const outlineStatusEnum = pgEnum("outline_status", ["extracted", "verified"]);

// ---------- organisation & people ----------
export const schools = pgTable("schools", { id: id(), name: text("name").notNull(), createdAt: createdAt() });

export const grades = pgTable("grades", {
  id: id(), number: integer("number").notNull().unique(), title: text("title").notNull(),
});

export const users = pgTable("users", {
  id: id(),
  schoolId: uuid("school_id").references(() => schools.id, { onDelete: "restrict" }),
  username: text("username").notNull(),
  passwordHash: text("password_hash").notNull(),
  fullName: text("full_name").notNull(),
  role: roleEnum("role").notNull(),
  status: userStatusEnum("status").notNull().default("active"),
  mustChangePassword: boolean("must_change_password").notNull().default(true),
  failedLoginCount: integer("failed_login_count").notNull().default(0),
  lockedUntil: ts("locked_until"),
  lastLoginAt: ts("last_login_at"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("users_username_uq").on(sql`lower(${t.username})`), index("users_role_idx").on(t.role)]);

export const classes = pgTable("classes", {
  id: id(),
  schoolId: uuid("school_id").notNull().references(() => schools.id, { onDelete: "restrict" }),
  name: text("name").notNull(),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  academicYear: text("academic_year").notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("classes_name_uq").on(t.schoolId, t.academicYear, t.name)]);

export const students = pgTable("students", {
  id: id(),
  userId: uuid("user_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  studentNumber: text("student_number").notNull().unique(),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  classId: uuid("class_id").references(() => classes.id, { onDelete: "set null" }),
  initialAssessmentStatus: assessmentStatusEnum("initial_assessment_status").notNull().default("not_started"),
}, (t) => [index("students_class_idx").on(t.classId)]);

export const classSupervisors = pgTable("class_supervisors", {
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.classId, t.userId] }), index("class_supervisors_user_idx").on(t.userId)]);

export const sessions = pgTable("sessions", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  ip: text("ip"),
  userAgent: text("user_agent"),
  createdAt: createdAt(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
  expiresAt: ts("expires_at").notNull(),
}, (t) => [index("sessions_user_idx").on(t.userId), index("sessions_expires_idx").on(t.expiresAt)]);

export const passwordResetRequests = pgTable("password_reset_requests", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: requestStatusEnum("status").notNull().default("pending"),
  createdAt: createdAt(),
  resolvedAt: ts("resolved_at"),
  resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [uniqueIndex("reset_pending_uq").on(t.userId).where(sql`${t.status} = 'pending'`)]);

// ---------- curriculum ----------
export const subjects = pgTable("subjects", {
  id: id(),
  code: text("code").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  /** BCP-47 tag of the language being taught; drives fonts, direction and speech. */
  contentLang: text("content_lang").notNull().default("fa"),
  color: text("color").notNull().default("blue"),
  sequence: integer("sequence").notNull().default(0),
  status: activeEnum("status").notNull().default("active"),
});

export const curriculumChapters = pgTable("curriculum_chapters", {
  id: id(),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  chapterNumber: integer("chapter_number").notNull(),
  title: text("title").notNull(),
  /** true once a manager has compared the outline with the printed official book */
  outlineVerified: boolean("outline_verified").notNull().default(false),
  /** the textbook version this chapter was taken from; null for the suggested outline of the seed and for chapters typed by hand */
  sourceId: uuid("source_id").references((): AnyPgColumn => curriculumSources.id, { onDelete: "restrict" }),
  pageStart: integer("page_start"),
  pageEnd: integer("page_end"),
}, (t) => [
  uniqueIndex("chapters_uq").on(t.subjectId, t.gradeId, t.chapterNumber).where(sql`${t.sourceId} is null`),
  uniqueIndex("chapters_source_uq").on(t.sourceId, t.chapterNumber).where(sql`${t.sourceId} is not null`),
]);

export const curriculumTopics = pgTable("curriculum_topics", {
  id: id(),
  chapterId: uuid("chapter_id").notNull().references(() => curriculumChapters.id, { onDelete: "restrict" }),
  code: text("code").notNull().unique(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  learningObjectives: jsonb("learning_objectives").$type<string[]>().notNull().default([]),
  sequence: integer("sequence").notNull(),
  status: activeEnum("status").notNull().default("active"),
  pageStart: integer("page_start"),
  pageEnd: integer("page_end"),
}, (t) => [index("topics_chapter_idx").on(t.chapterId, t.sequence)]);

/**
 * "This textbook section continues that earlier topic." Questions, mastery and
 * conversations of the earlier topic stay where they are and are found through
 * this link, so a new outline never erases what a student has done.
 */
export const curriculumTopicLinks = pgTable("curriculum_topic_links", {
  topicId: uuid("topic_id").notNull().references(() => curriculumTopics.id, { onDelete: "cascade" }),
  previousTopicId: uuid("previous_topic_id").notNull().references(() => curriculumTopics.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.topicId, t.previousTopicId] }), index("topic_links_previous_idx").on(t.previousTopicId)]);

export const files = pgTable("files", {
  id: id(),
  /** null for a textbook that a scheduled check downloaded without anyone asking */
  ownerId: uuid("owner_id").references(() => users.id, { onDelete: "cascade" }),
  purpose: filePurposeEnum("purpose").notNull(),
  storageKey: text("storage_key").notNull().unique(),
  originalName: text("original_name").notNull(),
  mimeType: text("mime_type").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  sha256: text("sha256").notNull(),
  createdAt: createdAt(),
}, (t) => [index("files_owner_idx").on(t.ownerId)]);

/** A file being uploaded in parts, because serverless hosts limit the size of one request. */
export const uploads = pgTable("uploads", {
  id: id(),
  ownerId: uuid("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  originalName: text("original_name").notNull(),
  sizeBytes: integer("size_bytes").notNull(),
  partCount: integer("part_count").notNull(),
  received: jsonb("received").$type<number[]>().notNull().default([]),
  createdAt: createdAt(),
});

export type PageMetadata = { pageCount?: number; bookTitle?: string; /** name on the imprint page */ printedTitle?: string; publisher?: string; edition?: string; pageOffset?: number; offsetBasis?: "detected" | "manual" | "assumed" };
export type ReviewChecklist = Partial<Record<ReviewKey, boolean>>;

export const curriculumSources = pgTable("curriculum_sources", {
  id: id(),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "restrict" }),
  title: text("title").notNull(),
  sourceType: sourceTypeEnum("source_type").notNull(),
  pageMetadata: jsonb("page_metadata").$type<PageMetadata>().notNull().default({}),
  processingStatus: processingEnum("processing_status").notNull().default("queued"),
  processingError: text("processing_error"),
  /** refreshed while a file is being read, so a stopped server can be told from a slow one */
  heartbeatAt: ts("heartbeat_at"),
  approvalStatus: approvalEnum("approval_status").notNull().default("pending"),
  uploadedBy: uuid("uploaded_by").references(() => users.id, { onDelete: "set null" }),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
  approvedAt: ts("approved_at"),
  createdAt: createdAt(),
  // ----- identity of an official textbook; one row is one version of one book -----
  academicYear: text("academic_year"),
  bookCode: text("book_code"),
  officialTitle: text("official_title"),
  publisher: text("publisher"),
  edition: text("edition"),
  /** page of the official catalog on which the book was found */
  officialSourceUrl: text("official_source_url"),
  /** address the file really came from, after redirects; null for a file that a manager uploaded */
  actualDownloadUrl: text("actual_download_url"),
  downloadedAt: ts("downloaded_at"),
  lastCheckedAt: ts("last_checked_at"),
  checksumSha256: text("checksum_sha256"),
  /** listed: found in the official catalog. manual_url: official address typed by a manager. uploaded: file handed in by a manager */
  publicationStatus: text("publication_status"),
  sourceVersion: integer("source_version"),
  syncStatus: syncJobStatusEnum("sync_status"),
  lastSyncError: text("last_sync_error"),
  /** validators of the download, so that an unchanged file is not fetched again */
  httpEtag: text("http_etag"),
  httpLastModified: text("http_last_modified"),
  reviewChecklist: jsonb("review_checklist").$type<ReviewChecklist>().notNull().default({}),
}, (t) => [
  index("sources_subject_idx").on(t.subjectId, t.approvalStatus),
  uniqueIndex("sources_version_uq").on(t.subjectId, t.gradeId, t.academicYear, t.sourceVersion).where(sql`${t.sourceVersion} is not null`),
]);

/** Where each textbook version stands. Exactly one can be active per subject, grade and year; the others stay as history. */
export const curriculumSourceVersions = pgTable("curriculum_source_versions", {
  sourceId: uuid("source_id").primaryKey().references(() => curriculumSources.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  academicYear: text("academic_year").notNull(),
  version: integer("version").notNull(),
  state: bookStateEnum("state").notNull().default("candidate"),
  activatedAt: ts("activated_at"),
  activatedBy: uuid("activated_by").references(() => users.id, { onDelete: "set null" }),
  deactivatedAt: ts("deactivated_at"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("book_active_uq").on(t.subjectId, t.gradeId, t.academicYear).where(sql`${t.state} = 'active'`)]);

/** The contents page exactly as it was read, next to the outline built from it. */
export const textbookOutlines = pgTable("textbook_outlines", {
  sourceId: uuid("source_id").primaryKey().references(() => curriculumSources.id, { onDelete: "cascade" }),
  toc: jsonb("toc").$type<TocEntry[]>().notNull().default([]),
  tocPdfPages: jsonb("toc_pdf_pages").$type<number[]>().notNull().default([]),
  chapters: jsonb("chapters").$type<OutlineChapter[]>().notNull().default([]),
  issues: jsonb("issues").$type<BookIssue[]>().notNull().default([]),
  status: outlineStatusEnum("status").notNull().default("extracted"),
  edited: boolean("edited").notNull().default(false),
  verifiedBy: uuid("verified_by").references(() => users.id, { onDelete: "set null" }),
  verifiedAt: ts("verified_at"),
  updatedAt: updatedAt(),
});

export type CatalogDownload = { url: string; label: string };
/** What the official catalog says about a book. Nothing here is guessed: a field that the page does not show stays null. */
export const textbookCatalog = pgTable("textbook_catalog", {
  id: id(),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  academicYear: text("academic_year"),
  level: text("level"),
  bookCode: text("book_code"),
  title: text("title").notNull(),
  publisher: text("publisher"),
  edition: text("edition"),
  /** student_book, workbook or teacher_guide */
  bookKind: text("book_kind").notNull().default("student_book"),
  pageUrl: text("page_url").notNull().unique(),
  downloads: jsonb("downloads").$type<CatalogDownload[]>().notNull().default([]),
  enteredBy: uuid("entered_by").references(() => users.id, { onDelete: "set null" }),
  firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
  lastSeenAt: ts("last_seen_at").notNull().defaultNow(),
}, (t) => [index("catalog_book_idx").on(t.gradeId, t.subjectId, t.academicYear)]);

/** Hosts that the official catalog itself sent us to. A download from one needs a manager's approval first. */
export const officialDownloadHosts = pgTable("official_download_hosts", {
  host: text("host").primaryKey(),
  seenOn: text("seen_on").notNull(),
  firstSeenAt: ts("first_seen_at").notNull().defaultNow(),
  approvedAt: ts("approved_at"),
  approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
});

export type JobProgress = { done?: number; total?: number; note?: string };
/** Durable work: the state is in this row, so any server can go on where another one stopped. */
export const curriculumSyncJobs = pgTable("curriculum_sync_jobs", {
  id: id(),
  kind: syncJobKindEnum("kind").notNull(),
  status: syncJobStatusEnum("status").notNull().default("pending"),
  academicYear: text("academic_year").notNull(),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "restrict" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  sourceId: uuid("source_id").references(() => curriculumSources.id, { onDelete: "cascade" }),
  catalogId: uuid("catalog_id").references(() => textbookCatalog.id, { onDelete: "set null" }),
  /** set when a manager chose or typed the address; otherwise filled in by discovery */
  downloadUrl: text("download_url"),
  /** admin, schedule or upload */
  trigger: text("trigger").notNull(),
  requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
  attempts: integer("attempts").notNull().default(0),
  nextRunAt: ts("next_run_at").notNull().defaultNow(),
  lockedBy: text("locked_by"),
  leaseUntil: ts("lease_until"),
  heartbeatAt: ts("heartbeat_at"),
  progress: jsonb("progress").$type<JobProgress>().notNull().default({}),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  /** the stage in which it failed, so that "try again" goes on from there */
  failedStage: syncJobStatusEnum("failed_stage"),
  createdAt: createdAt(),
  finishedAt: ts("finished_at"),
}, (t) => [
  index("sync_jobs_due_idx").on(t.status, t.nextRunAt),
  uniqueIndex("sync_jobs_open_uq").on(t.subjectId, t.gradeId, t.academicYear).where(sql`${t.status} in ('pending','discovering','downloading','validating','extracting','indexing')`),
]);

export const curriculumSyncLogs = pgTable("curriculum_sync_logs", {
  id: id(),
  jobId: uuid("job_id").notNull().references(() => curriculumSyncJobs.id, { onDelete: "cascade" }),
  level: text("level").notNull().default("info"),
  stage: syncJobStatusEnum("stage").notNull(),
  code: text("code").notNull(),
  message: text("message").notNull(),
  detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: createdAt(),
}, (t) => [index("sync_logs_job_idx").on(t.jobId, t.createdAt)]);

/** Real questions of an approved book with an answer that a person has checked. Kept in the database only, never in the repository. */
export const textbookQuestions = pgTable("textbook_questions", {
  id: id(),
  sourceId: uuid("source_id").notNull().references(() => curriculumSources.id, { onDelete: "cascade" }),
  page: integer("page").notNull(),
  question: text("question").notNull(),
  answer: text("answer").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  /** result of the last run against the real teacher */
  lastRunAt: ts("last_run_at"),
  lastReply: text("last_reply"),
  lastChecks: jsonb("last_checks").$type<{ grounded: boolean; pageCorrect: boolean; answerFound: boolean | null; pageClaimsRemoved: number } | null>(),
  /** the educator's own judgement of that reply */
  humanVerdict: text("human_verdict"),
  humanNote: text("human_note").notNull().default(""),
}, (t) => [index("textbook_questions_idx").on(t.sourceId, t.page)]);

export const sourcePages = pgTable("source_pages", {
  id: id(),
  sourceId: uuid("source_id").notNull().references(() => curriculumSources.id, { onDelete: "cascade" }),
  pageNumber: integer("page_number").notNull(),
  text: text("text").notNull().default(""),
  extraction: text("extraction").notNull().default("text"),
  chapterId: uuid("chapter_id").references(() => curriculumChapters.id, { onDelete: "set null" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  edited: boolean("edited").notNull().default(false),
  /** position in the file; `pageNumber` is the number printed on the page */
  pdfPage: integer("pdf_page"),
  /** 0 to 100 from local OCR; null when the reader reports none */
  confidence: doublePrecision("confidence"),
  /** ok, needs_review, reviewed or no_text (a person confirmed that the page has nothing to read) */
  review: text("review").notNull().default("ok"),
  issues: jsonb("issues").$type<string[]>().notNull().default([]),
  ocrAttempts: integer("ocr_attempts").notNull().default(0),
  ocrError: text("ocr_error"),
}, (t) => [uniqueIndex("source_pages_uq").on(t.sourceId, t.pageNumber)]);

/** The pgvector column `embedding` is added by a conditional migration, so it is not declared here. */
export const sourceChunks = pgTable("source_chunks", {
  id: id(),
  sourceId: uuid("source_id").notNull().references(() => curriculumSources.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  chapterId: uuid("chapter_id").references(() => curriculumChapters.id, { onDelete: "set null" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  pageStart: integer("page_start").notNull(),
  pageEnd: integer("page_end").notNull(),
  chunkIndex: integer("chunk_index").notNull(),
  content: text("content").notNull(),
  kind: text("kind").$type<BlockKind>().notNull().default("text"),
  contentNorm: text("content_norm").notNull(),
  tsv: tsvector("tsv").generatedAlwaysAs(sql`to_tsvector('simple', content_norm)`),
  embeddingModel: text("embedding_model"),
}, (t) => [index("chunks_tsv_idx").using("gin", t.tsv), index("chunks_subject_idx").on(t.subjectId, t.chapterId), uniqueIndex("chunks_uq").on(t.sourceId, t.chunkIndex)]);

export const topicMedia = pgTable("topic_media", {
  id: id(),
  topicId: uuid("topic_id").notNull().references(() => curriculumTopics.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "cascade" }),
  caption: text("caption").notNull(),
  createdAt: createdAt(),
}, (t) => [index("topic_media_idx").on(t.topicId)]);

// ---------- AI providers, agents ----------
export const aiProviders = pgTable("ai_providers", {
  id: id(),
  name: text("name").notNull().unique(),
  kind: providerKindEnum("kind").notNull(),
  /** null for Cloudflare: its address, account and token come only from server environment variables */
  baseUrl: text("base_url"),
  apiKeyCiphertext: text("api_key_ciphertext"),
  apiKeyLast4: text("api_key_last4"),
  status: activeEnum("status").notNull().default("active"),
  lastTestAt: ts("last_test_at"),
  lastTestOk: boolean("last_test_ok"),
  lastTestError: text("last_test_error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const aiModels = pgTable("ai_models", {
  id: id(),
  providerId: uuid("provider_id").notNull().references(() => aiProviders.id, { onDelete: "cascade" }),
  modelName: text("model_name").notNull(),
  /** USD per million tokens, typed in by the manager from the provider's own price list */
  inputPrice: numeric("input_price", { precision: 12, scale: 4 }),
  outputPrice: numeric("output_price", { precision: 12, scale: 4 }),
  /** Cloudflare neurons per million tokens, from its public price page */
  inputNeurons: numeric("input_neurons", { precision: 12, scale: 2 }),
  outputNeurons: numeric("output_neurons", { precision: 12, scale: 2 }),
  supportsImages: boolean("supports_images").notNull().default(true),
}, (t) => [uniqueIndex("ai_models_uq").on(t.providerId, t.modelName)]);

/** Equals the first spec's "Teachers" table. */
export const aiAgents = pgTable("ai_agents", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  avatar: text("avatar").notNull().default("spark"),
  color: text("color").notNull().default("blue"),
  status: agentStatusEnum("status").notNull().default("active"),
  deletedAt: ts("deleted_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const aiAgentSubjects = pgTable("ai_agent_subjects", {
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  gradeId: uuid("grade_id").notNull().references(() => grades.id, { onDelete: "cascade" }),
  isPrimary: boolean("is_primary").notNull().default(false),
}, (t) => [
  primaryKey({ columns: [t.agentId, t.subjectId, t.gradeId] }),
  uniqueIndex("agent_primary_uq").on(t.subjectId, t.gradeId).where(sql`${t.isPrimary}`),
]);

export const aiAgentConfigs = pgTable("ai_agent_configs", {
  agentId: uuid("agent_id").primaryKey().references(() => aiAgents.id, { onDelete: "cascade" }),
  providerId: uuid("provider_id").references(() => aiProviders.id, { onDelete: "set null" }),
  modelName: text("model_name"),
  lightModelName: text("light_model_name"),
  strongModelName: text("strong_model_name"),
  /** null means: do not send the parameter (some models reject it) */
  temperature: doublePrecision("temperature"),
  maxOutputTokens: integer("max_output_tokens").notNull().default(1500),
  /** hidden reasoning improves hard answers but its tokens count against the daily allowance */
  reasoning: boolean("reasoning").notNull().default(false),
  capabilities: jsonb("capabilities").$type<string[]>().notNull().default([]),
  useAllSources: boolean("use_all_sources").notNull().default(true),
  dailyMessageLimit: integer("daily_message_limit"),
  dailyTokenLimit: integer("daily_token_limit"),
  monthlyCostLimit: numeric("monthly_cost_limit", { precision: 12, scale: 4 }),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

export const aiAgentSources = pgTable("ai_agent_sources", {
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  sourceId: uuid("source_id").notNull().references(() => curriculumSources.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.agentId, t.sourceId] })]);

export const aiAgentPromptVersions = pgTable("ai_agent_prompt_versions", {
  id: id(),
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  version: integer("version").notNull(),
  systemPrompt: text("system_prompt").notNull(),
  learningRules: jsonb("learning_rules").$type<string[]>().notNull().default([]),
  changeNote: text("change_note").notNull().default(""),
  status: promptStatusEnum("status").notNull().default("draft"),
  restoredFrom: integer("restored_from"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
  publishedAt: ts("published_at"),
  publishedBy: uuid("published_by").references(() => users.id, { onDelete: "set null" }),
}, (t) => [
  uniqueIndex("prompt_versions_uq").on(t.agentId, t.version),
  uniqueIndex("prompt_published_uq").on(t.agentId).where(sql`${t.status} = 'published'`),
]);

export const aiAgentTestRuns = pgTable("ai_agent_test_runs", {
  id: id(),
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  promptVersionId: uuid("prompt_version_id").references(() => aiAgentPromptVersions.id, { onDelete: "set null" }),
  promptVersion: integer("prompt_version").notNull(),
  runGroup: uuid("run_group").notNull(),
  provider: text("provider"),
  model: text("model"),
  inputMessage: text("input_message").notNull(),
  response: text("response"),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  latencyMs: integer("latency_ms"),
  status: text("status").notNull(),
  error: text("error"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("test_runs_agent_idx").on(t.agentId, t.createdAt)]);

// ---------- conversations ----------
export const conversations = pgTable("conversations", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "restrict" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  mode: text("mode").notNull(),
  title: text("title").notNull(),
  /** set while a reply is streaming; prevents two replies at once in one class */
  busyUntil: ts("busy_until"),
  /** number of messages already folded into the learning memory */
  memorizedCount: integer("memorized_count").notNull().default(0),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("conversations_student_idx").on(t.studentId, t.subjectId, t.updatedAt)]);

export type SourceRef = { n: number; sourceId: string; title: string; official: boolean; chapter: string | null; pageStart: number; pageEnd: number; section?: string | null; kind?: BlockKind; academicYear?: string | null };
/** book: cites the active textbook. supplement: only extra material. offered: passages were given but not cited. none: nothing approved matched. no_book: no textbook is active */
export type Grounding = "book" | "supplement" | "offered" | "none" | "no_book";
export type MessageMeta = {
  sources?: SourceRef[]; exerciseIds?: string[]; mediaIds?: string[]; mode?: string; partial?: boolean; error?: string;
  safety?: string; cached?: boolean; model?: string; promptVersion?: number; kind?: "exercise_result" | "opening"; redacted?: boolean;
  grounding?: Grounding; removedPageClaims?: number; mathNotes?: string[];
};

export const messages = pgTable("messages", {
  id: id(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  role: messageRoleEnum("role").notNull(),
  content: text("content").notNull(),
  metadata: jsonb("metadata").$type<MessageMeta>().notNull().default({}),
  clientMessageId: text("client_message_id"),
  createdAt: createdAt(),
}, (t) => [index("messages_conversation_idx").on(t.conversationId, t.createdAt), uniqueIndex("messages_client_uq").on(t.conversationId, t.clientMessageId)]);

export const messageAttachments = pgTable("message_attachments", {
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  fileId: uuid("file_id").notNull().references(() => files.id, { onDelete: "cascade" }),
}, (t) => [primaryKey({ columns: [t.messageId, t.fileId] })]);

// ---------- learning memory ----------
export const learningProfiles = pgTable("learning_profiles", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  initialLevel: levelEnum("initial_level").notNull().default("unknown"),
  currentLevel: levelEnum("current_level").notNull().default("unknown"),
  startTopicId: uuid("start_topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  lastTopicId: uuid("last_topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  learningSummary: text("learning_summary").notNull().default(""),
  nextSessionPlan: text("next_session_plan").notNull().default(""),
  /** last textbook page that was taught in the last topic */
  lastPage: integer("last_page"),
  placementCompletedAt: ts("placement_completed_at"),
  updatedAt: updatedAt(),
}, (t) => [uniqueIndex("profiles_uq").on(t.studentId, t.subjectId)]);

export const topicMastery = pgTable("topic_mastery", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  topicId: uuid("topic_id").notNull().references(() => curriculumTopics.id, { onDelete: "cascade" }),
  masteryScore: doublePrecision("mastery_score").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  taughtAt: ts("taught_at"),
  lastAssessedAt: ts("last_assessed_at"),
  reviewStage: integer("review_stage").notNull().default(0),
  nextReviewAt: ts("next_review_at"),
}, (t) => [uniqueIndex("mastery_uq").on(t.studentId, t.topicId), index("mastery_review_idx").on(t.studentId, t.nextReviewAt)]);

export const masterySnapshots = pgTable("mastery_snapshots", {
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  day: date("day", { mode: "string" }).notNull(),
  progress: doublePrecision("progress").notNull(),
  mastery: doublePrecision("mastery").notNull(),
}, (t) => [primaryKey({ columns: [t.studentId, t.subjectId, t.day] })]);

export const mistakeRecords = pgTable("mistake_records", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  mistakeType: text("mistake_type").notNull(),
  description: text("description").notNull(),
  occurrences: integer("occurrences").notNull().default(1),
  correctionStatus: mistakeStatusEnum("correction_status").notNull().default("open"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index("mistakes_student_idx").on(t.studentId, t.subjectId, t.correctionStatus)]);

export const learningPlans = pgTable("learning_plans", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  weekStart: date("week_start", { mode: "string" }).notNull(),
  planData: jsonb("plan_data").$type<PlanData>().notNull(),
  status: text("status").notNull().default("active"),
  createdAt: createdAt(),
}, (t) => [uniqueIndex("plans_active_uq").on(t.studentId, t.subjectId, t.weekStart).where(sql`${t.status} = 'active'`)]);

export const studentAchievements = pgTable("student_achievements", {
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  earnedAt: ts("earned_at").notNull().defaultNow(),
}, (t) => [primaryKey({ columns: [t.studentId, t.code] })]);

// ---------- assessment ----------
export const questions = pgTable("questions", {
  id: id(),
  externalKey: text("external_key").unique(),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  topicId: uuid("topic_id").notNull().references(() => curriculumTopics.id, { onDelete: "restrict" }),
  type: questionTypeEnum("type").notNull(),
  difficulty: integer("difficulty").notNull(),
  content: jsonb("content").$type<QuestionContent>().notNull(),
  expected: jsonb("expected").$type<Expected>().notNull(),
  rubric: jsonb("rubric").$type<Rubric | null>(),
  hint: text("hint").notNull().default(""),
  explanation: text("explanation").notNull().default(""),
  origin: originEnum("origin").notNull(),
  status: questionStatusEnum("status").notNull().default("active"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("questions_pick_idx").on(t.topicId, t.status, t.difficulty)]);

export const assignments = pgTable("assignments", {
  id: id(),
  classId: uuid("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "cascade" }),
  kind: assessmentKindEnum("kind").notNull(),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "cascade" }),
  chapterId: uuid("chapter_id").references(() => curriculumChapters.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  questionCount: integer("question_count").notNull(),
  dueAt: ts("due_at"),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("assignments_class_idx").on(t.classId)]);

export const assessments = pgTable("assessments", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  subjectId: uuid("subject_id").notNull().references(() => subjects.id, { onDelete: "restrict" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  chapterId: uuid("chapter_id").references(() => curriculumChapters.id, { onDelete: "set null" }),
  assignmentId: uuid("assignment_id").references(() => assignments.id, { onDelete: "set null" }),
  kind: assessmentKindEnum("kind").notNull(),
  title: text("title").notNull(),
  difficulty: integer("difficulty"),
  totalScore: doublePrecision("total_score").notNull(),
  createdAt: createdAt(),
}, (t) => [index("assessments_student_idx").on(t.studentId, t.subjectId)]);

export const assessmentQuestions = pgTable("assessment_questions", {
  id: id(),
  assessmentId: uuid("assessment_id").notNull().references(() => assessments.id, { onDelete: "cascade" }),
  bankQuestionId: uuid("bank_question_id").references(() => questions.id, { onDelete: "set null" }),
  topicId: uuid("topic_id").references(() => curriculumTopics.id, { onDelete: "set null" }),
  sequence: integer("sequence").notNull(),
  questionType: questionTypeEnum("question_type").notNull(),
  difficulty: integer("difficulty").notNull().default(2),
  questionContent: jsonb("question_content").$type<QuestionContent>().notNull(),
  expectedAnswer: jsonb("expected_answer").$type<Expected>().notNull(),
  gradingRubric: jsonb("grading_rubric").$type<Rubric | null>(),
  hint: text("hint").notNull().default(""),
  explanation: text("explanation").notNull().default(""),
  score: doublePrecision("score").notNull().default(1),
}, (t) => [uniqueIndex("aq_seq_uq").on(t.assessmentId, t.sequence)]);

export type AttemptReport = { byTopic: { topicId: string; title: string; percent: number }[]; note?: string };

export const assessmentAttempts = pgTable("assessment_attempts", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  assessmentId: uuid("assessment_id").notNull().references(() => assessments.id, { onDelete: "cascade" }),
  status: attemptStatusEnum("status").notNull().default("in_progress"),
  score: doublePrecision("score"),
  report: jsonb("report").$type<AttemptReport>(),
  startedAt: ts("started_at").notNull().defaultNow(),
  completedAt: ts("completed_at"),
}, (t) => [index("attempts_student_idx").on(t.studentId, t.status), uniqueIndex("attempts_assessment_uq").on(t.assessmentId)]);

export type AnswerDetail = { criteria?: { title: string; earned: number; max: number; reason: string }[]; mistakeType?: string; confidence?: number; objection?: string; reviewNote?: string };

export const assessmentAnswers = pgTable("assessment_answers", {
  id: id(),
  attemptId: uuid("attempt_id").notNull().references(() => assessmentAttempts.id, { onDelete: "cascade" }),
  questionId: uuid("question_id").notNull().references(() => assessmentQuestions.id, { onDelete: "cascade" }),
  studentAnswer: text("student_answer").notNull(),
  tries: integer("tries").notNull().default(1),
  score: doublePrecision("score"),
  feedback: text("feedback").notNull().default(""),
  detail: jsonb("detail").$type<AnswerDetail>().notNull().default({}),
  gradingStatus: gradingStatusEnum("grading_status").notNull().default("unanswered"),
  gradedBy: gradedByEnum("graded_by"),
  /** true once this answer has been counted in topic_mastery */
  counted: boolean("counted").notNull().default(false),
  answeredAt: ts("answered_at").notNull().defaultNow(),
}, (t) => [uniqueIndex("answers_uq").on(t.attemptId, t.questionId), index("answers_pending_idx").on(t.gradingStatus)]);

// ---------- usage, safety, audit, settings ----------
/** Equals the first spec's "AIUsageLogs" table. */
export const aiAgentUsage = pgTable("ai_agent_usage", {
  id: id(),
  agentId: uuid("agent_id").references(() => aiAgents.id, { onDelete: "set null" }),
  studentId: uuid("student_id").references(() => students.id, { onDelete: "set null" }),
  subjectId: uuid("subject_id").references(() => subjects.id, { onDelete: "set null" }),
  providerId: uuid("provider_id").references(() => aiProviders.id, { onDelete: "set null" }),
  provider: text("provider").notNull(),
  model: text("model").notNull(),
  purpose: text("purpose").notNull(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  /** USD. "provider" when the provider reported it, "price_list" when computed from real token counts */
  cost: numeric("cost", { precision: 14, scale: 6 }),
  costBasis: text("cost_basis"),
  neurons: numeric("neurons", { precision: 14, scale: 4 }),
  /** "provider" when Cloudflare reported it, "rate_table" when computed from real token counts */
  neuronsBasis: text("neurons_basis"),
  requestStatus: text("request_status").notNull(),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  latencyMs: integer("latency_ms"),
  createdAt: createdAt(),
}, (t) => [index("usage_created_idx").on(t.createdAt), index("usage_student_idx").on(t.studentId, t.createdAt), index("usage_agent_idx").on(t.agentId, t.createdAt)]);

/** One row per UTC day: the shared ledger that keeps all app instances inside Cloudflare's free allowance. */
export const aiDailyQuota = pgTable("ai_daily_quota", {
  day: date("day", { mode: "string" }).primaryKey(),
  used: doublePrecision("used").notNull().default(0),
  /** upper bounds of requests in flight, and of requests whose real usage was never reported */
  reserved: doublePrecision("reserved").notNull().default(0),
  requests: integer("requests").notNull().default(0),
  exhaustedAt: ts("exhausted_at"),
  /** whole-account figure from Cloudflare analytics, when that token is configured */
  accountNeurons: doublePrecision("account_neurons"),
  accountCheckedAt: ts("account_checked_at"),
});

/** Request queue in Postgres, so it also works when every request runs on a different serverless instance. */
export const aiQueue = pgTable("ai_queue", {
  id: id(),
  priority: integer("priority").notNull(),
  running: boolean("running").notNull().default(false),
  leaseUntil: ts("lease_until").notNull(),
  createdAt: createdAt(),
}, (t) => [index("ai_queue_idx").on(t.running, t.priority, t.createdAt)]);

export const aiResponseCache = pgTable("ai_response_cache", {
  key: text("key").primaryKey(),
  agentId: uuid("agent_id").notNull().references(() => aiAgents.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  metadata: jsonb("metadata").$type<MessageMeta>().notNull().default({}),
  hits: integer("hits").notNull().default(0),
  createdAt: createdAt(),
});

export const safetyEvents = pgTable("safety_events", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  conversationId: uuid("conversation_id").references(() => conversations.id, { onDelete: "cascade" }),
  messageId: uuid("message_id").references(() => messages.id, { onDelete: "set null" }),
  category: text("category").notNull(),
  detectedBy: text("detected_by").notNull(),
  status: safetyStatusEnum("status").notNull().default("open"),
  note: text("note").notNull().default(""),
  reviewedBy: uuid("reviewed_by").references(() => users.id, { onDelete: "set null" }),
  reviewedAt: ts("reviewed_at"),
  createdAt: createdAt(),
}, (t) => [index("safety_status_idx").on(t.status, t.createdAt)]);

export const auditLogs = pgTable("audit_logs", {
  id: id(),
  actorId: uuid("actor_id").references(() => users.id, { onDelete: "set null" }),
  action: text("action").notNull(),
  resourceType: text("resource_type").notNull(),
  resourceId: text("resource_id"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
  ip: text("ip"),
  createdAt: createdAt(),
}, (t) => [index("audit_created_idx").on(t.createdAt), index("audit_action_idx").on(t.action)]);

export const reportNarratives = pgTable("report_narratives", {
  id: id(),
  studentId: uuid("student_id").notNull().references(() => students.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  dataSnapshot: jsonb("data_snapshot").$type<unknown>().notNull(),
  model: text("model").notNull(),
  createdAt: createdAt(),
}, (t) => [index("narratives_student_idx").on(t.studentId, t.createdAt)]);

export const appSettings = pgTable("app_settings", {
  key: text("key").primaryKey(), value: jsonb("value").$type<unknown>().notNull(), updatedAt: updatedAt(),
});

export const rateLimits = pgTable("rate_limits", {
  key: text("key").notNull(),
  windowStart: ts("window_start").notNull(),
  count: integer("count").notNull(),
}, (t) => [primaryKey({ columns: [t.key, t.windowStart] })]);
