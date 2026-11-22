CREATE TABLE "NoteAttachment" (
    "userId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "fileName" TEXT NOT NULL,
    "mediaType" TEXT NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    CONSTRAINT "NoteAttachment_pkey" PRIMARY KEY ("userId", "noteId", "id"),
    CONSTRAINT "NoteAttachment_userId_noteId_fkey" FOREIGN KEY ("userId", "noteId")
        REFERENCES "Note"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NoteAttachment_sizeBytes_check" CHECK ("sizeBytes" BETWEEN 1 AND 5242880),
    CONSTRAINT "NoteAttachment_mediaType_check" CHECK ("mediaType" IN ('image/png', 'image/jpeg', 'application/pdf'))
);

CREATE TABLE "NoteAttachmentFixtureObject" (
    "userId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    "attachmentId" UUID NOT NULL,
    "content" BYTEA NOT NULL,
    CONSTRAINT "NoteAttachmentFixtureObject_pkey" PRIMARY KEY ("userId", "noteId", "attachmentId"),
    CONSTRAINT "NoteAttachmentFixtureObject_attachment_fkey" FOREIGN KEY ("userId", "noteId", "attachmentId")
        REFERENCES "NoteAttachment"("userId", "noteId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "NoteAttachmentFixtureObject_content_check" CHECK (octet_length("content") BETWEEN 1 AND 5242880)
);
