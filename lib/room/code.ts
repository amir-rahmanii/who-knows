const arabicIndic = "٠١٢٣٤٥٦٧٨٩";
const persian = "۰۱۲۳۴۵۶۷۸۹";

/** Keep digits only (incl. Arabic-Indic and Persian), cap at six. Preserves leading zeros. */
export function normalizeCode(input: string): string {
  let out = "";
  for (const ch of input) {
    const a = arabicIndic.indexOf(ch);
    const p = persian.indexOf(ch);
    if (a >= 0) out += String(a);
    else if (p >= 0) out += String(p);
    else if (ch >= "0" && ch <= "9") out += ch;
  }
  return out.slice(0, 6);
}

export const isCompleteCode = (code: string) => /^\d{6}$/.test(code);
export const formatCode = (code: string) => (code.length > 3 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
