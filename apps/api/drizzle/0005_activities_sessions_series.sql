CREATE TYPE "public"."activity_status" AS ENUM('draft', 'published', 'unpublished', 'archived');--> statement-breakpoint
CREATE TYPE "public"."series_frequency" AS ENUM('daily', 'weekly');--> statement-breakpoint
CREATE TYPE "public"."series_status" AS ENUM('active', 'ended');--> statement-breakpoint
CREATE TYPE "public"."session_status" AS ENUM('scheduled', 'cancelled', 'completed');--> statement-breakpoint
CREATE TABLE "activities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"category_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"status" "activity_status" DEFAULT 'draft' NOT NULL,
	"location_id" uuid,
	"price_minor" integer,
	"currency" text,
	"default_capacity" integer,
	"cover_media_id" uuid,
	"unpublished_by_admin" boolean DEFAULT false NOT NULL,
	"search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce("title", '') || ' ' || coalesce("description", ''))) STORED,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activities_price_ck" CHECK ("activities"."price_minor" IS NULL OR "activities"."price_minor" >= 0),
	CONSTRAINT "activities_price_currency_ck" CHECK (("activities"."price_minor" IS NULL) = ("activities"."currency" IS NULL)),
	CONSTRAINT "activities_currency_ck" CHECK ("activities"."currency" IS NULL OR "activities"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "activities_capacity_ck" CHECK ("activities"."default_capacity" IS NULL OR "activities"."default_capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "activity_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"frequency" "series_frequency" NOT NULL,
	"interval" smallint DEFAULT 1 NOT NULL,
	"by_weekday" smallint[] DEFAULT '{}' NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"local_start_time" text NOT NULL,
	"duration_minutes" integer NOT NULL,
	"timezone" text NOT NULL,
	"capacity" integer,
	"location_id" uuid,
	"status" "series_status" DEFAULT 'active' NOT NULL,
	"generated_until" date,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_series_interval_ck" CHECK ("activity_series"."interval" BETWEEN 1 AND 4),
	CONSTRAINT "activity_series_duration_ck" CHECK ("activity_series"."duration_minutes" BETWEEN 15 AND 1440),
	CONSTRAINT "activity_series_time_ck" CHECK ("activity_series"."local_start_time" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
	CONSTRAINT "activity_series_capacity_ck" CHECK ("activity_series"."capacity" IS NULL OR "activity_series"."capacity" > 0)
);
--> statement-breakpoint
CREATE TABLE "activity_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"activity_id" uuid NOT NULL,
	"series_id" uuid,
	"series_slot" date,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"location_id" uuid,
	"capacity" integer NOT NULL,
	"reserved_count" integer DEFAULT 0 NOT NULL,
	"status" "session_status" DEFAULT 'scheduled' NOT NULL,
	"cancelled_reason" text,
	"series_overridden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "activity_sessions_capacity_ck" CHECK ("activity_sessions"."capacity" > 0),
	CONSTRAINT "activity_sessions_reserved_ck" CHECK ("activity_sessions"."reserved_count" BETWEEN 0 AND "activity_sessions"."capacity"),
	CONSTRAINT "activity_sessions_time_ck" CHECK ("activity_sessions"."ends_at" > "activity_sessions"."starts_at")
);
--> statement-breakpoint
ALTER TABLE "clubs" ADD COLUMN "search_vector" "tsvector" GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, coalesce("name", '') || ' ' || coalesce("description", ''))) STORED;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_location_id_club_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."club_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_cover_media_id_media_id_fk" FOREIGN KEY ("cover_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activities" ADD CONSTRAINT "activities_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_series" ADD CONSTRAINT "activity_series_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_series" ADD CONSTRAINT "activity_series_location_id_club_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."club_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_sessions" ADD CONSTRAINT "activity_sessions_activity_id_activities_id_fk" FOREIGN KEY ("activity_id") REFERENCES "public"."activities"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_sessions" ADD CONSTRAINT "activity_sessions_series_id_activity_series_id_fk" FOREIGN KEY ("series_id") REFERENCES "public"."activity_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_sessions" ADD CONSTRAINT "activity_sessions_location_id_club_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."club_locations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "activities_club_idx" ON "activities" USING btree ("club_id","status","created_at");--> statement-breakpoint
CREATE INDEX "activities_published_category_idx" ON "activities" USING btree ("category_id") WHERE "activities"."status" = 'published';--> statement-breakpoint
CREATE INDEX "activities_search_idx" ON "activities" USING gin ("search_vector") WHERE "activities"."status" = 'published';--> statement-breakpoint
CREATE INDEX "activity_series_activity_idx" ON "activity_series" USING btree ("activity_id");--> statement-breakpoint
CREATE INDEX "activity_series_active_idx" ON "activity_series" USING btree ("generated_until") WHERE "activity_series"."status" = 'active';--> statement-breakpoint
CREATE INDEX "activity_sessions_activity_idx" ON "activity_sessions" USING btree ("activity_id","starts_at");--> statement-breakpoint
CREATE INDEX "activity_sessions_upcoming_idx" ON "activity_sessions" USING btree ("starts_at") WHERE "activity_sessions"."status" = 'scheduled';--> statement-breakpoint
CREATE UNIQUE INDEX "activity_sessions_series_slot_uq" ON "activity_sessions" USING btree ("series_id","series_slot") WHERE "activity_sessions"."series_id" IS NOT NULL;--> statement-breakpoint
CREATE INDEX "clubs_search_idx" ON "clubs" USING gin ("search_vector");