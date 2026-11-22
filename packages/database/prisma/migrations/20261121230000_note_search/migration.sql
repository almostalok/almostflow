-- Index only active, searchable notes. Keep this expression in sync with NoteController.search.
CREATE INDEX "Note_active_search_idx" ON "Note" USING GIN (
    to_tsvector('pg_catalog.simple'::regconfig, "title" || ' ' || "body")
) WHERE "deletedAt" IS NULL;
