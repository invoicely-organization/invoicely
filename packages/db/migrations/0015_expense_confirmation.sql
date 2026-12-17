-- The confirmation of an expense. The expense remembers that it was confirmed at some time: such an expense is never
-- deleted or moved to another company, it is corrected or rejected.
ALTER TABLE "app"."documents" ADD COLUMN "ever_confirmed" boolean DEFAULT false NOT NULL;