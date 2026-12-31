-- CreateTable
CREATE TABLE "audit_oks" (
    "id" TEXT NOT NULL,
    "aircraftId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_oks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "audit_oks_aircraftId_key_key" ON "audit_oks"("aircraftId", "key");

-- AddForeignKey
ALTER TABLE "audit_oks" ADD CONSTRAINT "audit_oks_aircraftId_fkey" FOREIGN KEY ("aircraftId") REFERENCES "aircraft"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_oks" ADD CONSTRAINT "audit_oks_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
