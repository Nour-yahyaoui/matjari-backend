CREATE SCHEMA "public";
CREATE SCHEMA "neon_auth";
CREATE TABLE "audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" uuid,
	"action" text NOT NULL,
	"table_name" text NOT NULL,
	"record_id" uuid,
	"old_value" jsonb,
	"new_value" jsonb,
	"ip_address" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "audit_logs_actor_type_check" CHECK ((actor_type = ANY (ARRAY['manager'::text, 'employee'::text, 'client'::text, 'system'::text])))
);
ALTER TABLE "audit_logs" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "client_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"client_id" uuid NOT NULL,
	"token" text NOT NULL CONSTRAINT "client_sessions_token_key" UNIQUE,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE "clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid,
	"full_name" text NOT NULL,
	"phone" text NOT NULL CONSTRAINT "clients_phone_unique" UNIQUE,
	"password_hash" text,
	"email" text,
	"address" text,
	"is_active" boolean DEFAULT true,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE "clients" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "daily_summaries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL UNIQUE,
	"date" date NOT NULL UNIQUE,
	"total_revenue" numeric(12, 3) DEFAULT '0',
	"total_cost" numeric(12, 3) DEFAULT '0',
	"total_profit" numeric(12, 3) DEFAULT '0',
	"total_sales_count" integer DEFAULT 0,
	"items_sold" integer DEFAULT 0,
	"items_lost" integer DEFAULT 0,
	"total_debts_created" numeric(10, 2) DEFAULT '0',
	"total_debts_paid" numeric(10, 2) DEFAULT '0',
	"orders_received" integer DEFAULT 0,
	"orders_completed" integer DEFAULT 0,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "daily_summaries_store_id_date_key" UNIQUE("store_id","date")
);
CREATE TABLE "debt_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"debt_id" uuid NOT NULL,
	"amount_paid" numeric(10, 2) NOT NULL,
	"payment_method" text DEFAULT 'cash',
	"received_by" uuid,
	"payment_date" timestamp with time zone DEFAULT now(),
	"notes" text,
	CONSTRAINT "debt_payments_amount_paid_check" CHECK ((amount_paid > (0)::numeric)),
	CONSTRAINT "debt_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'transfer'::text, 'flouci'::text])))
);
CREATE TABLE "debts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"client_id" uuid,
	"sale_id" uuid,
	"customer_name" text NOT NULL,
	"customer_phone" text,
	"total_amount" numeric(10, 2) NOT NULL,
	"amount_paid" numeric(10, 2) DEFAULT '0',
	"remaining_balance" numeric(10, 2) GENERATED ALWAYS AS ((total_amount - amount_paid)) STORED,
	"due_date" date,
	"status" text DEFAULT 'active',
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"created_by" uuid,
	CONSTRAINT "debts_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'paid'::text, 'overdue'::text, 'cancelled'::text, 'waiting'::text])))
);
ALTER TABLE "debts" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "employees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL UNIQUE,
	"full_name" text NOT NULL,
	"phone" text NOT NULL UNIQUE,
	"access_code_hash" text NOT NULL,
	"daily_salary" numeric(10, 2),
	"is_active" boolean DEFAULT true,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "employees_store_id_phone_key" UNIQUE("store_id","phone")
);
ALTER TABLE "employees" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "losses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"quantity" integer NOT NULL,
	"cost_price" numeric(10, 3) NOT NULL,
	"reason" text NOT NULL,
	"reported_by" uuid,
	"notes" text,
	"occurred_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "losses_quantity_check" CHECK ((quantity > 0)),
	CONSTRAINT "losses_reason_check" CHECK ((reason = ANY (ARRAY['damaged'::text, 'stolen'::text, 'lost'::text, 'expired'::text, 'other'::text])))
);
ALTER TABLE "losses" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "managers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL CONSTRAINT "managers_store_id_key" UNIQUE,
	"full_name" text NOT NULL,
	"phone" text NOT NULL CONSTRAINT "managers_phone_key" UNIQUE,
	"password_hash" text NOT NULL,
	"email" text,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE "managers" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"product_id" uuid,
	"product_name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(10, 3) NOT NULL,
	"total_price" numeric(10, 3) GENERATED ALWAYS AS (((quantity)::numeric * unit_price)) STORED,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"cost_price" numeric(10, 3),
	"is_price_manually_set" boolean DEFAULT false,
	CONSTRAINT "order_items_quantity_check" CHECK ((quantity > 0))
);
ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "order_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"amount_paid" numeric(10, 3) NOT NULL,
	"payment_method" text DEFAULT 'cash',
	"received_by" uuid,
	"payment_date" timestamp with time zone DEFAULT now(),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "order_payments_amount_paid_check" CHECK ((amount_paid > (0)::numeric)),
	CONSTRAINT "order_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'transfer'::text, 'flouci'::text, 'konnect'::text, 'd17'::text])))
);
CREATE TABLE "order_status_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"order_id" uuid NOT NULL,
	"status" text NOT NULL,
	"changed_by" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"client_id" uuid,
	"customer_name" text NOT NULL,
	"customer_phone" text NOT NULL,
	"customer_address" text,
	"status" text DEFAULT 'pending',
	"notes" text,
	"delivery_fee" numeric(10, 2) DEFAULT '0',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"total_amount" numeric(10, 3) DEFAULT '0',
	"payment_status" text DEFAULT 'pending',
	"total_amount_paid" numeric(10, 3) DEFAULT '0',
	"remaining_amount" numeric(10, 3) DEFAULT '0',
	"due_date" date,
	"payment_notes" text,
	"order_type" varchar(50) DEFAULT 'stock',
	"is_price_set" boolean DEFAULT false,
	"price_set_by" uuid,
	"price_set_at" timestamp,
	"parent_order_id" uuid,
	"is_suborder" boolean DEFAULT false,
	"profit" numeric(10, 3) DEFAULT '0',
	"loss" numeric(10, 3) DEFAULT '0',
	"created_by_type" varchar(50) DEFAULT 'client',
	"created_by_id" uuid,
	CONSTRAINT "orders_order_type_check" CHECK (((order_type)::text = ANY ((ARRAY['stock'::character varying, 'request'::character varying, 'flat'::character varying, 'sub'::character varying])::text[]))),
	CONSTRAINT "orders_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'partial'::text, 'paid'::text, 'overdue'::text, 'cancelled'::text]))),
	CONSTRAINT "orders_status_check" CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'preparing'::text, 'ready'::text, 'delivered'::text, 'cancelled'::text])))
);
ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL CONSTRAINT "plans_name_key" UNIQUE,
	"type" text NOT NULL CONSTRAINT "plans_type_key" UNIQUE,
	"price_per_month" integer NOT NULL,
	"max_products" integer DEFAULT 500,
	"max_employees" integer DEFAULT 2,
	"max_clients" integer DEFAULT 100,
	"features" jsonb DEFAULT '{}',
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "plans_type_check" CHECK ((type = ANY (ARRAY['trial'::text, 'basic'::text, 'premium'::text, 'enterprise'::text])))
);
CREATE TABLE "products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"barcode" text,
	"name" text NOT NULL,
	"brand" text,
	"description" text,
	"category" text,
	"cabinet_location" text,
	"image_url" text,
	"min_stock_alert" integer DEFAULT 5,
	"is_archived" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
