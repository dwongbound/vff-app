-- AlterEnum (append only: Postgres sorts an enum by declaration order)
ALTER TYPE "ChargeKind" ADD VALUE 'PAYMENT';

-- AlterTable
ALTER TABLE "photos" ADD COLUMN "chargeId" TEXT;

-- CreateIndex
CREATE INDEX "photos_chargeId_idx" ON "photos"("chargeId");

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "charges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
