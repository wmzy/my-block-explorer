CREATE TABLE "metadata_packs" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"installed_at" "TIMESTAMP_MS" DEFAULT now() NOT NULL,
	"updated_at" "TIMESTAMP_MS" DEFAULT now() NOT NULL,
	"item_count" integer DEFAULT 0 NOT NULL,
	"source_url" text,
	"license" varchar(64),
	"details" text
);
--> statement-breakpoint
CREATE TABLE "phishing_addresses" (
	"address" char(42) PRIMARY KEY NOT NULL,
	"chain_id" integer NOT NULL,
	"tag" varchar(128),
	"labels" varchar(64),
	"updated_at" "TIMESTAMP_MS" DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE "token_logo_index" (
	"chain_id" integer NOT NULL,
	"address" char(42) NOT NULL,
	"logo_uri" text NOT NULL,
	"updated_at" "TIMESTAMP_MS" DEFAULT now(),
	CONSTRAINT "token_logo_index_chain_id_address_pk" PRIMARY KEY("chain_id","address")
);
