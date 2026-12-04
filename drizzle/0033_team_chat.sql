CREATE TABLE "chat_channels" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"key" text NOT NULL,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"department" text,
	"deal_id" uuid,
	"user_a" uuid,
	"user_b" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" uuid NOT NULL,
	"author_id" uuid,
	"author_name" text NOT NULL,
	"body" text NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_reads" (
	"organization_id" uuid DEFAULT default_org_id() NOT NULL,
	"team_id" uuid,
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "chat_channels" ADD CONSTRAINT "chat_channels_deal_id_crm_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."crm_deals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_channels" ADD CONSTRAINT "chat_channels_user_a_app_users_id_fk" FOREIGN KEY ("user_a") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_channels" ADD CONSTRAINT "chat_channels_user_b_app_users_id_fk" FOREIGN KEY ("user_b") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_channel_id_chat_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."chat_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_author_id_app_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."app_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_channel_id_chat_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."chat_channels"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_reads" ADD CONSTRAINT "chat_reads_user_id_app_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."app_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chat_channels_key" ON "chat_channels" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "ix_chat_channels_deal" ON "chat_channels" USING btree ("deal_id");--> statement-breakpoint
CREATE INDEX "ix_chat_messages_channel" ON "chat_messages" USING btree ("channel_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ux_chat_reads" ON "chat_reads" USING btree ("channel_id","user_id");--> statement-breakpoint
CREATE INDEX "ix_chat_channels_org_team" ON "chat_channels" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_chat_messages_org_team" ON "chat_messages" USING btree ("organization_id","team_id");--> statement-breakpoint
CREATE INDEX "ix_chat_reads_org_team" ON "chat_reads" USING btree ("organization_id","team_id");--> statement-breakpoint

-- Row-level security, the same one policy every company table has (see 0029): a statement only sees its own organization's rows.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['chat_channels','chat_messages','chat_reads'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO app_runtime', t);
    EXECUTE format($p$CREATE POLICY tenant_isolation ON %I FOR ALL TO app_runtime
      USING (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))
      WITH CHECK (organization_id = (SELECT app_org_id()) AND (team_id IS NULL OR (SELECT app_org_role()) IN ('org_owner','system') OR team_id = ANY (app_team_ids())))$p$, t);
  END LOOP;
END $$;
