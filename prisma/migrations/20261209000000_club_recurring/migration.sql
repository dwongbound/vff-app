-- AlterEnum (append only: Postgres sorts an enum by declaration order)
ALTER TYPE "ChargeKind" ADD VALUE 'CLUB_RECURRING';

-- AlterTable
ALTER TABLE "recurring_charges" ADD COLUMN "aircraftId" TEXT,
ADD COLUMN "club" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "charges" ADD COLUMN "clubRuleKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "charges_clubRuleKey_key" ON "charges"("clubRuleKey");

-- AddForeignKey
ALTER TABLE "recurring_charges" ADD CONSTRAINT "recurring_charges_aircraftId_fkey" FOREIGN KEY ("aircraftId") REFERENCES "aircraft"("id") ON DELETE SET NULL ON UPDATE CASCADE;
