CREATE TABLE "record_archives" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text DEFAULT 'manual' NOT NULL,
	"location" text DEFAULT 'download' NOT NULL,
	"object_key" text,
	"bytes" integer NOT NULL,
	"sha256" text NOT NULL,
	"row_counts" jsonb NOT NULL,
	"created_by" text,
	"retain_until" date NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "retention_settings" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"years" integer DEFAULT 7 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "retention_years_range" CHECK ("retention_settings"."years" between 7 and 10)
);
--> statement-breakpoint
CREATE INDEX "ix_record_archives_org_created" ON "record_archives" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_retention_settings_org" ON "retention_settings" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "ix_record_archives_org_team" ON "record_archives" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_retention_settings_org_team" ON "retention_settings" USING btree ("organization_id","team_id");--> statement-breakpoint

-- Row-level security, the same one policy every company table has (see 0029): a statement only sees its own organization's rows.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['retention_settings','record_archives'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I FOR ALL TO app_runtime
      USING (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))
      WITH CHECK (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))$p$, t);
  END LOOP;
END $$;--> statement-breakpoint

-- Evidence cannot be rewritten. The books' change history and the list of archives taken can only be added to: nobody,
-- including the application itself, can change or delete a row (the same protection the people-and-access trail has had
-- since migration 0027). The retention period is a promise to keep records; this is what makes the promise hold.
CREATE FUNCTION "append_only_guard"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME; END $$;--> statement-breakpoint
CREATE TRIGGER "audit_log_no_change" BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "append_only_guard"();--> statement-breakpoint
CREATE TRIGGER "audit_log_no_truncate" BEFORE TRUNCATE ON "audit_log" FOR EACH STATEMENT EXECUTE FUNCTION "append_only_guard"();--> statement-breakpoint
CREATE TRIGGER "record_archives_no_change" BEFORE UPDATE OR DELETE ON "record_archives" FOR EACH ROW EXECUTE FUNCTION "append_only_guard"();--> statement-breakpoint
CREATE TRIGGER "record_archives_no_truncate" BEFORE TRUNCATE ON "record_archives" FOR EACH STATEMENT EXECUTE FUNCTION "append_only_guard"();--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "audit_log" FROM app_runtime;--> statement-breakpoint
REVOKE UPDATE, DELETE, TRUNCATE ON "record_archives" FROM app_runtime;
