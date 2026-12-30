ALTER TABLE "bookings" DROP CONSTRAINT "bookings_ticketCode_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "bookings_session_ticket_uq" ON "bookings" USING btree ("session_id","ticket_code");