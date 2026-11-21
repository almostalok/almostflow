CREATE TABLE "Note" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "creationFingerprint" TEXT NOT NULL,
    CONSTRAINT "Note_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "Note_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Note_version_check" CHECK ("version" > 0)
);

CREATE TABLE "NoteRevision" (
    "userId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "version" BIGINT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "savedAt" TIMESTAMPTZ(3) NOT NULL,
    "restoredFromVersion" BIGINT,
    CONSTRAINT "NoteRevision_pkey" PRIMARY KEY ("userId", "noteId", "version"),
    CONSTRAINT "NoteRevision_userId_noteId_fkey" FOREIGN KEY ("userId", "noteId")
        REFERENCES "Note"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NoteRevision_version_check" CHECK (
      "version" > 0 AND ("restoredFromVersion" IS NULL OR "restoredFromVersion" BETWEEN 1 AND "version" - 1)
    )
);

CREATE INDEX "Note_userId_updatedAt_id_idx" ON "Note"("userId", "updatedAt", "id");

CREATE FUNCTION reject_note_revision_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Note revisions are immutable' USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER "NoteRevision_immutable"
    BEFORE UPDATE ON "NoteRevision"
    FOR EACH ROW EXECUTE FUNCTION reject_note_revision_update();
