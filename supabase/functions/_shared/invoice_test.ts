import { assert, assertEquals, assertThrows } from "jsr:@std/assert@1";
import {
  buildInvoicePdf,
  financialYear,
  formatRs,
  invoiceFileName,
  invoiceLines,
  invoiceNumber,
  loadOwnInvoice,
  pdfText,
  sameState,
  sellerFromEnv,
  splitInclusive,
  type TaxInvoice,
} from "./invoice.ts";
import { invoiceGst, PLAN_BASE_PRICES, splitInclusiveGst, taxInvoiceRequest } from "./payments.ts";
import { GST_STATES, validateBuyerTax } from "../../../lib/gst-states.ts";

const seller = { name: "Seller Pvt Ltd", address: "1 Road\nPune 411001", gstin: "27ABCDE1234F1Z5", sac: "998314", state: "Maharashtra" };
const OWNER = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const invoice: TaxInvoice = {
  id: "11111111-1111-4111-8111-111111111111", user_id: OWNER, invoice_number: "SV/2026-27/0001",
  issued_at: "2026-12-24T08:00:00Z", payment_id: "pay_1", plan: "essential", billing_cycle: "monthly", amount: 159900,
  currency: "INR", paid_at: "2026-12-24T07:59:00Z", period_start: "2026-12-24T07:59:00Z", period_end: "2027-01-23T07:59:00Z",
  buyer_name: "Asha Rao", buyer_email: "asha@x.test", buyer_state: null, buyer_gstin: null,
};

Deno.test("GST is inside the price: taxable value = total / 1.18, rounded half up, and the parts add up", () => {
  // 1,599.00 / 1.18 = 1,355.0847... -> 1,355.08; GST 243.92.
  assertEquals(splitInclusive(159900, false), { total: 159900, taxable: 135508, gst: 24392, mode: "inter", cgst: 0, sgst: 0, igst: 24392 });
  assertEquals(splitInclusive(159900, true), { total: 159900, taxable: 135508, gst: 24392, mode: "intra", cgst: 12196, sgst: 12196, igst: 0 });
  assertEquals(splitInclusive(11800, true), { total: 11800, taxable: 10000, gst: 1800, mode: "intra", cgst: 900, sgst: 900, igst: 0 });
  // 0.59 / 1.18 = 0.50 exactly; 0.60 / 1.18 = 0.5084 -> 0.51; 1 paisa / 1.18 = 0.85 -> 1.
  assertEquals(splitInclusive(59, false).taxable, 50);
  assertEquals(splitInclusive(60, false).taxable, 51);
  assertEquals(splitInclusive(1, false), { total: 1, taxable: 1, gst: 0, mode: "inter", cgst: 0, sgst: 0, igst: 0 });
  // An odd number of GST paise: CGST takes the extra one, and nothing is lost.
  assertEquals(splitInclusive(399900, true), { total: 399900, taxable: 338898, gst: 61002, mode: "intra", cgst: 30501, sgst: 30501, igst: 0 });
  assertEquals(splitInclusive(100, true), { total: 100, taxable: 85, gst: 15, mode: "intra", cgst: 8, sgst: 7, igst: 0 });

  const amounts = [0, 1, 2, 58, 59, 117, 118, 119, 99999, 100000, ...Object.values(PLAN_BASE_PRICES).flatMap((p) => [p.monthly, p.yearly])];
  for (let n = 0; n < 3000; n++) amounts.push(n * 7919 + n);
  for (const total of amounts) {
    for (const intra of [true, false]) {
      const s = splitInclusive(total, intra);
      assertEquals(s.taxable + s.cgst + s.sgst + s.igst, total);
      assertEquals(s.cgst + s.sgst + s.igst, s.gst);
      // Half up, checked in whole numbers: |taxable x 118 - total x 100| <= 59.
      assert(Math.abs(s.taxable * 118 - total * 100) <= 59, String(total));
      assert(intra ? s.igst === 0 && s.cgst - s.sgst >= 0 && s.cgst - s.sgst <= 1 : s.cgst === 0 && s.sgst === 0);
      // The same figures as the ones saved with the payment.
      assertEquals({ base: s.taxable, gst: s.gst }, splitInclusiveGst(total));
      assertEquals(invoiceGst(total), { base_amount: s.taxable, gst_amount: s.gst, gst_percent: 18 });
    }
  }
  for (const bad of [-1, 1.5, NaN, Infinity, 1e15]) assertThrows(() => splitInclusive(bad, false));
});

