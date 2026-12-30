CREATE TYPE "public"."book_version_state" AS ENUM('candidate', 'approved', 'active', 'historical', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."outline_status" AS ENUM('extracted', 'verified');--> statement-breakpoint
CREATE TYPE "public"."sync_job_kind" AS ENUM('sync', 'import');--> statement-breakpoint
CREATE TYPE "public"."sync_job_status" AS ENUM('pending', 'discovering', 'downloading', 'validating', 'extracting', 'indexing', 'awaiting_review', 'approved', 'failed', 'unchanged');--> statement-breakpoint
CREATE TABLE "curriculum_source_versions" (
	"source_id" uuid PRIMARY KEY NOT NULL,
	"subject_id" uuid NOT NULL,
	"grade_id" uuid NOT NULL,
	"academic_year" text NOT NULL,
	"version" integer NOT NULL,
	"state" "book_version_state" DEFAULT 'candidate' NOT NULL,
	"activated_at" timestamp with time zone,
	"activated_by" uuid,
	"deactivated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curriculum_sync_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "sync_job_kind" NOT NULL,
	"status" "sync_job_status" DEFAULT 'pending' NOT NULL,
	"academic_year" text NOT NULL,
	"grade_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"source_id" uuid,
	"catalog_id" uuid,
	"download_url" text,
	"trigger" text NOT NULL,
	"requested_by" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_run_at" timestamp with time zone DEFAULT now() NOT NULL,
	"locked_by" text,
	"lease_until" timestamp with time zone,
	"heartbeat_at" timestamp with time zone,
	"progress" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"error_code" text,
	"error_message" text,
	"failed_stage" "sync_job_status",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "curriculum_sync_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"level" text DEFAULT 'info' NOT NULL,
	"stage" "sync_job_status" NOT NULL,
	"code" text NOT NULL,
	"message" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "curriculum_topic_links" (
	"topic_id" uuid NOT NULL,
	"previous_topic_id" uuid NOT NULL,
	CONSTRAINT "curriculum_topic_links_topic_id_previous_topic_id_pk" PRIMARY KEY("topic_id","previous_topic_id")
);
--> statement-breakpoint
CREATE TABLE "official_download_hosts" (
	"host" text PRIMARY KEY NOT NULL,
	"seen_on" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"approved_at" timestamp with time zone,
	"approved_by" uuid
);
--> statement-breakpoint
CREATE TABLE "textbook_catalog" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grade_id" uuid NOT NULL,
	"subject_id" uuid NOT NULL,
	"academic_year" text,
	"level" text,
	"book_code" text,
	"title" text NOT NULL,
	"publisher" text,
	"edition" text,
	"book_kind" text DEFAULT 'student_book' NOT NULL,
	"page_url" text NOT NULL,
	"downloads" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"entered_by" uuid,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "textbook_catalog_page_url_unique" UNIQUE("page_url")
);
--> statement-breakpoint
CREATE TABLE "textbook_outlines" (
	"source_id" uuid PRIMARY KEY NOT NULL,
	"toc" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"toc_pdf_pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"chapters" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "outline_status" DEFAULT 'extracted' NOT NULL,
	"edited" boolean DEFAULT false NOT NULL,
	"verified_by" uuid,
	"verified_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "textbook_questions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_id" uuid NOT NULL,
	"page" integer NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_run_at" timestamp with time zone,
	"last_reply" text,
	"last_checks" jsonb,
	"human_verdict" text,
	"human_note" text DEFAULT '' NOT NULL
);
--> statement-breakpoint
DROP INDEX "chapters_uq";--> statement-breakpoint
ALTER TABLE "files" ALTER COLUMN "owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "curriculum_chapters" ADD COLUMN "source_id" uuid;--> statement-breakpoint
ALTER TABLE "curriculum_chapters" ADD COLUMN "page_start" integer;--> statement-breakpoint
ALTER TABLE "curriculum_chapters" ADD COLUMN "page_end" integer;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "academic_year" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "book_code" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "official_title" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "publisher" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "edition" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "official_source_url" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "actual_download_url" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "downloaded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "last_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "checksum_sha256" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "publication_status" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "source_version" integer;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "sync_status" "sync_job_status";--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "last_sync_error" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "http_etag" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "http_last_modified" text;--> statement-breakpoint
ALTER TABLE "curriculum_sources" ADD COLUMN "review_checklist" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "curriculum_topics" ADD COLUMN "page_start" integer;--> statement-breakpoint
ALTER TABLE "curriculum_topics" ADD COLUMN "page_end" integer;--> statement-breakpoint
ALTER TABLE "learning_profiles" ADD COLUMN "last_page" integer;--> statement-breakpoint
ALTER TABLE "source_chunks" ADD COLUMN "kind" text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "pdf_page" integer;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "confidence" double precision;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "review" text DEFAULT 'ok' NOT NULL;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "issues" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "ocr_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "source_pages" ADD COLUMN "ocr_error" text;--> statement-breakpoint
ALTER TABLE "curriculum_source_versions" ADD CONSTRAINT "curriculum_source_versions_source_id_curriculum_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."curriculum_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_source_versions" ADD CONSTRAINT "curriculum_source_versions_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_source_versions" ADD CONSTRAINT "curriculum_source_versions_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_source_versions" ADD CONSTRAINT "curriculum_source_versions_activated_by_users_id_fk" FOREIGN KEY ("activated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_jobs" ADD CONSTRAINT "curriculum_sync_jobs_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_jobs" ADD CONSTRAINT "curriculum_sync_jobs_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_jobs" ADD CONSTRAINT "curriculum_sync_jobs_source_id_curriculum_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."curriculum_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_jobs" ADD CONSTRAINT "curriculum_sync_jobs_catalog_id_textbook_catalog_id_fk" FOREIGN KEY ("catalog_id") REFERENCES "public"."textbook_catalog"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_jobs" ADD CONSTRAINT "curriculum_sync_jobs_requested_by_users_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_sync_logs" ADD CONSTRAINT "curriculum_sync_logs_job_id_curriculum_sync_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."curriculum_sync_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_topic_links" ADD CONSTRAINT "curriculum_topic_links_topic_id_curriculum_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."curriculum_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "curriculum_topic_links" ADD CONSTRAINT "curriculum_topic_links_previous_topic_id_curriculum_topics_id_fk" FOREIGN KEY ("previous_topic_id") REFERENCES "public"."curriculum_topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "official_download_hosts" ADD CONSTRAINT "official_download_hosts_approved_by_users_id_fk" FOREIGN KEY ("approved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_catalog" ADD CONSTRAINT "textbook_catalog_grade_id_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."grades"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_catalog" ADD CONSTRAINT "textbook_catalog_subject_id_subjects_id_fk" FOREIGN KEY ("subject_id") REFERENCES "public"."subjects"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_catalog" ADD CONSTRAINT "textbook_catalog_entered_by_users_id_fk" FOREIGN KEY ("entered_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_outlines" ADD CONSTRAINT "textbook_outlines_source_id_curriculum_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."curriculum_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_outlines" ADD CONSTRAINT "textbook_outlines_verified_by_users_id_fk" FOREIGN KEY ("verified_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_questions" ADD CONSTRAINT "textbook_questions_source_id_curriculum_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."curriculum_sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "textbook_questions" ADD CONSTRAINT "textbook_questions_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "book_active_uq" ON "curriculum_source_versions" USING btree ("subject_id","grade_id","academic_year") WHERE "curriculum_source_versions"."state" = 'active';--> statement-breakpoint
CREATE INDEX "sync_jobs_due_idx" ON "curriculum_sync_jobs" USING btree ("status","next_run_at");--> statement-breakpoint
CREATE UNIQUE INDEX "sync_jobs_open_uq" ON "curriculum_sync_jobs" USING btree ("subject_id","grade_id","academic_year") WHERE "curriculum_sync_jobs"."status" in ('pending','discovering','downloading','validating','extracting','indexing');--> statement-breakpoint
CREATE INDEX "sync_logs_job_idx" ON "curriculum_sync_logs" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE INDEX "topic_links_previous_idx" ON "curriculum_topic_links" USING btree ("previous_topic_id");--> statement-breakpoint
CREATE INDEX "catalog_book_idx" ON "textbook_catalog" USING btree ("grade_id","subject_id","academic_year");--> statement-breakpoint
CREATE INDEX "textbook_questions_idx" ON "textbook_questions" USING btree ("source_id","page");--> statement-breakpoint
ALTER TABLE "curriculum_chapters" ADD CONSTRAINT "curriculum_chapters_source_id_curriculum_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."curriculum_sources"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chapters_source_uq" ON "curriculum_chapters" USING btree ("source_id","chapter_number") WHERE "curriculum_chapters"."source_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "sources_version_uq" ON "curriculum_sources" USING btree ("subject_id","grade_id","academic_year","source_version") WHERE "curriculum_sources"."source_version" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "chapters_uq" ON "curriculum_chapters" USING btree ("subject_id","grade_id","chapter_number") WHERE "curriculum_chapters"."source_id" is null;