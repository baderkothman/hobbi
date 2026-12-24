ALTER TYPE "public"."notification_type" ADD VALUE 'club.suspended';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'club.restored';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'activity.unpublished';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'content.removed';--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "removed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "removed_by" uuid;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_removed_by_users_id_fk" FOREIGN KEY ("removed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;