ALTER TABLE "customers" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "contact_title" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "contact_phone" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_line1" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_line2" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_city" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_region" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_postal" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "bill_country" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_line1" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_line2" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_city" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_region" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_postal" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "ship_country" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "tax_id" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "importer_number" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "invoices" ADD COLUMN "entry_number" text;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_customers_external_ref" ON "customers" USING btree ("organization_id","external_ref") WHERE "customers"."external_ref" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "ux_invoices_external_ref" ON "invoices" USING btree ("organization_id","external_ref") WHERE "invoices"."external_ref" is not null;