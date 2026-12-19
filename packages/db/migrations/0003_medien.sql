CREATE TABLE "maintenance_runs" (
	"name" text PRIMARY KEY NOT NULL,
	"last_run_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "media_blobs" (
	"user_id" uuid NOT NULL,
	"hash" char(64) NOT NULL,
	"size" bigint NOT NULL,
	"mime" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"unreferenced_since" timestamp with time zone,
	CONSTRAINT "media_blobs_user_id_hash_pk" PRIMARY KEY("user_id","hash"),
	CONSTRAINT "media_blobs_hash_hex" CHECK ("media_blobs"."hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_blobs_size_positive" CHECK ("media_blobs"."size" > 0)
);
--> statement-breakpoint
ALTER TABLE "media_blobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "media_uploads" (
	"user_id" uuid NOT NULL,
	"hash" char(64) NOT NULL,
	"length" bigint NOT NULL,
	"mime" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"busy_until" timestamp with time zone,
	"lease_id" uuid,
	CONSTRAINT "media_uploads_user_id_hash_pk" PRIMARY KEY("user_id","hash"),
	CONSTRAINT "media_uploads_hash_hex" CHECK ("media_uploads"."hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "media_uploads_length_positive" CHECK ("media_uploads"."length" > 0)
);
--> statement-breakpoint
ALTER TABLE "media_uploads" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "media_blobs" ADD CONSTRAINT "media_blobs_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "media_uploads" ADD CONSTRAINT "media_uploads_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "media_blobs_owner" ON "media_blobs" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "media_uploads_owner" ON "media_uploads" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());