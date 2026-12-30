ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'insurance_policy';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'loan';--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"carrier" text NOT NULL,
	"policy_number" text,
	"kind" text DEFAULT 'general_liability' NOT NULL,
	"coverage_amount" numeric(14, 2),
	"premium" numeric(14, 2),
	"premium_frequency" text DEFAULT 'annual' NOT NULL,
	"start_date" date,
	"renewal_date" date,
	"status" text DEFAULT 'active' NOT NULL,
	"contact" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loans" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lender" text NOT NULL,
	"name" text NOT NULL,
	"kind" text DEFAULT 'term' NOT NULL,
	"original_amount" numeric(14, 2),
	"balance" numeric(14, 2) DEFAULT '0' NOT NULL,
	"interest_rate" numeric(6, 3),
	"payment_amount" numeric(14, 2),
	"payment_frequency" text DEFAULT 'monthly' NOT NULL,
	"next_payment_date" date,
	"maturity_date" date,
	"status" text DEFAULT 'active' NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "ix_insurance_renewal" ON "insurance_policies" USING btree ("renewal_date");--> statement-breakpoint
CREATE INDEX "ix_insurance_policies_org_team" ON "insurance_policies" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_loans_next_payment" ON "loans" USING btree ("next_payment_date");--> statement-breakpoint
CREATE INDEX "ix_loans_org_team" ON "loans" USING btree ("organization_id","team_id");
--> statement-breakpoint

-- Row-level security, the same one policy every company table has (see 0029): a statement only sees its own organization's rows.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['insurance_policies','loans'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I FOR ALL TO app_runtime
      USING (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))
      WITH CHECK (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))$p$, t);
  END LOOP;
END $$;
