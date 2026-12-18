// Deterministic checks complement specialist review. They establish textual
// matches, never whether a document is true, complete or current.
export function checkFindings(text, previous, documents) {
  const sources = [],
    warnings = [];
  for (const doc of documents) {
    if (!text.includes(doc.name)) continue;
    const quotes = [...text.matchAll(/["“]([^"”\n]{12,200})["”]/g)].slice(0, 10);
    if (quotes.some(([, quote]) => doc.excerpts.some((content) => content.includes(quote)))) sources.push(doc.name);
    else warnings.push('No matching quotation for ' + doc.name);
  }
  const values = new Map();
  const metrics = /^([\p{L}][\p{L} _-]{1,60})\s*[:=]\s*([$£€₦]?[\d,.]+%?)(?:\s|$)/gmu;
  for (const result of previous) {
    for (const [, key, value] of result.text.matchAll(metrics)) values.set(key.toLowerCase().trim(), value);
  }
  for (const [, key, value] of text.matchAll(metrics)) {
    const old = values.get(key.toLowerCase().trim());
    if (old && old !== value) warnings.push('Check ' + key.trim() + ' · earlier ' + old + ', now ' + value);
  }
  return { sources, warnings: [...new Set(warnings)].slice(0, 10) };
}
