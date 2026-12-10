-- AlterTable
ALTER TABLE "Player" ADD COLUMN     "teamDbId" TEXT,
ADD COLUMN     "teamName" TEXT NOT NULL DEFAULT '';

-- CreateTable
CREATE TABLE "Team" (
    "id" TEXT NOT NULL,
    "matchId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "normalizedName" TEXT NOT NULL,
    "joinCode" TEXT NOT NULL,
    "badgeId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Team_matchId_idx" ON "Team"("matchId");

-- CreateIndex
CREATE UNIQUE INDEX "Team_matchId_normalizedName_key" ON "Team"("matchId", "normalizedName");

-- CreateIndex
CREATE UNIQUE INDEX "Team_matchId_joinCode_key" ON "Team"("matchId", "joinCode");

-- AddForeignKey
ALTER TABLE "Team" ADD CONSTRAINT "Team_matchId_fkey" FOREIGN KEY ("matchId") REFERENCES "Match"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Player" ADD CONSTRAINT "Player_teamDbId_fkey" FOREIGN KEY ("teamDbId") REFERENCES "Team"("id") ON DELETE SET NULL ON UPDATE CASCADE;
