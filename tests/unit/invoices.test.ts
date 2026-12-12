import { describe, expect, it } from "vitest";
import {
  invoiceAddress,
  invoiceFor,
  invoiceLines,
  isInvoiceScope,
  scopeLabel,
  type InvoiceCharge,
} from "@/lib/invoices";
import { NOTHING_DUE_INSTRUCTIONS, PAYBACK_INSTRUCTIONS, PAYMENT_INSTRUCTIONS, statementPdf, statementTotals } from "@/lib/invoicePdf";

function line(over: Partial<InvoiceCharge>): InvoiceCharge {
  return {
    kind: "FLIGHT",
    amountCents: 10000,
    description: "1.0 tach hr",
    period: "2026-09",
    incurredOn: "2026-09-10T19:00:00Z",
    voided: false,
    ...over,
  };
}

const base = {
  memberName: "Alex Rivera",
  officerName: "Robin Chen",
  financesUrl: "https://example.test/finances",
};

describe("isInvoiceScope / scopeLabel", () => {
  it("takes a month or all, nothing else", () => {
    expect(isInvoiceScope("2026-09")).toBe(true);
    expect(isInvoiceScope("all")).toBe(true);
    expect(isInvoiceScope("2026-13")).toBe(false);
    expect(isInvoiceScope("")).toBe(false);
    expect(isInvoiceScope(null)).toBe(false);
  });
  it("names the scope", () => {
    expect(scopeLabel("2026-09")).toBe("September 2026");
    expect(scopeLabel("all")).toBe("All activity");
  });
});

describe("invoiceLines", () => {
  const lines = [
    line({ description: "late", incurredOn: "2026-09-20T12:00:00Z" }),
    line({ description: "early", incurredOn: "2026-09-02T12:00:00Z" }),
    line({ description: "voided", voided: true }),
    line({ description: "august", period: "2026-08", incurredOn: "2026-08-05T12:00:00Z" }),
  ];
  it("a month keeps its standing lines, oldest first", () => {
    expect(invoiceLines("2026-09", lines).map((l) => l.description)).toEqual(["early", "late"]);
  });
  it("all time keeps every standing line", () => {
    expect(invoiceLines("all", lines).map((l) => l.description)).toEqual(["august", "early", "late"]);
  });
});

/** The PDF's bytes as text: streams are uncompressed, so the words are in there. */
function pdfText(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("latin1");
}

