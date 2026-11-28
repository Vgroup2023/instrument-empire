CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"role" text DEFAULT 'employee' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"suspended_at" timestamp with time zone,
	"suspended_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"domain" text,
	"sso_enforced" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"role" text DEFAULT 'editor' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"department_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "organization_memberships_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ix_audit_logs_org_time" ON "audit_logs" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "ix_audit_logs_target" ON "audit_logs" USING btree ("organization_id","target_type","target_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_org_memberships_user_org" ON "organization_memberships" USING btree ("user_id","organization_id");--> statement-breakpoint
CREATE INDEX "ix_org_memberships_org" ON "organization_memberships" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_organizations_slug" ON "organizations" USING btree (lower("slug"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_team_memberships_user_team" ON "team_memberships" USING btree ("user_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_team_memberships_org_user" ON "team_memberships" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "ix_team_memberships_team" ON "team_memberships" USING btree ("team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_teams_org_name" ON "teams" USING btree ("organization_id",lower("name"));--> statement-breakpoint
CREATE UNIQUE INDEX "ux_teams_org_id" ON "teams" USING btree ("organization_id","id");--> statement-breakpoint
CREATE INDEX "ix_teams_org" ON "teams" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_team_org_fk" FOREIGN KEY ("organization_id","team_id") REFERENCES "public"."teams"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_status_ck" CHECK ("status" in ('active','suspended'));--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "org_memberships_role_ck" CHECK ("role" in ('org_owner','it_admin','billing_admin','employee'));--> statement-breakpoint
ALTER TABLE "organization_memberships" ADD CONSTRAINT "org_memberships_status_ck" CHECK ("status" in ('active','suspended','removed'));--> statement-breakpoint
ALTER TABLE "team_memberships" ADD CONSTRAINT "team_memberships_role_ck" CHECK ("role" in ('team_lead','editor','viewer'));--> statement-breakpoint
-- The audit trail can be added to but never changed: no update, delete or truncate, even for the table owner.
CREATE FUNCTION "audit_logs_immutable"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_logs is append-only'; END $$;--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_change" BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION "audit_logs_immutable"();--> statement-breakpoint
CREATE TRIGGER "audit_logs_no_truncate" BEFORE TRUNCATE ON "audit_logs" FOR EACH STATEMENT EXECUTE FUNCTION "audit_logs_immutable"();--> statement-breakpoint
ALTER TABLE "organizations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "teams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "team_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Backfill: one organization for the whole group, one team per old department, and a membership for everyone who has an
-- account. Nothing is removed or changed on app_users, so the app behaves exactly as before.
INSERT INTO "organizations" ("name","slug","domain") VALUES ('GloblexAI Group','globlexai','globlexai.com') ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "teams" ("organization_id","name","description","department_key")
SELECT o."id", d.name, d.descr, d.key FROM "organizations" o,
  (VALUES ('Finance & accounting','Invoices, bills, the books, reports, tax','finance'),
          ('Sales & CRM','Leads, deals, customers, estimates, quotes','sales'),
          ('Operations & logistics','Orders, shipments, agents, customs','operations'),
          ('People & payroll','Time and attendance, scheduling, payroll','people'),
          ('Administration & legal','Settings, Counsel (AI lawyer)','admin')) AS d(name, descr, key)
WHERE o."slug" = 'globlexai' ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "organization_memberships" ("user_id","organization_id","role","status")
SELECT u."id", o."id",
  CASE u."role" WHEN 'owner' THEN 'org_owner' WHEN 'admin' THEN 'it_admin' ELSE 'employee' END,
  CASE u."status" WHEN 'disabled' THEN 'suspended' ELSE 'active' END
FROM "app_users" u, "organizations" o WHERE o."slug" = 'globlexai' ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "team_memberships" ("user_id","organization_id","team_id","role")
SELECT u."id", t."organization_id", t."id",
  CASE u."role" WHEN 'owner' THEN 'team_lead' WHEN 'manager' THEN 'team_lead' WHEN 'viewer' THEN 'viewer' ELSE 'editor' END
FROM "app_users" u JOIN "teams" t ON t."organization_id" = (SELECT "id" FROM "organizations" WHERE "slug" = 'globlexai')
WHERE u."role" IN ('owner','admin') OR t."department_key" = ANY (u."departments") ON CONFLICT DO NOTHING;
