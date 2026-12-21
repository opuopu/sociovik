// Pure CSV reading for the customer import. No imports, so it runs under Deno tests too.

// Reads CSV text into rows of cells. Handles quoted cells, commas and line
// breaks inside quotes, doubled quotes ("") and a leading byte order mark.
// Rows that are completely empty are dropped. `delimiter` is one character (comma by default).
export function parseCsv(input: string, delimiter: string = ','): string[][] {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let i = 0;

  const endRow = () => {
    row.push(cell);
    cell = '';
    if (row.some((c) => c.trim() !== '')) rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false;
        i++;
        continue;
      }
      cell += ch;
      i++;
      continue;
    }
    if (ch === '"' && cell === '') { quoted = true; i++; continue; }
    if (ch === delimiter) { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r') { endRow(); i += text[i + 1] === '\n' ? 2 : 1; continue; }
    if (ch === '\n') { endRow(); i++; continue; }
    cell += ch;
    i++;
  }
  if (cell !== '' || row.length > 0) endRow();
  return rows;
}

// Picks comma, semicolon or tab from the first line, ignoring anything inside quotes.
// Excel in many regions saves CSV with semicolons. A tie goes to the comma.
export function detectDelimiter(input: string): string {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const counts: Record<string, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') { quoted = !quoted; continue; }
    if (!quoted && (ch === '\n' || ch === '\r')) break;
    if (!quoted && ch in counts) counts[ch]++;
  }
  let best = ',';
  for (const d of [';', '\t']) if (counts[d] > counts[best]) best = d;
  return best;
}

export interface ImportedCustomer {
  name: string;
  email: string | null;
  phone: string | null;
  tags: string[];
}

export interface CustomerImport {
  customers: ImportedCustomer[];
  skipped: number;
  error: string | null;
}

// Exports go through a formula guard that puts an apostrophe before a leading = + - @.
// Take it off again so a re-imported export does not change phone numbers.
function unguard(v: string): string {
  return /^'[=+\-@]/.test(v) ? v.slice(1) : v;
}

// Tags may be separated by | ; or , (a comma only works inside a quoted cell).
export function splitTags(v: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const t of v.split(/[|;,]/)) {
    const tag = t.trim();
    const key = tag.toLowerCase();
    if (tag && !seen.has(key)) { seen.add(key); out.push(tag); }
  }
  return out;
}

// Turns pasted CSV into customers. Needs a header row with a "name" column;
// "email", "phone" and "tags" are optional. Rows without a name are counted as skipped.
export function parseCustomerCsv(input: string): CustomerImport {
  const rows = parseCsv(input);
  if (rows.length === 0) return { customers: [], skipped: 0, error: 'The CSV is empty.' };
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const nameIdx = header.indexOf('name');
  if (nameIdx === -1) return { customers: [], skipped: 0, error: 'CSV must have a "name" column.' };
  const emailIdx = header.indexOf('email');
  const phoneIdx = header.indexOf('phone');
  const tagsIdx = header.indexOf('tags');

  const customers: ImportedCustomer[] = [];
  let skipped = 0;
  for (const cols of rows.slice(1)) {
    const get = (idx: number) => (idx >= 0 ? unguard((cols[idx] ?? '').trim()) : '');
    const name = get(nameIdx);
    if (!name) { skipped++; continue; }
    customers.push({
      name,
      email: get(emailIdx) || null,
      phone: get(phoneIdx) || null,
      tags: splitTags(get(tagsIdx)),
    });
  }
  return { customers, skipped, error: null };
}
