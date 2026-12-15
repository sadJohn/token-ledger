CREATE TYPE "reconciliation_status" AS ENUM('RUNNING', 'SUCCEEDED', 'FAILED');--> statement-breakpoint
CREATE TYPE "user_role" AS ENUM('USER', 'ADMIN');--> statement-breakpoint
CREATE TABLE "reconciliation_discrepancies" (
	"id" uuid PRIMARY KEY,
	"run_id" uuid NOT NULL,
	"type" text NOT NULL,
	"order_no" text NOT NULL,
	"local_amount_cents" bigint,
	"channel_amount_cents" bigint,
	"trade_no" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "reconciliation_runs" (
	"id" uuid PRIMARY KEY,
	"bill_date" text NOT NULL UNIQUE,
	"status" "reconciliation_status" DEFAULT 'RUNNING'::"reconciliation_status" NOT NULL,
	"bill_entry_count" integer DEFAULT 0 NOT NULL,
	"local_record_count" integer DEFAULT 0 NOT NULL,
	"discrepancy_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "refund_records" ADD COLUMN "idempotency_key" text NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "role" "user_role" DEFAULT 'USER'::"user_role" NOT NULL;--> statement-breakpoint
CREATE INDEX "reconciliation_discrepancies_run_type_idx" ON "reconciliation_discrepancies" ("run_id","type");--> statement-breakpoint
CREATE UNIQUE INDEX "refund_records_idem_uq" ON "refund_records" ("idempotency_key");--> statement-breakpoint
ALTER TABLE "reconciliation_discrepancies" ADD CONSTRAINT "reconciliation_discrepancies_run_id_reconciliation_runs_id_fkey" FOREIGN KEY ("run_id") REFERENCES "reconciliation_runs"("id");