describe("invoiceFor", () => {
  it("still makes a $0.00 statement when the scope has nothing in it", () => {
    const month = invoiceFor({ ...base, scope: "2026-10", charges: [line({})], balanceDueCents: 0 });
    expect(month.amountDueCents).toBe(0);
    expect(month.lineCount).toBe(0);
    expect(month.text).toContain(NOTHING_DUE_INSTRUCTIONS);
    expect(month.text).not.toContain(PAYMENT_INSTRUCTIONS);
    expect(pdfText(month.attachment.content)).toContain("No lines on this statement.");
    const all = invoiceFor({
      ...base,
      scope: "all",
      charges: [],
      balanceDueCents: 0,
    });
    expect(all.amountDueCents).toBe(0);
  });

  it("puts the money in an attached PDF and none of it in the email", () => {
    const inv = invoiceFor(
      {
        ...base,
        scope: "2026-09",
        charges: [
          line({ amountCents: 15000 }),
          line({ kind: "FUEL_CREDIT", amountCents: -4000, description: "Fuel" }),
          line({ kind: "PAYMENT", amountCents: -5000, description: "Payment received" }),
        ],
        balanceDueCents: 6000,
      },
      new Date("2026-10-01T18:00:00Z")
    )!;
    expect(inv.amountDueCents).toBe(6000);
    expect(inv.lineCount).toBe(3);
    expect(inv.subject).toBe("VFF Flying Club statement for September 2026");
    expect(inv.text).toContain("Hi Alex,");
    expect(inv.text).toContain("Attached is your VFF Flying Club statement for September 2026.");
    expect(inv.text).not.toMatch(/\$\d/);
    expect(inv.html).not.toMatch(/\$\d/);
    expect(inv.attachment.filename).toBe("VFF statement 2026-09 - Alex Rivera.pdf");
    const pdf = pdfText(inv.attachment.content);
    expect(pdf.startsWith("%PDF-1.4")).toBe(true);
    expect(pdf).toContain("(Alex Rivera)");
    expect(pdf).toContain("(-$60.00)");
    expect(pdf).toContain("(Payment)");
    expect(pdf).not.toContain("(STATUS)");
  });

  it("tells the member how to pay, in the email and on the PDF", () => {
    const inv = invoiceFor({ ...base, scope: "2026-09", charges: [line({})], balanceDueCents: 10000 })!;
    expect(PAYMENT_INSTRUCTIONS).toBe(
      "Please Zelle @vardafreeflyers. Balances automatically roll over to the next month."
    );
    expect(inv.text).toContain(PAYMENT_INSTRUCTIONS);
    expect(inv.html).toContain("Please Zelle @vardafreeflyers");
    expect(inv.text).toContain("Questions? Contact the finance officer.");
    expect(inv.text).not.toMatch(/reply to/i);
    expect(pdfText(inv.attachment.content)).toContain("(Questions? Contact the finance officer.)");
    expect(pdfText(inv.attachment.content)).toContain("(How to pay)");
  });

  it("leads with the month's own amount and puts the total balance under it, as of the send date", () => {
    const inv = invoiceFor(
      { ...base, scope: "2026-09", charges: [line({})], previousBalanceCents: 15000, balanceDueCents: 25000 },
      new Date("2026-10-01T18:00:00Z")
    )!;
    expect(inv.amountDueCents).toBe(10000);
    const pdf = pdfText(inv.attachment.content);
    expect(pdf).toContain("(CREDIT)");
    expect(pdf).toContain("(-$100.00)");
    expect(pdf).toContain("(Total balance -$250.00)");
    expect(pdf).toContain("(as of Oct 1, 2026)");
  });

  it("asks a member to pay when the month is a credit but the total is owed", () => {
    const inv = invoiceFor({
      ...base,
      scope: "2026-09",
      charges: [line({ kind: "REIMBURSEMENT", amountCents: -4000, description: "Oil" })],
      previousBalanceCents: 20000,
      balanceDueCents: 16000,
    })!;
    expect(inv.amountDueCents).toBe(-4000);
    expect(inv.text).toContain(PAYMENT_INSTRUCTIONS);
    const pdf = pdfText(inv.attachment.content);
    expect(pdf).toContain("(+$40.00)");
    expect(pdf).toContain("(How to pay)");
  });

  it("says a credit in words rather than as a negative amount due", () => {
    const inv = invoiceFor({
      ...base,
      scope: "2026-09",
      charges: [line({ kind: "REIMBURSEMENT", amountCents: -4000, description: "Oil" })],
      balanceDueCents: -4000,
    })!;
    const pdf = pdfText(inv.attachment.content);
    expect(pdf).toContain("(CREDIT)");
    expect(pdf).toContain("(+$40.00)");
    expect(pdf).toContain("(Total balance +$40.00)");
  });

  it("tells a member who is owed money how they get paid, not how to pay", () => {
    const inv = invoiceFor({
      ...base,
      scope: "2026-09",
      charges: [line({ kind: "REIMBURSEMENT", amountCents: -4000, description: "Oil" })],
      balanceDueCents: -4000,
    })!;
    expect(PAYBACK_INSTRUCTIONS).toBe(
      "The finance officer will pay this back to you. Balances automatically roll over to the next month."
    );
    expect(inv.text).toContain(PAYBACK_INSTRUCTIONS);
    expect(inv.html).toContain(PAYBACK_INSTRUCTIONS);
    expect(inv.text).not.toContain("Zelle");
    expect(inv.html).not.toContain("Zelle");
    const pdf = pdfText(inv.attachment.content);
    expect(pdf).toContain("(Getting paid back)");
    expect(pdf).not.toContain("(How to pay)");
    expect(pdf).not.toContain("Zelle");
  });

  it("groups the all-time statement by month", () => {
    const inv = invoiceFor({
      ...base,
      scope: "all",
      charges: [line({ period: "2026-08", incurredOn: "2026-08-05T12:00:00Z" }), line({})],
      balanceDueCents: 20000,
    })!;
    expect(inv.subject).toBe("VFF Flying Club: what you owe the club");
    expect(inv.attachment.filename).toBe("VFF account - Alex Rivera.pdf");
    const pdf = pdfText(inv.attachment.content);
    expect(pdf.indexOf("(August 2026)")).toBeGreaterThan(-1);
    expect(pdf.indexOf("(August 2026)")).toBeLessThan(pdf.indexOf("(September 2026)"));
    expect(pdf).toContain("(-$200.00)");
  });

  it("escapes everything typed into the HTML", () => {
    const inv = invoiceFor({
      ...base,
      memberName: "<b>Eve</b>",
      scope: "2026-09",
      charges: [line({ description: `<img src=x onerror="alert(1)">` })],
      balanceDueCents: 10000,
    })!;
    expect(inv.html).not.toContain("<b>Eve");
    expect(inv.html).toContain("&lt;b&gt;Eve");
  });
});