Deno.test("CGST and SGST only when the buyer's state is known and is the seller's; otherwise IGST", () => {
  assert(sameState(" maharashtra ", "Maharashtra"));
  assert(!sameState("Karnataka", "Maharashtra"));
  assert(!sameState(null, "Maharashtra"));
  assert(!sameState("", ""));
  const label = (state: string | null) => invoiceLines({ ...invoice, buyer_state: state }, seller).rows.map((r) => r.join(" = "));
  assertEquals(label(null), ["Taxable value = Rs. 1,355.08", "IGST 18% = Rs. 243.92", "Total paid (GST included) = Rs. 1,599.00"]);
  assertEquals(label("Karnataka")[1], "IGST 18% = Rs. 243.92");
  assertEquals(label("Maharashtra"), [
    "Taxable value = Rs. 1,355.08", "CGST 9% = Rs. 121.96", "SGST 9% = Rs. 121.96", "Total paid (GST included) = Rs. 1,599.00",
  ]);
  assertThrows(() => invoiceLines({ ...invoice, currency: "USD" }, seller));
});

Deno.test("money text, invoice numbers and the financial year", () => {
  assertEquals([formatRs(0), formatRs(5), formatRs(159900), formatRs(13550847), formatRs(825480000)],
    ["Rs. 0.00", "Rs. 0.05", "Rs. 1,599.00", "Rs. 1,35,508.47", "Rs. 82,54,800.00"]);
  assertThrows(() => formatRs(1.5));
  assertEquals(invoiceNumber("2026-27", 1), "SV/2026-27/0001");
  assertEquals(invoiceNumber("2026-27", 12345), "SV/2026-27/12345");
  // The year changes at midnight India time on 1 April.
  assertEquals(financialYear(new Date("2026-12-24T00:00:00Z")), "2026-27");
  assertEquals(financialYear(new Date("2027-03-31T18:29:59Z")), "2026-27");
  assertEquals(financialYear(new Date("2027-03-31T18:30:00Z")), "2027-28");
  assertEquals(financialYear(new Date("2099-06-01T00:00:00Z")), "2099-00");
  assertEquals(invoiceFileName("SV/2026-27/0001"), "SocioVik-invoice-SV-2026-27-0001.pdf");
  assertEquals(sellerFromEnv(() => undefined), { name: "SocioVik", address: "", gstin: "", sac: "998314", state: "" });
  assertEquals(sellerFromEnv((n) => ({ INVOICE_SAC: "998315", INVOICE_GSTIN: " 27abcde1234f1z5 " } as Record<string, string>)[n]).gstin, "27ABCDE1234F1Z5");
});

Deno.test("PDF: is built for any name, with or without seller details", async () => {
  assertEquals(pdfText("আশা “Rao” – ₹5\n\u0000x"), '??? "Rao" - ?5 x');
  const pdf = await buildInvoicePdf({ ...invoice, buyer_name: "আশা Rao ₹ <b>", buyer_state: "Maharashtra", buyer_gstin: "27AAAAA0000A1Z5" }, seller);
  const text = new TextDecoder("latin1").decode(pdf);
  assert(text.startsWith("%PDF-"));
  assert(pdf.length > 1500 && pdf.length < 200_000);
  // Without a seller state or name the PDF is still made.
  const bare = await buildInvoicePdf({ ...invoice, buyer_name: null }, sellerFromEnv(() => undefined));
  assert(new TextDecoder("latin1").decode(bare).startsWith("%PDF-"));
});

