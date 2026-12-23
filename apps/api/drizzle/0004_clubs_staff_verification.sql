CREATE TYPE "public"."club_permission" AS ENUM('club.profile', 'activities.manage', 'bookings.manage', 'community.moderate', 'messaging', 'campaigns.manage', 'analytics.view', 'exports.download');--> statement-breakpoint
CREATE TYPE "public"."club_status" AS ENUM('active', 'suspended');--> statement-breakpoint
CREATE TYPE "public"."invitation_status" AS ENUM('pending', 'accepted', 'revoked', 'expired');--> statement-breakpoint
CREATE TYPE "public"."membership_mode" AS ENUM('open', 'approval');--> statement-breakpoint
CREATE TYPE "public"."staff_role" AS ENUM('owner', 'manager');--> statement-breakpoint
CREATE TYPE "public"."subscription_status" AS ENUM('inactive', 'active', 'past_due', 'canceled');--> statement-breakpoint
CREATE TYPE "public"."verification_document_type" AS ENUM('business_registration', 'identity', 'proof_of_address', 'other');--> statement-breakpoint
CREATE TYPE "public"."verification_request_status" AS ENUM('submitted', 'needs_info', 'approved', 'rejected', 'withdrawn');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('unverified', 'pending', 'needs_info', 'verified', 'rejected');--> statement-breakpoint
CREATE TABLE "club_locations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"name" text NOT NULL,
	"address_line1" text NOT NULL,
	"address_line2" text,
	"city" text NOT NULL,
	"region" text,
	"postal_code" text,
	"country_code" text NOT NULL,
	"lat" numeric(9, 6) NOT NULL,
	"lng" numeric(9, 6) NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_locations_country_ck" CHECK ("club_locations"."country_code" ~ '^[A-Z]{2}$'),
	CONSTRAINT "club_locations_lat_ck" CHECK ("club_locations"."lat" BETWEEN -90 AND 90),
	CONSTRAINT "club_locations_lng_ck" CHECK ("club_locations"."lng" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE TABLE "club_manager_invitations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"email" text NOT NULL,
	"permissions" "club_permission"[] DEFAULT '{}' NOT NULL,
	"token_hash" text NOT NULL,
	"status" "invitation_status" DEFAULT 'pending' NOT NULL,
	"invited_by" uuid,
	"accepted_by" uuid,
	"expires_at" timestamp with time zone NOT NULL,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_settings" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"membership_mode" "membership_mode" DEFAULT 'approval' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_staff" (
	"club_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "staff_role" NOT NULL,
	"permissions" "club_permission"[] DEFAULT '{}' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_staff_club_id_user_id_pk" PRIMARY KEY("club_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "club_subscriptions" (
	"club_id" uuid PRIMARY KEY NOT NULL,
	"status" "subscription_status" DEFAULT 'inactive' NOT NULL,
	"current_period_end" timestamp with time zone,
	"cancel_at_period_end" boolean DEFAULT false NOT NULL,
	"provider" text,
	"provider_ref" text,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "club_verification_documents" (
	"request_id" uuid NOT NULL,
	"media_id" uuid NOT NULL,
	"type" "verification_document_type" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "club_verification_documents_request_id_media_id_pk" PRIMARY KEY("request_id","media_id")
);
--> statement-breakpoint
CREATE TABLE "club_verification_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"club_id" uuid NOT NULL,
	"status" "verification_request_status" DEFAULT 'submitted' NOT NULL,
	"notes" text,
	"response_note" text,
	"info_request_note" text,
	"decision_note" text,
	"submitted_by" uuid,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "clubs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"status" "club_status" DEFAULT 'active' NOT NULL,
	"verification_status" "verification_status" DEFAULT 'unverified' NOT NULL,
	"contact_email" text,
	"contact_phone" text,
	"website" text,
	"logo_media_id" uuid,
	"cover_media_id" uuid,
	"created_by" uuid,
	"suspended_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "clubs_slug_ck" CHECK ("clubs"."slug" ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
--> statement-breakpoint
ALTER TABLE "club_locations" ADD CONSTRAINT "club_locations_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_manager_invitations" ADD CONSTRAINT "club_manager_invitations_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_manager_invitations" ADD CONSTRAINT "club_manager_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_manager_invitations" ADD CONSTRAINT "club_manager_invitations_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_settings" ADD CONSTRAINT "club_settings_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_staff" ADD CONSTRAINT "club_staff_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_staff" ADD CONSTRAINT "club_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_subscriptions" ADD CONSTRAINT "club_subscriptions_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_subscriptions" ADD CONSTRAINT "club_subscriptions_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_verification_documents" ADD CONSTRAINT "club_verification_documents_request_id_club_verification_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."club_verification_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_verification_documents" ADD CONSTRAINT "club_verification_documents_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_verification_requests" ADD CONSTRAINT "club_verification_requests_club_id_clubs_id_fk" FOREIGN KEY ("club_id") REFERENCES "public"."clubs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_verification_requests" ADD CONSTRAINT "club_verification_requests_submitted_by_users_id_fk" FOREIGN KEY ("submitted_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "club_verification_requests" ADD CONSTRAINT "club_verification_requests_reviewed_by_users_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_logo_media_id_media_id_fk" FOREIGN KEY ("logo_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_cover_media_id_media_id_fk" FOREIGN KEY ("cover_media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clubs" ADD CONSTRAINT "clubs_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "club_locations_club_idx" ON "club_locations" USING btree ("club_id") WHERE "club_locations"."archived_at" IS NULL;--> statement-breakpoint
CREATE INDEX "club_locations_geo_idx" ON "club_locations" USING btree ("lat","lng");--> statement-breakpoint
CREATE UNIQUE INDEX "club_invitations_token_uq" ON "club_manager_invitations" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "club_invitations_one_pending_uq" ON "club_manager_invitations" USING btree ("club_id",lower("email")) WHERE "club_manager_invitations"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "club_invitations_club_idx" ON "club_manager_invitations" USING btree ("club_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "club_staff_one_owner_uq" ON "club_staff" USING btree ("club_id") WHERE "club_staff"."role" = 'owner';--> statement-breakpoint
CREATE INDEX "club_staff_user_idx" ON "club_staff" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "club_verification_one_open_uq" ON "club_verification_requests" USING btree ("club_id") WHERE "club_verification_requests"."status" IN ('submitted', 'needs_info');--> statement-breakpoint
CREATE INDEX "club_verification_queue_idx" ON "club_verification_requests" USING btree ("status","submitted_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "clubs_slug_uq" ON "clubs" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "clubs_status_idx" ON "clubs" USING btree ("status","verification_status");--> statement-breakpoint
ALTER TABLE "media" ADD CONSTRAINT "media_owner_club_id_clubs_id_fk" FOREIGN KEY ("owner_club_id") REFERENCES "public"."clubs"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "media_owner_club_idx" ON "media" USING btree ("owner_club_id") WHERE "media"."owner_club_id" IS NOT NULL;