ALTER TABLE "products" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "push_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"user_type" varchar(50) NOT NULL,
	"token" text NOT NULL CONSTRAINT "push_tokens_token_key" UNIQUE,
	"device_platform" varchar(50) DEFAULT 'unknown',
	"created_at" timestamp DEFAULT now(),
	"updated_at" timestamp DEFAULT now()
);
CREATE TABLE "renewal_codes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"code" text NOT NULL CONSTRAINT "renewal_codes_code_key" UNIQUE,
	"plan_type" text NOT NULL,
	"months" integer NOT NULL,
	"price_millimes" integer NOT NULL,
	"is_used" boolean DEFAULT false,
	"used_by_store_id" uuid,
	"used_at" timestamp with time zone,
	"created_by" uuid,
	"batch_name" text,
	"created_at" timestamp with time zone DEFAULT now(),
	"expires_at" timestamp with time zone,
	CONSTRAINT "renewal_codes_months_check" CHECK ((months > 0))
);
CREATE TABLE "sale_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"sale_id" uuid NOT NULL,
	"store_id" uuid NOT NULL,
	"amount_paid" numeric(10, 3) NOT NULL,
	"payment_method" text DEFAULT 'cash',
	"received_by" uuid,
	"payment_date" timestamp with time zone DEFAULT now(),
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "sale_payments_amount_paid_check" CHECK ((amount_paid > (0)::numeric)),
	CONSTRAINT "sale_payments_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'transfer'::text, 'flouci'::text, 'konnect'::text, 'd17'::text])))
);
CREATE TABLE "sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid NOT NULL,
	"employee_id" uuid,
	"client_id" uuid,
	"quantity_sold" integer NOT NULL,
	"selling_price" numeric(10, 3) NOT NULL,
	"cost_price" numeric(10, 3) NOT NULL,
	"total_amount" numeric(10, 3) GENERATED ALWAYS AS (((quantity_sold)::numeric * selling_price)) STORED,
	"profit" numeric(10, 3) GENERATED ALWAYS AS (((quantity_sold)::numeric * (selling_price - cost_price))) STORED,
	"sale_type" text DEFAULT 'cash',
	"idempotency_key" text CONSTRAINT "sales_idempotency_key_key" UNIQUE,
	"notes" text,
	"sold_at" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	"payment_status" text DEFAULT 'paid',
	"total_amount_paid" numeric(10, 3) DEFAULT '0',
	"remaining_amount" numeric(10, 3) DEFAULT '0',
	"due_date" date,
	"payment_notes" text,
	"order_id" uuid,
	"manager_id" uuid,
	"debt_id" uuid,
	CONSTRAINT "sales_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'partial'::text, 'paid'::text, 'overdue'::text, 'cancelled'::text]))),
	CONSTRAINT "sales_quantity_sold_check" CHECK ((quantity_sold > 0)),
	CONSTRAINT "sales_sale_type_check" CHECK ((sale_type = ANY (ARRAY['cash'::text, 'debt'::text, 'order'::text])))
);
ALTER TABLE "sales" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "stock_batches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"cost_price" numeric(10, 3) NOT NULL,
	"initial_quantity" integer NOT NULL,
	"current_quantity" integer NOT NULL,
	"status" text DEFAULT 'active',
	"supplier" text,
	"invoice_ref" text,
	"received_by" uuid,
	"date_received" timestamp with time zone DEFAULT now(),
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "stock_batches_current_quantity_check" CHECK ((current_quantity >= 0)),
	CONSTRAINT "stock_batches_initial_quantity_check" CHECK ((initial_quantity > 0)),
	CONSTRAINT "stock_batches_status_check" CHECK ((status = ANY (ARRAY['active'::text, 'empty'::text, 'returned'::text])))
);
ALTER TABLE "stock_batches" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "stock_movements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"batch_id" uuid,
	"employee_id" uuid,
	"movement_type" text NOT NULL,
	"quantity_change" integer NOT NULL,
	"cost_price" numeric(10, 3),
	"selling_price" numeric(10, 3),
	"reference_type" text,
	"reference_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "stock_movements_movement_type_check" CHECK ((movement_type = ANY (ARRAY['restock'::text, 'sale'::text, 'loss'::text, 'adjustment'::text, 'return'::text])))
);
ALTER TABLE "stock_movements" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "store_order_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL CONSTRAINT "store_order_settings_store_id_key" UNIQUE,
	"is_enabled" boolean DEFAULT false,
	"store_link" text CONSTRAINT "store_order_settings_store_link_key" UNIQUE,
	"min_order_amount" numeric(10, 2) DEFAULT '0',
	"delivery_fee" numeric(10, 2) DEFAULT '0',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now()
);
CREATE TABLE "stores" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"owner_name" text NOT NULL,
	"phone" text NOT NULL CONSTRAINT "stores_phone_key" UNIQUE,
	"email" text,
	"address" text,
	"store_code" text CONSTRAINT "stores_store_code_key" UNIQUE,
	"plan_type" text DEFAULT 'trial',
	"expires_at" timestamp with time zone DEFAULT (now() + '14 days'::interval) NOT NULL,
	"is_active" boolean DEFAULT true,
	"is_deleted" boolean DEFAULT false,
	"meta" jsonb DEFAULT '{}',
	"created_at" timestamp with time zone DEFAULT now(),
	"updated_at" timestamp with time zone DEFAULT now(),
	"last_active_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "stores_plan_type_check" CHECK ((plan_type = ANY (ARRAY['trial'::text, 'basic'::text, 'premium'::text, 'enterprise'::text])))
);
ALTER TABLE "stores" ENABLE ROW LEVEL SECURITY;
CREATE TABLE "subscription_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"store_id" uuid NOT NULL,
	"plan_type" text NOT NULL,
	"amount_paid" integer NOT NULL,
	"months_purchased" integer NOT NULL,
	"payment_method" text,
	"payment_reference" text,
	"payment_status" text DEFAULT 'pending',
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "subscription_orders_months_purchased_check" CHECK ((months_purchased > 0)),
	CONSTRAINT "subscription_orders_payment_method_check" CHECK ((payment_method = ANY (ARRAY['cash'::text, 'card'::text, 'konnect'::text, 'flouci'::text, 'd17'::text]))),
	CONSTRAINT "subscription_orders_payment_status_check" CHECK ((payment_status = ANY (ARRAY['pending'::text, 'completed'::text, 'failed'::text, 'refunded'::text])))
);
CREATE TABLE "neon_auth"."account" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"accountId" text NOT NULL,
	"providerId" text NOT NULL,
	"userId" uuid NOT NULL,
	"accessToken" text,
	"refreshToken" text,
	"idToken" text,
	"accessTokenExpiresAt" timestamp with time zone,
	"refreshTokenExpiresAt" timestamp with time zone,
	"scope" text,
	"password" text,
	"createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL
);
CREATE TABLE "neon_auth"."invitation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organizationId" uuid NOT NULL,
	"email" text NOT NULL,
	"role" text,
	"status" text NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"inviterId" uuid NOT NULL
);
CREATE TABLE "neon_auth"."jwks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"publicKey" text NOT NULL,
	"privateKey" text NOT NULL,
	"createdAt" timestamp with time zone NOT NULL,
	"expiresAt" timestamp with time zone
);
CREATE TABLE "neon_auth"."member" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"organizationId" uuid NOT NULL,
	"userId" uuid NOT NULL,
	"role" text NOT NULL,
	"createdAt" timestamp with time zone NOT NULL
);
CREATE TABLE "neon_auth"."organization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"slug" text NOT NULL CONSTRAINT "organization_slug_key" UNIQUE,
	"logo" text,
	"createdAt" timestamp with time zone NOT NULL,
	"metadata" text
);
CREATE TABLE "neon_auth"."project_config" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"endpoint_id" text NOT NULL CONSTRAINT "project_config_endpoint_id_key" UNIQUE,
	"created_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updated_at" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"trusted_origins" jsonb NOT NULL,
	"social_providers" jsonb NOT NULL,
	"email_provider" jsonb,
	"email_and_password" jsonb,
	"allow_localhost" boolean NOT NULL,
	"plugin_configs" jsonb,
	"webhook_config" jsonb
);
CREATE TABLE "neon_auth"."session" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"expiresAt" timestamp with time zone NOT NULL,
	"token" text NOT NULL CONSTRAINT "session_token_key" UNIQUE,
	"createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp with time zone NOT NULL,
	"ipAddress" text,
	"userAgent" text,
	"userId" uuid NOT NULL,
	"impersonatedBy" text,
	"activeOrganizationId" text
);
CREATE TABLE "neon_auth"."user" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"name" text NOT NULL,
	"email" text NOT NULL CONSTRAINT "user_email_key" UNIQUE,
	"emailVerified" boolean NOT NULL,
	"image" text,
	"createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"role" text,
	"banned" boolean,
	"banReason" text,
	"banExpires" timestamp with time zone
);
CREATE TABLE "neon_auth"."verification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"identifier" text NOT NULL,
	"value" text NOT NULL,
	"expiresAt" timestamp with time zone NOT NULL,
	"createdAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
	"updatedAt" timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);
