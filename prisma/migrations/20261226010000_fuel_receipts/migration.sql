-- AlterTable
ALTER TABLE "photos" ADD COLUMN     "receipt" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "servicingId" TEXT;

-- CreateIndex
CREATE INDEX "photos_servicingId_idx" ON "photos"("servicingId");

-- AddForeignKey
ALTER TABLE "photos" ADD CONSTRAINT "photos_servicingId_fkey" FOREIGN KEY ("servicingId") REFERENCES "servicing"("id") ON DELETE CASCADE ON UPDATE CASCADE;

