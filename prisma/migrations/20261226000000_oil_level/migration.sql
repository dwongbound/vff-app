-- AlterTable
ALTER TABLE "checkouts" ADD COLUMN "oilHot" BOOLEAN;

-- AlterTable
ALTER TABLE "flights" ADD COLUMN "oilHot" BOOLEAN,
ADD COLUMN "oilQuarts" DOUBLE PRECISION;