describe("statementTotals", () => {
  it("is previous + charges − owed − payments", () => {
    const t = statementTotals(
      [
        { amountCents: 25000, payment: false },
        { amountCents: -4000, payment: false },
        { amountCents: -15000, payment: true },
        { amountCents: 2000, payment: true },
      ],
      5000
    );
    expect(t).toEqual({
      previousCents: 5000,
      chargedCents: 25000,
      owedCents: 4000,
      paymentsCents: 13000,
      monthCents: 25000 - 4000 - 13000,
      dueCents: 5000 + 25000 - 4000 - 13000,
    });
  });

  it("is the running balance when there's no earlier month", () => {
    expect(statementTotals([{ amountCents: 15000, payment: false }]).dueCents).toBe(15000);
  });
});

it("carries the balance from earlier months into a month's amount due", () => {
  const inv = invoiceFor({
    ...base,
    scope: "2026-09",
    charges: [line({})],
    previousBalanceCents: 2500,
    balanceDueCents: 12500,
  });
  expect(inv.amountDueCents).toBe(10000);
  expect(pdfText(inv.attachment.content)).toContain("(Total balance -$125.00)");
  expect(pdfText(inv.attachment.content)).toContain("(Previous balance)");
});

describe("statementPdf", () => {
  const statement = {
    title: "Statement for September 2026",
    label: "September 2026",
    grouped: false,
    memberName: "Alex Rivera",
    balanceDueCents: null,
    previousBalanceCents: 0,
    financesUrl: "https://example.test/finances",
    issuedOn: new Date("2026-10-01T18:00:00Z"),
  };

  it("shows a payment as a signed amount with no status tag", () => {
    const pdf = pdfText(
      statementPdf({
        ...statement,
        rows: [
          { date: "Sep 1", month: "2026-09", what: "Zelle", kind: "Payment", amountCents: -25000, payment: true },
          { date: "Sep 2", month: "2026-09", what: "Paid out", kind: "Payment", amountCents: 4000, payment: true },
        ],
      })
    );
    expect(pdf).toContain("(+$250.00)");
    expect(pdf).toContain("($40.00)");
    expect(pdf).not.toContain("(PAID OUT)");
    expect(pdf).not.toContain("(PAID)");
    for (const label of ["Charges", "Reimbursements", "Payments"]) {
      expect(pdf).toContain(`(${label})`);
    }
  });

  it("runs a long statement onto more pages with numbered footers", () => {
    const rows = Array.from({ length: 40 }, (_, i) => ({
      date: `Sep ${i + 1}`,
      month: "2026-09",
      what: `Flight ${i}`,
      kind: "Flight time",
      amountCents: 10000,
      payment: false,
    }));
    const pdf = pdfText(statementPdf({ ...statement, rows }));
    expect(pdf).toMatch(/\/Count [2-9]/);
    expect(pdf).toContain("(Page 1 of ");
  });
});

describe("invoiceAddress", () => {
  it("prefers the email, falls back to an email-shaped username", () => {
    expect(invoiceAddress({ email: "a@x.org", username: "zzz" })).toBe("a@x.org");
    expect(invoiceAddress({ email: null, username: "b@x.org" })).toBe("b@x.org");
    expect(invoiceAddress({ email: null, username: "bob" })).toBeNull();
  });
});
