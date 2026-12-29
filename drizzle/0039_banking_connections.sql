ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'bank_connection';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'bank_account';--> statement-breakpoint
CREATE TABLE "bank_accounts" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid,
	"external_id" text,
	"name" text NOT NULL,
	"official_name" text,
	"mask" text,
	"kind" text DEFAULT 'checking' NOT NULL,
	"currency" text DEFAULT 'USD' NOT NULL,
	"balance_current" numeric(14, 2),
	"balance_available" numeric(14, 2),
	"balance_at" timestamp with time zone,
	"ledger_account_id" uuid,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bank_connections" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" text DEFAULT 'plaid' NOT NULL,
	"institution_id" text,
	"institution_name" text NOT NULL,
	"external_id" text NOT NULL,
	"access_token_enc" text NOT NULL,
	"sync_cursor" text,
	"status" text DEFAULT 'active' NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_connection_id_bank_connections_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."bank_connections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bank_accounts" ADD CONSTRAINT "bank_accounts_ledger_account_id_accounts_id_fk" FOREIGN KEY ("ledger_account_id") REFERENCES "public"."accounts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_bank_accounts_external" ON "bank_accounts" USING btree ("organization_id","connection_id","external_id");--> statement-breakpoint
CREATE INDEX "ix_bank_accounts_connection" ON "bank_accounts" USING btree ("connection_id");--> statement-breakpoint
CREATE INDEX "ix_bank_accounts_org_team" ON "bank_accounts" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_bank_connections_external" ON "bank_connections" USING btree ("organization_id","provider","external_id");--> statement-breakpoint
CREATE INDEX "ix_bank_connections_org_team" ON "bank_connections" USING btree ("organization_id","team_id");
--> statement-breakpoint

-- Row-level security, the same one policy every company table has (see 0029): a statement only sees its own organization's rows.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bank_connections','bank_accounts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I FOR ALL TO app_runtime
      USING (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))
      WITH CHECK (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))$p$, t);
  END LOOP;
END $$;