CREATE UNIQUE INDEX "audit_logs_pkey" ON "audit_logs" ("id");
CREATE INDEX "audit_logs_store_id_created_at_idx" ON "audit_logs" ("store_id","created_at");
CREATE UNIQUE INDEX "client_sessions_pkey" ON "client_sessions" ("id");
CREATE INDEX "client_sessions_token_idx" ON "client_sessions" ("token");
CREATE UNIQUE INDEX "client_sessions_token_key" ON "client_sessions" ("token");
CREATE UNIQUE INDEX "clients_phone_unique" ON "clients" ("phone");
CREATE UNIQUE INDEX "clients_pkey" ON "clients" ("id");
CREATE INDEX "clients_store_id_idx" ON "clients" ("store_id");
CREATE INDEX "idx_clients_store_id" ON "clients" ("store_id");
CREATE UNIQUE INDEX "daily_summaries_pkey" ON "daily_summaries" ("id");
CREATE UNIQUE INDEX "daily_summaries_store_id_date_key" ON "daily_summaries" ("store_id","date");
CREATE INDEX "debt_payments_debt_id_idx" ON "debt_payments" ("debt_id");
CREATE UNIQUE INDEX "debt_payments_pkey" ON "debt_payments" ("id");
CREATE INDEX "debts_client_id_idx" ON "debts" ("client_id");
CREATE UNIQUE INDEX "debts_pkey" ON "debts" ("id");
CREATE INDEX "debts_status_idx" ON "debts" ("status");
CREATE INDEX "debts_store_id_idx" ON "debts" ("store_id");
CREATE INDEX "idx_debts_store_id_status" ON "debts" ("store_id","status");
CREATE UNIQUE INDEX "employees_pkey" ON "employees" ("id");
CREATE INDEX "employees_store_id_idx" ON "employees" ("store_id");
CREATE UNIQUE INDEX "employees_store_id_phone_key" ON "employees" ("store_id","phone");
CREATE INDEX "idx_employees_store_id" ON "employees" ("store_id");
CREATE UNIQUE INDEX "losses_pkey" ON "losses" ("id");
CREATE INDEX "losses_store_id_idx" ON "losses" ("store_id");
CREATE UNIQUE INDEX "managers_phone_key" ON "managers" ("phone");
CREATE UNIQUE INDEX "managers_pkey" ON "managers" ("id");
CREATE UNIQUE INDEX "managers_store_id_key" ON "managers" ("store_id");
CREATE INDEX "order_items_order_id_idx" ON "order_items" ("order_id");
CREATE UNIQUE INDEX "order_items_pkey" ON "order_items" ("id");
CREATE INDEX "order_items_product_id_idx" ON "order_items" ("product_id");
CREATE INDEX "order_payments_order_id_idx" ON "order_payments" ("order_id");
CREATE INDEX "order_payments_payment_date_idx" ON "order_payments" ("payment_date");
CREATE UNIQUE INDEX "order_payments_pkey" ON "order_payments" ("id");
CREATE INDEX "order_payments_store_id_idx" ON "order_payments" ("store_id");
CREATE INDEX "order_status_history_order_id_idx" ON "order_status_history" ("order_id");
CREATE UNIQUE INDEX "order_status_history_pkey" ON "order_status_history" ("id");
CREATE INDEX "idx_orders_client_id" ON "orders" ("client_id");
CREATE INDEX "idx_orders_created_by_type" ON "orders" ("created_by_type");
CREATE INDEX "idx_orders_is_price_set" ON "orders" ("is_price_set");
CREATE INDEX "idx_orders_order_type" ON "orders" ("order_type");
CREATE INDEX "idx_orders_parent_order_id" ON "orders" ("parent_order_id");
CREATE INDEX "idx_orders_profit" ON "orders" ("profit");
CREATE INDEX "idx_orders_store_id_created_at" ON "orders" ("store_id","created_at");
CREATE INDEX "orders_client_id_idx" ON "orders" ("client_id");
CREATE INDEX "orders_created_at_idx" ON "orders" ("created_at");
CREATE UNIQUE INDEX "orders_pkey" ON "orders" ("id");
CREATE INDEX "orders_status_idx" ON "orders" ("status");
CREATE INDEX "orders_store_id_idx" ON "orders" ("store_id");
CREATE UNIQUE INDEX "plans_name_key" ON "plans" ("name");
CREATE UNIQUE INDEX "plans_pkey" ON "plans" ("id");
CREATE UNIQUE INDEX "plans_type_key" ON "plans" ("type");
CREATE INDEX "idx_products_store_id" ON "products" ("store_id");
CREATE INDEX "products_barcode_idx" ON "products" ("barcode");
CREATE UNIQUE INDEX "products_pkey" ON "products" ("id");
CREATE UNIQUE INDEX "products_store_barcode_unique" ON "products" ("store_id","barcode");
CREATE INDEX "products_store_id_idx" ON "products" ("store_id");
CREATE INDEX "idx_push_tokens_store_id" ON "push_tokens" ("store_id");
CREATE INDEX "idx_push_tokens_token" ON "push_tokens" ("token");
CREATE INDEX "idx_push_tokens_user_id" ON "push_tokens" ("user_id");
CREATE UNIQUE INDEX "push_tokens_pkey" ON "push_tokens" ("id");
CREATE UNIQUE INDEX "push_tokens_token_key" ON "push_tokens" ("token");
CREATE INDEX "renewal_codes_code_idx" ON "renewal_codes" ("code");
CREATE UNIQUE INDEX "renewal_codes_code_key" ON "renewal_codes" ("code");
CREATE INDEX "renewal_codes_is_used_idx" ON "renewal_codes" ("is_used");
CREATE UNIQUE INDEX "renewal_codes_pkey" ON "renewal_codes" ("id");
CREATE INDEX "sale_payments_payment_date_idx" ON "sale_payments" ("payment_date");
CREATE UNIQUE INDEX "sale_payments_pkey" ON "sale_payments" ("id");
CREATE INDEX "sale_payments_sale_id_idx" ON "sale_payments" ("sale_id");
CREATE INDEX "sale_payments_store_id_idx" ON "sale_payments" ("store_id");
CREATE INDEX "idx_sales_employee_id" ON "sales" ("employee_id");
CREATE INDEX "idx_sales_order_id" ON "sales" ("order_id");
CREATE INDEX "idx_sales_product_id" ON "sales" ("product_id");
CREATE INDEX "idx_sales_store_id_sold_at" ON "sales" ("store_id","sold_at");
CREATE INDEX "sales_employee_id_idx" ON "sales" ("employee_id");
CREATE UNIQUE INDEX "sales_idempotency_key_key" ON "sales" ("idempotency_key");
CREATE UNIQUE INDEX "sales_pkey" ON "sales" ("id");
CREATE INDEX "sales_product_id_idx" ON "sales" ("product_id");
CREATE INDEX "sales_store_id_sold_at_idx" ON "sales" ("store_id","sold_at");
CREATE INDEX "idx_stock_batches_product_id" ON "stock_batches" ("product_id");
CREATE INDEX "idx_stock_batches_store_id" ON "stock_batches" ("store_id");
CREATE INDEX "stock_batches_fifo_idx" ON "stock_batches" ("product_id","date_received");
CREATE UNIQUE INDEX "stock_batches_pkey" ON "stock_batches" ("id");
CREATE INDEX "stock_batches_product_id_idx" ON "stock_batches" ("product_id");
CREATE INDEX "stock_batches_store_id_idx" ON "stock_batches" ("store_id");
CREATE INDEX "stock_movements_created_at_idx" ON "stock_movements" ("created_at");
CREATE UNIQUE INDEX "stock_movements_pkey" ON "stock_movements" ("id");
CREATE INDEX "stock_movements_product_id_idx" ON "stock_movements" ("product_id");
CREATE INDEX "stock_movements_store_id_idx" ON "stock_movements" ("store_id");
CREATE UNIQUE INDEX "store_order_settings_pkey" ON "store_order_settings" ("id");
CREATE UNIQUE INDEX "store_order_settings_store_id_key" ON "store_order_settings" ("store_id");
CREATE UNIQUE INDEX "store_order_settings_store_link_key" ON "store_order_settings" ("store_link");
CREATE UNIQUE INDEX "stores_phone_key" ON "stores" ("phone");
CREATE UNIQUE INDEX "stores_pkey" ON "stores" ("id");
CREATE UNIQUE INDEX "stores_store_code_key" ON "stores" ("store_code");
CREATE UNIQUE INDEX "subscription_orders_pkey" ON "subscription_orders" ("id");
CREATE INDEX "subscription_orders_store_id_idx" ON "subscription_orders" ("store_id");
CREATE UNIQUE INDEX "account_pkey" ON "neon_auth"."account" ("id");
CREATE INDEX "account_userId_idx" ON "neon_auth"."account" ("userId");
CREATE INDEX "invitation_email_idx" ON "neon_auth"."invitation" ("email");
CREATE INDEX "invitation_organizationId_idx" ON "neon_auth"."invitation" ("organizationId");
CREATE UNIQUE INDEX "invitation_pkey" ON "neon_auth"."invitation" ("id");
CREATE UNIQUE INDEX "jwks_pkey" ON "neon_auth"."jwks" ("id");
CREATE INDEX "member_organizationId_idx" ON "neon_auth"."member" ("organizationId");
CREATE UNIQUE INDEX "member_pkey" ON "neon_auth"."member" ("id");
CREATE INDEX "member_userId_idx" ON "neon_auth"."member" ("userId");
CREATE UNIQUE INDEX "organization_pkey" ON "neon_auth"."organization" ("id");
CREATE UNIQUE INDEX "organization_slug_key" ON "neon_auth"."organization" ("slug");
CREATE UNIQUE INDEX "organization_slug_uidx" ON "neon_auth"."organization" ("slug");
CREATE UNIQUE INDEX "project_config_endpoint_id_key" ON "neon_auth"."project_config" ("endpoint_id");
CREATE UNIQUE INDEX "project_config_pkey" ON "neon_auth"."project_config" ("id");
CREATE UNIQUE INDEX "session_pkey" ON "neon_auth"."session" ("id");
CREATE UNIQUE INDEX "session_token_key" ON "neon_auth"."session" ("token");
CREATE INDEX "session_userId_idx" ON "neon_auth"."session" ("userId");
CREATE UNIQUE INDEX "user_email_key" ON "neon_auth"."user" ("email");
CREATE UNIQUE INDEX "user_pkey" ON "neon_auth"."user" ("id");
CREATE INDEX "verification_identifier_idx" ON "neon_auth"."verification" ("identifier");
CREATE UNIQUE INDEX "verification_pkey" ON "neon_auth"."verification" ("id");
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "client_sessions" ADD CONSTRAINT "client_sessions_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE;
ALTER TABLE "clients" ADD CONSTRAINT "clients_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE SET NULL;
ALTER TABLE "daily_summaries" ADD CONSTRAINT "daily_summaries_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "debts"("id") ON DELETE CASCADE;
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "employees"("id");
ALTER TABLE "debts" ADD CONSTRAINT "debts_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id");
ALTER TABLE "debts" ADD CONSTRAINT "debts_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE SET NULL;
ALTER TABLE "debts" ADD CONSTRAINT "debts_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "employees" ADD CONSTRAINT "employees_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "losses" ADD CONSTRAINT "losses_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "stock_batches"("id") ON DELETE RESTRICT;
ALTER TABLE "losses" ADD CONSTRAINT "losses_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT;
ALTER TABLE "losses" ADD CONSTRAINT "losses_reported_by_fkey" FOREIGN KEY ("reported_by") REFERENCES "employees"("id");
ALTER TABLE "losses" ADD CONSTRAINT "losses_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "managers" ADD CONSTRAINT "managers_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL;
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT;
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "employees"("id");
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_changed_by_fkey" FOREIGN KEY ("changed_by") REFERENCES "employees"("id");
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id");
ALTER TABLE "orders" ADD CONSTRAINT "orders_parent_order_id_fkey" FOREIGN KEY ("parent_order_id") REFERENCES "orders"("id");
ALTER TABLE "orders" ADD CONSTRAINT "orders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "products" ADD CONSTRAINT "products_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "push_tokens" ADD CONSTRAINT "push_tokens_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "renewal_codes" ADD CONSTRAINT "renewal_codes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "managers"("id");
ALTER TABLE "renewal_codes" ADD CONSTRAINT "renewal_codes_used_by_store_id_fkey" FOREIGN KEY ("used_by_store_id") REFERENCES "stores"("id");
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "employees"("id");
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_sale_id_fkey" FOREIGN KEY ("sale_id") REFERENCES "sales"("id") ON DELETE RESTRICT;
ALTER TABLE "sale_payments" ADD CONSTRAINT "sale_payments_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "sales" ADD CONSTRAINT "sales_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "stock_batches"("id") ON DELETE RESTRICT;
ALTER TABLE "sales" ADD CONSTRAINT "sales_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id");
ALTER TABLE "sales" ADD CONSTRAINT "sales_debt_id_fkey" FOREIGN KEY ("debt_id") REFERENCES "debts"("id") ON DELETE SET NULL;
ALTER TABLE "sales" ADD CONSTRAINT "sales_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id");
ALTER TABLE "sales" ADD CONSTRAINT "sales_manager_id_fkey" FOREIGN KEY ("manager_id") REFERENCES "managers"("id");
ALTER TABLE "sales" ADD CONSTRAINT "sales_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id");
ALTER TABLE "sales" ADD CONSTRAINT "sales_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT;
ALTER TABLE "sales" ADD CONSTRAINT "sales_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT;
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_received_by_fkey" FOREIGN KEY ("received_by") REFERENCES "employees"("id");
ALTER TABLE "stock_batches" ADD CONSTRAINT "stock_batches_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "stock_batches"("id");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id");
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT;
ALTER TABLE "stock_movements" ADD CONSTRAINT "stock_movements_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "store_order_settings" ADD CONSTRAINT "store_order_settings_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE;
ALTER TABLE "subscription_orders" ADD CONSTRAINT "subscription_orders_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE RESTRICT;
ALTER TABLE "neon_auth"."account" ADD CONSTRAINT "account_userId_fkey" FOREIGN KEY ("userId") REFERENCES "neon_auth"."user"("id") ON DELETE CASCADE;
ALTER TABLE "neon_auth"."invitation" ADD CONSTRAINT "invitation_inviterId_fkey" FOREIGN KEY ("inviterId") REFERENCES "neon_auth"."user"("id") ON DELETE CASCADE;
ALTER TABLE "neon_auth"."invitation" ADD CONSTRAINT "invitation_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "neon_auth"."organization"("id") ON DELETE CASCADE;
ALTER TABLE "neon_auth"."member" ADD CONSTRAINT "member_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "neon_auth"."organization"("id") ON DELETE CASCADE;
ALTER TABLE "neon_auth"."member" ADD CONSTRAINT "member_userId_fkey" FOREIGN KEY ("userId") REFERENCES "neon_auth"."user"("id") ON DELETE CASCADE;
ALTER TABLE "neon_auth"."session" ADD CONSTRAINT "session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "neon_auth"."user"("id") ON DELETE CASCADE;