CREATE TABLE "address_index_sources" (
	"chain_id" integer PRIMARY KEY NOT NULL,
	"base_url" varchar(500) NOT NULL,
	"host" varchar(255) NOT NULL,
	"created_at" "TIMESTAMP_MS" DEFAULT now(),
	"updated_at" "TIMESTAMP_MS" DEFAULT now()
);