/** A stand-in for the database client that applies the eq() filters it is given. */
function fakeDb(rows: TaxInvoice[]) {
  const seen: Record<string, string>[] = [];
  return {
    seen,
    from(table: string) {
      assertEquals(table, "tax_invoices");
      const filters: Record<string, string> = {};
      seen.push(filters);
      const q = {
        select: () => q,
        eq: (column: string, value: string) => (filters[column] = value, q),
        maybeSingle: () =>
          Promise.resolve({
            data: rows.find((r) => Object.entries(filters).every(([k, v]) => (r as unknown as Record<string, string>)[k] === v)) ?? null,
            error: null,
          }),
      };
      return q;
    },
  };
}

Deno.test("download: only the owner gets an invoice", async () => {
  const db = fakeDb([invoice]);
  assertEquals((await loadOwnInvoice(db, OWNER, invoice.id))?.invoice_number, "SV/2026-27/0001");
  assertEquals(await loadOwnInvoice(db, OTHER, invoice.id), null);
  assertEquals(await loadOwnInvoice(db, "", invoice.id), null);
  assertEquals(await loadOwnInvoice(db, OWNER, "22222222-2222-4222-8222-222222222222"), null);
  // Every read that reached the database asked for the caller's own rows.
  assert(db.seen.length === 3 && db.seen.every((f) => f.user_id === OWNER || f.user_id === OTHER));
  assertEquals(db.seen[1], { id: invoice.id, user_id: OTHER });
  // Not an id: the database is not asked at all.
  for (const bad of ["", "abc", `${invoice.id},user_id.neq.x`, "../x"]) assertEquals(await loadOwnInvoice(db, OWNER, bad), null);
  assertEquals(db.seen.length, 3);
  // Even a database that ignores the filter cannot hand over a foreign invoice.
  const leaky = { from: () => ({ select() { return this; }, eq() { return this; }, maybeSingle: () => Promise.resolve({ data: invoice, error: null }) }) };
  assertEquals(await loadOwnInvoice(leaky, OTHER, invoice.id), null);
});

Deno.test("an invoice is asked for only for a captured payment of a known subscription", () => {
  const event = (type: string, payment: Record<string, unknown> | null) => ({ event: type, payload: { payment: payment && { entity: payment } } });
  const pay = { id: "pay_1", status: "captured", created_at: 1_798_000_000 };
  const grant = { kind: "activate" as const, paymentId: "pay_1", paidAt: "x", periodStart: "2026-12-24T00:00:00.000Z", periodEnd: "2027-01-23T00:00:00.000Z" };
  assertEquals(taxInvoiceRequest(event("payment.captured", pay), { action: grant, subscriptionId: "s1" }), {
    p_payment_id: "pay_1", p_subscription_id: "s1", p_paid_at: new Date(1_798_000_000_000).toISOString(),
    p_period_start: grant.periodStart, p_period_end: grant.periodEnd,
  });
  // A repeat: the database decides, and the period is left to it.
  const repeat = taxInvoiceRequest(event("subscription.charged", pay), { action: { kind: "ignore", reason: "payment_already_applied" }, subscriptionId: "s1" });
  assertEquals([repeat?.p_payment_id, repeat?.p_period_start], ["pay_1", null]);
  const ignore = { kind: "ignore" as const, reason: "x" };
  assertEquals(taxInvoiceRequest(event("payment.captured", pay), { action: grant, subscriptionId: null }), null);
  assertEquals(taxInvoiceRequest(event("payment.failed", { ...pay, status: "failed" }), { action: ignore, subscriptionId: "s1" }), null);
  assertEquals(taxInvoiceRequest(event("payment.captured", { ...pay, status: "authorized" }), { action: ignore, subscriptionId: "s1" }), null);
  assertEquals(taxInvoiceRequest(event("invoice.paid", pay), { action: ignore, subscriptionId: "s1" }), null);
  assertEquals(taxInvoiceRequest(event("payment.captured", null), { action: ignore, subscriptionId: "s1" }), null);
});

const haryana = { ...seller, state: "Haryana", gstin: "06AAICE2238D1Z0" };
const pdfHex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0").toUpperCase()).join("");

