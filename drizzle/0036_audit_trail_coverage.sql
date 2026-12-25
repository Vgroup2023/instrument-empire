ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'invoice';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'invoice_payment';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'estimate';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'bill';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'bill_payment';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'expense';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'customer';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'vendor';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'product';--> statement-breakpoint
ALTER TYPE "public"."audit_log_entity_type" ADD VALUE 'transfer';--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor_id" uuid;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "actor_label" text;