// Tax invoice for one paid payment: the GST maths, the PDF and the owner-only read.
// Plan prices include GST (client decision, 24 Dec 2026), so the tax is found inside the
// amount paid and nothing is added on top. All money is whole paise.
import { PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "npm:pdf-lib@1.17.1";
import { GST_PERCENT, planName, splitInclusiveGst } from "./payments.ts";

export const GST_RATE_PERCENT = GST_PERCENT;

export interface GstSplit {
  /** What was paid, GST included. */
  total: number;
  /** Value before tax: total / 1.18, rounded half up. The same figure as invoiceGst() saves with the payment. */
  taxable: number;
  /** All GST inside the total. taxable + gst is always the total. */
  gst: number;
  /** Same state as the seller: CGST and SGST, 9% each. Otherwise (or when the buyer's state is unknown): IGST 18%. */
  mode: "intra" | "inter";
  cgst: number;
  sgst: number;
  igst: number;
}

const stateKey = (value: unknown) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

/** True only when both states are known and are the same. */
export function sameState(buyerState: unknown, sellerState: unknown): boolean {
  const buyer = stateKey(buyerState);
  return buyer !== "" && buyer === stateKey(sellerState);
}

/**
 * Splits a GST-inclusive amount in paise with the one rule of payments.ts (splitInclusiveGst),
 * so an invoice always shows the taxable value and GST that were saved with the payment.
 * Inter-state: all of the GST is IGST. Intra-state: the GST is halved into CGST and SGST;
 * when it is an odd number of paise, CGST takes the extra paisa (half up), so the parts
 * still add up to the total exactly.
 */
export function splitInclusive(total: number, intraState: boolean): GstSplit {
  if (!Number.isSafeInteger(total) || total < 0 || total > 1_000_000_000_00) throw new Error("Amount must be a whole number of paise");
  const { base: taxable, gst } = splitInclusiveGst(total);
  if (intraState) {
    const cgst = Math.floor((gst + 1) / 2);
    return { total, taxable, gst, mode: "intra", cgst, sgst: gst - cgst, igst: 0 };
  }
  return { total, taxable, gst, mode: "inter", cgst: 0, sgst: 0, igst: gst };
}

/** "Rs. 1,35,508.47" from paise, with Indian digit grouping. The standard PDF fonts have no rupee sign. */
export function formatRs(paise: number): string {
  if (!Number.isSafeInteger(paise) || paise < 0) throw new Error("Amount must be a whole number of paise");
  const rupees = String(Math.floor(paise / 100));
  const last3 = rupees.slice(-3);
  const rest = rupees.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `Rs. ${rest ? `${rest},${last3}` : last3}.${String(paise % 100).padStart(2, "0")}`;
}

/** Financial year (April to March, India time) of a moment, e.g. "2026-27". Same rule as the database. */
export function financialYear(date: Date): string {
  const ist = new Date(date.getTime() + 5.5 * 3_600_000);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}

/** e.g. SV/2026-27/0001. Same rule as the database. */
export function invoiceNumber(fy: string, seq: number): string {
  return `SV/${fy}/${String(seq).padStart(4, "0")}`;
}

export interface Seller {
  name: string;
  address: string;
  gstin: string;
  sac: string;
  state: string;
}

/** Seller details from the function secrets. Missing ones stay empty and are left off the invoice. */
export function sellerFromEnv(env: (name: string) => string | undefined): Seller {
  const read = (name: string, max: number) => (env(name) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, max);
  return {
    name: read("INVOICE_SELLER_NAME", 120) || "SocioVik",
    address: read("INVOICE_SELLER_ADDRESS", 400),
    gstin: read("INVOICE_GSTIN", 20).toUpperCase(),
    sac: read("INVOICE_SAC", 10) || "998314",
    state: read("INVOICE_STATE", 60),
  };
}

/** A row of public.tax_invoices. */
export interface TaxInvoice {
  id: string;
  user_id: string;
  invoice_number: string;
  issued_at: string;
  payment_id: string;
  plan: string;
  billing_cycle: string | null;
  amount: number;
  currency: string;
  paid_at: string;
  period_start: string;
  period_end: string;
  buyer_name: string | null;
  buyer_email: string;
  buyer_state: string | null;
  buyer_gstin: string | null;
}

export const TAX_INVOICE_COLUMNS =
  "id, user_id, invoice_number, issued_at, payment_id, plan, billing_cycle, amount, currency, paid_at, period_start, period_end, buyer_name, buyer_email, buyer_state, buyer_gstin";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Reads one invoice for the signed-in user. The user id is part of the query, so the
 * invoice of another person is never read: the answer is null, the same as for a missing one.
 */
// deno-lint-ignore no-explicit-any
export async function loadOwnInvoice(db: any, userId: string, invoiceId: string): Promise<TaxInvoice | null> {
  if (!userId || !UUID_RE.test(invoiceId)) return null;
  const { data, error } = await db.from("tax_invoices").select(TAX_INVOICE_COLUMNS)
    .eq("id", invoiceId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error(error.message);
  return data && data.user_id === userId ? data as TaxInvoice : null;
}

export const planLabel = planName;
export const cycleLabel = (cycle: string | null) => (cycle === "yearly" ? "Yearly" : "Monthly");

/** Date in India time, e.g. "24 Dec 2026". */
export function invoiceDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
}

/** File name for a download or an attachment, e.g. SocioVik-invoice-SV-2026-27-0001.pdf. */
export function invoiceFileName(number: string): string {
  return `SocioVik-invoice-${number.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "")}.pdf`;
}

/** The lines of an invoice as text, so the email and the PDF show the same figures. */
export function invoiceLines(inv: TaxInvoice, seller: Seller): { split: GstSplit; description: string; period: string; rows: [string, string][] } {
  if (inv.currency !== "INR") throw new Error("Only INR invoices are supported");
  const split = splitInclusive(inv.amount, sameState(inv.buyer_state, seller.state));
  const rows: [string, string][] = [["Taxable value", formatRs(split.taxable)]];
  if (split.mode === "intra") {
    rows.push(["CGST 9%", formatRs(split.cgst)], ["SGST 9%", formatRs(split.sgst)]);
  } else {
    rows.push(["IGST 18%", formatRs(split.igst)]);
  }
  rows.push(["Total paid (GST included)", formatRs(split.total)]);
  return {
    split,
    description: `SocioVik ${planLabel(inv.plan)} plan - ${cycleLabel(inv.billing_cycle)} subscription`,
    period: `${invoiceDay(inv.period_start)} to ${invoiceDay(inv.period_end)}`,
    rows,
  };
}

/** The standard fonts can only draw WinAnsi text. Anything else becomes "?", so a name never breaks the PDF. */
export function pdfText(value: unknown, max = 200): string {
  return String(value ?? "")
    .replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-")
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]+/g, " ")
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "?")
    .replace(/\s+/g, " ").trim().slice(0, max);
}