/** The page content of a PDF, with its Flate streams unpacked, so drawn text can be searched. */
async function pdfContent(pdf: Uint8Array): Promise<string> {
  const raw = new TextDecoder("latin1").decode(pdf);
  let out = raw;
  for (const m of raw.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    const start = m.index! + m[0].indexOf(m[1]);
    const bytes = pdf.slice(start, start + m[1].length);
    try {
      const unpacked = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
      out += new TextDecoder("latin1").decode(new Uint8Array(await new Response(unpacked).arrayBuffer()));
    } catch { /* not a Flate stream */ }
  }
  return out;
}

Deno.test("buyer GSTIN: valid pattern and its code must match the state", () => {
  assertEquals(validateBuyerTax("", " 07aaacd1234e1z9 "), { ok: true, state: "Delhi", gstin: "07AAACD1234E1Z9" });
  assertEquals(validateBuyerTax("Haryana", "06AAICE2238D1Z0"), { ok: true, state: "Haryana", gstin: "06AAICE2238D1Z0" });
  assertEquals(validateBuyerTax("Delhi", "06AAICE2238D1Z0").ok, false);
  assertEquals(validateBuyerTax("", "06AAICE2238D0Z0").ok, false);
  // 25: old Daman and Diu code, now part of Dadra and Nagar Haveli and Daman and Diu.
  const dnh = "Dadra and Nagar Haveli and Daman and Diu";
  assertEquals(validateBuyerTax("", "25AAICE2238D1Z0"), { ok: true, state: dnh, gstin: "25AAICE2238D1Z0" });
  assertEquals(validateBuyerTax(dnh, "26AAICE2238D1Z0").ok, true);
  assertEquals(validateBuyerTax("Gujarat", "25AAICE2238D1Z0").ok, false);
  assertEquals(validateBuyerTax("", "28AAICE2238D1Z0").ok, false);
  // No state and no GSTIN: clears both.
  assertEquals(validateBuyerTax("", ""), { ok: true, state: null, gstin: null });
  assertEquals(validateBuyerTax("Atlantis", "").ok, false);
  // Every state name in the shared list matches the seller state with sameState().
  for (const s of GST_STATES) assert(sameState(s.name, s.name));
});

Deno.test("buyer state from the profile: Haryana buyer gets CGST+SGST, others IGST", () => {
  const rows = (state: string | null, gstin: string | null = null) =>
    invoiceLines({ ...invoice, buyer_state: state, buyer_gstin: gstin }, haryana);
  const intra = rows("Haryana", "06AAICE2238D1Z0");
  assertEquals(intra.split.mode, "intra");
  assertEquals(intra.rows.map((r) => r[0]), ["Taxable value", "CGST 9%", "SGST 9%", "Total paid (GST included)"]);
  assertEquals(intra.split.cgst + intra.split.sgst, intra.split.gst);
  assertEquals(rows("Delhi", "07AAACD1234E1Z9").split.mode, "inter");
  assertEquals(rows("Delhi").rows[1], ["IGST 18%", "Rs. 243.92"]);
  assertEquals(rows(null).split.mode, "inter");
  // Seller state not set: always IGST.
  assertEquals(invoiceLines({ ...invoice, buyer_state: "Haryana" }, { ...haryana, state: "" }).split.mode, "inter");
});

Deno.test("PDF: buyer GSTIN is shown when present, left off otherwise", async () => {
  const withGstin = await pdfContent(
    await buildInvoicePdf({ ...invoice, buyer_state: "Haryana", buyer_gstin: "06AAICE2238D1Z0" }, haryana),
  );
  assert(withGstin.includes(pdfHex("GSTIN: 06AAICE2238D1Z0")));
  assert(withGstin.includes(pdfHex("Place of supply: Haryana")));
  assert(withGstin.includes(pdfHex("CGST 9%")));
  const without = await pdfContent(await buildInvoicePdf({ ...invoice, buyer_state: null, buyer_gstin: null }, haryana));
  // Only the seller's GSTIN line is there.
  assertEquals(without.split(pdfHex("GSTIN: ")).length - 1, 1);
  assert(without.includes(pdfHex("Place of supply: Not given")));
  assert(without.includes(pdfHex("IGST 18%")));
});
