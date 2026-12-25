type Claim = { text: string; refs: number[] };

// Only the caller can render citations. Check decoded text before trimming it.
const unsafe = /[〔〕\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

export function parseGrounded(raw: string, count: number): Claim[] | null {
  if (!Number.isSafeInteger(count) || count < 1 || typeof raw !== 'string' || Buffer.byteLength(raw) > 8192) return null;
  let items: unknown;
  try {
    items = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(items) || !items.length || items.length > 6) return null;

  // JSON.parse silently overwrites duplicate keys and can round fractions to
  // integers. Outside strings, each claim must have two keys and integer tokens.
  const structure = raw.replace(/"(?:[^"\\]|\\.)*"/gu, '');
  if (structure.split(':').length !== 2 * items.length + 1 || /[.eE]/.test(structure)) return null;

  const result: Claim[] = [];
  for (const item of items) {
    if (!item || typeof item !== 'object' || Array.isArray(item) || Object.keys(item).length !== 2 ||
        !Object.hasOwn(item, 'text') || !Object.hasOwn(item, 'refs')) return null;
    const { text, refs } = item;
    if (typeof text !== 'string' || !text.trim() || [...text].length > 240 || unsafe.test(text)) return null;
    if (!Array.isArray(refs) || !refs.length || refs.length > count ||
        !refs.every(n => Number.isSafeInteger(n) && n >= 1 && n <= count) || new Set(refs).size !== refs.length) return null;
    result.push({ text: text.trim(), refs });
  }
  return result;
}
