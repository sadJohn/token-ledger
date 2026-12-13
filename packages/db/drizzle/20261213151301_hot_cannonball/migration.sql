CREATE TYPE "order_status" AS ENUM('PENDING', 'PAYING', 'PAID', 'CLOSED', 'REFUNDED', 'PARTIALLY_REFUNDED');--> statement-breakpoint
CREATE TYPE "payment_channel" AS ENUM('ALIPAY_SANDBOX');--> statement-breakpoint
CREATE TYPE "payment_status" AS ENUM('INIT', 'SUCCESS', 'FAILED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "product_type" AS ENUM('POINT_PACK', 'SUBSCRIPTION');--> statement-breakpoint
CREATE TYPE "refund_status" AS ENUM('PROCESSING', 'SUCCESS', 'FAILED');--> statement-breakpoint
CREATE TYPE "wallet_transaction_type" AS ENUM('RECHARGE', 'CONSUME', 'REFUND_DEDUCT', 'ADMIN_ADJUST');--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY,
	"order_no" text NOT NULL UNIQUE,
	"user_id" text NOT NULL,
	"product_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"status" "order_status" DEFAULT 'PENDING'::"order_status" NOT NULL,
	"expired_at" timestamp with time zone DEFAULT now() + interval '15 minutes' NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_records" (
	"id" uuid PRIMARY KEY,
	"order_no" text NOT NULL,
	"channel" "payment_channel" NOT NULL,
	"out_trade_no" text NOT NULL UNIQUE,
	"trade_no" text UNIQUE,
	"amount_cents" bigint NOT NULL,
	"status" "payment_status" DEFAULT 'INIT'::"payment_status" NOT NULL,
	"raw_notify_payload" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY,
	"name_key" text NOT NULL,
	"type" "product_type" NOT NULL,
	"price_cents" bigint NOT NULL,
	"points_amount" bigint DEFAULT 0 NOT NULL,
	"duration_days" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "refund_records" (
	"id" uuid PRIMARY KEY,
	"order_no" text NOT NULL,
	"refund_no" text NOT NULL UNIQUE,
	"refund_amount_cents" bigint NOT NULL,
	"status" "refund_status" DEFAULT 'PROCESSING'::"refund_status" NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY,
	"name" text NOT NULL,
	"email" text NOT NULL UNIQUE,
	"email_verified" boolean DEFAULT false NOT NULL,
	"image" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallet_transactions" (
	"id" uuid PRIMARY KEY,
	"user_id" text NOT NULL,
	"type" "wallet_transaction_type" NOT NULL,
	"amount" bigint NOT NULL,
	"balance_before" bigint NOT NULL,
	"balance_after" bigint NOT NULL,
	"ref_no" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wallets" (
	"user_id" text PRIMARY KEY,
	"balance" bigint DEFAULT 0 NOT NULL,
	"subscription_expires_at" timestamp with time zone,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_tx_user_type_ref_uq" ON "wallet_transactions" ("user_id","type","ref_no");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_product_id_products_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id");--> statement-breakpoint
ALTER TABLE "payment_records" ADD CONSTRAINT "payment_records_order_no_orders_order_no_fkey" FOREIGN KEY ("order_no") REFERENCES "orders"("order_no");--> statement-breakpoint
ALTER TABLE "refund_records" ADD CONSTRAINT "refund_records_order_no_orders_order_no_fkey" FOREIGN KEY ("order_no") REFERENCES "orders"("order_no");--> statement-breakpoint
ALTER TABLE "wallet_transactions" ADD CONSTRAINT "wallet_transactions_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");--> statement-breakpoint
ALTER TABLE "wallets" ADD CONSTRAINT "wallets_user_id_users_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id");