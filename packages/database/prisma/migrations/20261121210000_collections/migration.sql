CREATE TABLE "Collection" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "version" BIGINT NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deletedAt" TIMESTAMPTZ(3),
    "originalTitle" TEXT NOT NULL,
    CONSTRAINT "Collection_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "Collection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Collection_version_check" CHECK ("version" > 0)
);

CREATE TABLE "CollectionNote" (
    "userId" UUID NOT NULL,
    "collectionId" UUID NOT NULL,
    "noteId" UUID NOT NULL,
    CONSTRAINT "CollectionNote_pkey" PRIMARY KEY ("userId", "collectionId", "noteId"),
    CONSTRAINT "CollectionNote_userId_collectionId_fkey" FOREIGN KEY ("userId", "collectionId")
        REFERENCES "Collection"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CollectionNote_userId_noteId_fkey" FOREIGN KEY ("userId", "noteId")
        REFERENCES "Note"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "Collection_userId_updatedAt_id_idx" ON "Collection"("userId", "updatedAt", "id");
CREATE INDEX "CollectionNote_userId_noteId_idx" ON "CollectionNote"("userId", "noteId");
