-- CreateEnum
CREATE TYPE "VorCheckKind" AS ENUM ('VOT', 'GROUND', 'AIRBORNE', 'DUAL_VOR');

-- AlterTable
ALTER TABLE "aircraft" ADD COLUMN     "navDatabaseFrom" DATE;

-- CreateTable
CREATE TABLE "vor_checks" (
    "id" TEXT NOT NULL,
    "aircraftId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "checkedOn" DATE NOT NULL,
    "kind" "VorCheckKind" NOT NULL,
    "place" TEXT NOT NULL,
    "errorDeg" DOUBLE PRECISION NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vor_checks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "vor_checks_aircraftId_checkedOn_idx" ON "vor_checks"("aircraftId", "checkedOn");

-- AddForeignKey
ALTER TABLE "vor_checks" ADD CONSTRAINT "vor_checks_aircraftId_fkey" FOREIGN KEY ("aircraftId") REFERENCES "aircraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vor_checks" ADD CONSTRAINT "vor_checks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