function wrap(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of pdfText(paragraph, 400).split(" ").filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        lines.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    if (line) lines.push(line);
  }
  return lines;
}

/** Builds the invoice as a one-page A4 PDF. The same input always gives the same figures. */
export async function buildInvoicePdf(inv: TaxInvoice, seller: Seller): Promise<Uint8Array> {
  const { split, description, period, rows } = invoiceLines(inv, seller);
  const doc = await PDFDocument.create();
  doc.setTitle(`Tax invoice ${pdfText(inv.invoice_number)}`);
  doc.setAuthor(pdfText(seller.name));
  doc.setCreator("SocioVik");
  doc.setProducer("SocioVik");
  doc.setCreationDate(new Date(inv.issued_at));
  doc.setModificationDate(new Date(inv.issued_at));
  const page: PDFPage = doc.addPage([595.28, 841.89]);
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.07, 0.09, 0.15);
  const grey = rgb(0.42, 0.45, 0.5);
  const red = rgb(0.77, 0, 0);
  const left = 50;
  const right = 545.28;
  let y = 790;

  const text = (value: string, x: number, size = 10, font = regular, color = ink) =>
    page.drawText(pdfText(value, 400), { x, y, size, font, color });
  const textRight = (value: string, size = 10, font = regular, color = ink) => {
    const clean = pdfText(value, 400);
    page.drawText(clean, { x: right - font.widthOfTextAtSize(clean, size), y, size, font, color });
  };
  const rule = () => page.drawLine({ start: { x: left, y }, end: { x: right, y }, thickness: 0.7, color: rgb(0.9, 0.91, 0.92) });

  text("SocioVik", left, 22, bold, red);
  textRight("TAX INVOICE", 16, bold);
  y -= 34;
  rule();
  y -= 22;

  // Seller on the left, invoice facts on the right.
  const top = y;
  text(seller.name, left, 11, bold);
  y -= 15;
  for (const line of wrap(seller.address, regular, 9.5, 250)) {
    text(line, left, 9.5, regular, grey);
    y -= 13;
  }
  if (seller.state) {
    text(`State: ${seller.state}`, left, 9.5, regular, grey);
    y -= 13;
  }
  if (seller.gstin) {
    text(`GSTIN: ${seller.gstin}`, left, 9.5);
    y -= 13;
  }
  const afterSeller = y;
  y = top;
  for (
    const [label, value] of [
      ["Invoice no.", inv.invoice_number],
      ["Invoice date", invoiceDay(inv.issued_at)],
      ["Payment date", invoiceDay(inv.paid_at)],
      ["Payment ID", inv.payment_id],
    ]
  ) {
    text(label, 340, 9.5, regular, grey);
    textRight(value, 9.5, label === "Invoice no." ? bold : regular);
    y -= 15;
  }
  y = Math.min(afterSeller, y) - 16;

  text("Billed to", left, 9, bold, grey);
  y -= 15;
  text(inv.buyer_name?.trim() || inv.buyer_email, left, 11, bold);
  y -= 14;
  const buyerGstin = inv.buyer_gstin?.trim().toUpperCase();
  if (buyerGstin) {
    text(`GSTIN: ${buyerGstin}`, left, 9.5);
    y -= 13;
  }
  if (inv.buyer_name?.trim()) {
    text(inv.buyer_email, left, 9.5, regular, grey);
    y -= 13;
  }
  text(`Place of supply: ${inv.buyer_state?.trim() || "Not given"}`, left, 9.5, regular, grey);
  y -= 28;

  // The one line of the invoice.
  page.drawRectangle({ x: left, y: y - 7, width: right - left, height: 22, color: rgb(0.96, 0.96, 0.97) });
  text("Description", left + 8, 9, bold);
  text("SAC", 380, 9, bold);
  textRight("Taxable value  ", 9, bold);
  y -= 26;
  text(description, left + 8, 10);
  text(seller.sac, 380, 10);
  textRight(`${formatRs(split.taxable)}  `, 10);
  y -= 14;
  text(`Period: ${period}`, left + 8, 9, regular, grey);
  y -= 16;
  rule();
  y -= 20;

  for (const [label, value] of rows) {
    const last = label.startsWith("Total");
    if (last) {
      y -= 2;
      page.drawLine({ start: { x: 330, y: y + 14 }, end: { x: right, y: y + 14 }, thickness: 0.7, color: rgb(0.9, 0.91, 0.92) });
    }
    text(label, 330, last ? 11 : 10, last ? bold : regular, last ? ink : grey);
    textRight(`${value}  `, last ? 11 : 10, last ? bold : regular);
    y -= 18;
  }

  y -= 20;
  text(`The price includes GST at ${GST_RATE_PERCENT}%. No tax is added on top of the amount paid.`, left, 9, regular, grey);
  y -= 13;
  text("This invoice was made by computer and needs no signature.", left, 9, regular, grey);
  return await doc.save({ useObjectStreams: false });
}

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
