CREATE TABLE "api_keys" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"name" text NOT NULL,
	"prefix" text NOT NULL,
	"key_hash" text NOT NULL,
	"scopes" text[] DEFAULT ARRAY['billing:read']::text[] NOT NULL,
	"created_by" uuid,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "api_keys" ADD CONSTRAINT "api_keys_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_api_keys_hash" ON "api_keys" USING btree ("key_hash");--> statement-breakpoint
CREATE INDEX "ix_api_keys_org" ON "api_keys" USING btree ("org_id");--> statement-breakpoint

-- Row-level security like every other table. Keys are found by their hash before any organization is known (the
-- "lookup" system scope); an organization's own scope sees only its own keys.
ALTER TABLE "api_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "api_keys" TO app_runtime;--> statement-breakpoint
CREATE POLICY tenant_isolation ON "api_keys" FOR ALL TO app_runtime
  USING ("org_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) = 'lookup')
  WITH CHECK ("org_id" = (SELECT app_org_id()) OR (SELECT app_org_role()) IN ('lookup','system'));
