CREATE SEQUENCE "public"."sync_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "sync_device" (
	"user_id" uuid NOT NULL,
	"device_id" uuid NOT NULL,
	"high_water" bigint DEFAULT 0 NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_device_user_id_device_id_pk" PRIMARY KEY("user_id","device_id")
);
--> statement-breakpoint
ALTER TABLE "sync_device" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sync_record" (
	"user_id" uuid NOT NULL,
	"tbl" text NOT NULL,
	"id" uuid NOT NULL,
	"data" jsonb NOT NULL,
	"field_hlc" jsonb NOT NULL,
	"server_seq" bigint NOT NULL,
	"deleted_since" timestamp with time zone,
	"purged" boolean DEFAULT false NOT NULL,
	CONSTRAINT "sync_record_user_id_tbl_id_pk" PRIMARY KEY("user_id","tbl","id")
);
--> statement-breakpoint
ALTER TABLE "sync_record" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sync_review_log" (
	"user_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"card_id" uuid NOT NULL,
	"data" jsonb NOT NULL,
	"server_seq" bigint NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_review_log_user_id_id_pk" PRIMARY KEY("user_id","id")
);
--> statement-breakpoint
ALTER TABLE "sync_review_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sync_server" (
	"singleton" boolean PRIMARY KEY DEFAULT true NOT NULL,
	"instance_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	CONSTRAINT "sync_server_singleton" CHECK ("sync_server"."singleton")
);
--> statement-breakpoint
ALTER TABLE "sync_device" ADD CONSTRAINT "sync_device_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_record" ADD CONSTRAINT "sync_record_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sync_review_log" ADD CONSTRAINT "sync_review_log_user_id_auth_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."auth_user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sync_record_seq" ON "sync_record" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE INDEX "sync_record_purge" ON "sync_record" USING btree ("deleted_since") WHERE "sync_record"."deleted_since" IS NOT NULL AND NOT "sync_record"."purged";--> statement-breakpoint
CREATE INDEX "sync_review_log_seq" ON "sync_review_log" USING btree ("user_id","server_seq");--> statement-breakpoint
CREATE POLICY "sync_device_owner" ON "sync_device" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "sync_record_owner" ON "sync_record" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());--> statement-breakpoint
CREATE POLICY "sync_review_log_owner" ON "sync_review_log" AS PERMISSIVE FOR ALL TO "kartei_app" USING ("user_id" = app_current_user_id()) WITH CHECK ("user_id" = app_current_user_id());--> statement-breakpoint
-- Custom part (ADR 0017, section 7): instance id, rights of kartei_app, purge function.
INSERT INTO "sync_server" DEFAULT VALUES;--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE ON "sync_server" FROM kartei_app;--> statement-breakpoint
-- Append-only for the runtime role (ADR 0017 section 7): only sync_device may be deleted by it.
-- Rows disappear through the account cascade (FK, runs as table owner) and sync_purge_deleted.
REVOKE DELETE ON "sync_record", "sync_review_log" FROM kartei_app;--> statement-breakpoint
GRANT USAGE, SELECT ON SEQUENCE "sync_seq" TO kartei_app;--> statement-breakpoint
CREATE FUNCTION sync_purge_deleted(days integer) RETURNS bigint
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp
  AS $$
DECLARE
  u uuid;
  purged_total bigint := 0;
  purged_now bigint;
BEGIN
  IF days IS NULL OR days < 30 THEN
    RAISE EXCEPTION 'sync_purge_deleted: days must be at least 30';
  END IF;
  FOR u IN
    SELECT DISTINCT user_id FROM sync_record
    WHERE deleted_since IS NOT NULL AND NOT purged
      AND deleted_since < now() - make_interval(days => days)
    ORDER BY user_id
  LOOP
    -- Same key as lockUser() in apps/server/src/sync/service.ts (lowercase uuid text).
    -- Same per-user lock as every writing sync operation, so numbers become visible in order.
    PERFORM pg_advisory_xact_lock(hashtext('sync:' || u::text));
    -- Conditions repeated after the lock: a restore may have cleared deleted_since meanwhile.
    UPDATE sync_record
       SET data = jsonb_build_object('id', id, 'deletedAt', data -> 'deletedAt'),
           field_hlc = jsonb_build_object('deletedAt', field_hlc -> 'deletedAt'),
           purged = true,
           server_seq = nextval('sync_seq')
     WHERE user_id = u AND deleted_since IS NOT NULL AND NOT purged
       AND deleted_since < now() - make_interval(days => days);
    GET DIAGNOSTICS purged_now = ROW_COUNT;
    purged_total := purged_total + purged_now;
  END LOOP;
  RETURN purged_total;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION sync_purge_deleted(integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION sync_purge_deleted(integer) TO kartei_app;
