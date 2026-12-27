CREATE TABLE "auth_connector_code" (
	"code_hash" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"redirect_uri" text NOT NULL,
	"scope" text NOT NULL,
	"challenge" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"grant_id" uuid
);
--> statement-breakpoint
CREATE TABLE "auth_connector_grant" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"scope" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "auth_connector_token" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"grant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone,
	CONSTRAINT "auth_connector_token_kind" CHECK ("auth_connector_token"."kind" IN ('access', 'refresh'))
);
--> statement-breakpoint
CREATE TABLE "connector_proposal" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"title" text NOT NULL,
	"payload" jsonb NOT NULL,
	"note_count" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"accepted_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	CONSTRAINT "connector_proposal_user_id_id_pk" PRIMARY KEY("user_id","id"),
	CONSTRAINT "connector_proposal_status_known" CHECK ("connector_proposal"."status" IN ('open', 'accepted', 'rejected'))
);
--> statement-breakpoint
ALTER TABLE "connector_proposal" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "auth_connector_code" ADD CONSTRAINT "auth_connector_code_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_connector_code" ADD CONSTRAINT "auth_connector_code_grant_id_auth_connector_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."auth_connector_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_connector_grant" ADD CONSTRAINT "auth_connector_grant_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "auth_connector_token" ADD CONSTRAINT "auth_connector_token_grant_id_auth_connector_grant_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."auth_connector_grant"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connector_proposal" ADD CONSTRAINT "connector_proposal_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_connector_code_user_id_idx" ON "auth_connector_code" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_connector_grant_user_id_idx" ON "auth_connector_grant" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "auth_connector_token_grant_id_idx" ON "auth_connector_token" USING btree ("grant_id");--> statement-breakpoint
CREATE INDEX "connector_proposal_status" ON "connector_proposal" USING btree ("user_id","status","created_at");--> statement-breakpoint
CREATE POLICY "connector_proposal_owner" ON "connector_proposal" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());--> statement-breakpoint
-- Custom part (ADR 0026): decided proposals of all users disappear after `days`. Runs as owner
-- because row level security hides other users' rows from kartei_app.
CREATE FUNCTION connector_purge_decided(days integer) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  purged bigint;
BEGIN
  IF days IS NULL OR days < 30 THEN
    RAISE EXCEPTION 'connector_purge_decided: days must be at least 30';
  END IF;
  DELETE FROM connector_proposal WHERE decided_at < now() - make_interval(days => days);
  GET DIAGNOSTICS purged = ROW_COUNT;
  RETURN purged;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION connector_purge_decided(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION connector_purge_decided(integer) TO kartei_app;
