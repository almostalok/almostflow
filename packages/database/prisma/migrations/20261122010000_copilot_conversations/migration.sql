CREATE TABLE "CopilotConversation" (
    "userId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CopilotConversation_pkey" PRIMARY KEY ("userId", "id"),
    CONSTRAINT "CopilotConversation_userId_fkey" FOREIGN KEY ("userId")
        REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "CopilotTurn" (
    "userId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "prompt" TEXT NOT NULL,
    "reply" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CopilotTurn_pkey" PRIMARY KEY ("userId", "conversationId", "id"),
    CONSTRAINT "CopilotTurn_userId_conversationId_fkey" FOREIGN KEY ("userId", "conversationId")
        REFERENCES "CopilotConversation"("userId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CopilotTurn_position_check" CHECK ("position" BETWEEN 1 AND 100)
);

CREATE INDEX "CopilotConversation_userId_updatedAt_id_idx" ON "CopilotConversation"("userId", "updatedAt", "id");
CREATE UNIQUE INDEX "CopilotTurn_userId_conversationId_position_key" ON "CopilotTurn"("userId", "conversationId", "position");
