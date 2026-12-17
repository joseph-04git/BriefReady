// Conservative checks: lexical similarity alone cannot justify changed facts.
const MONTHS = "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?";
const QUANTITY = /(?:₹|\$|€|£|\b(?:inr|usd|eur|gbp)\b\s*)?\s*\d+(?:,\d+)*(?:\.\d+)?(?:\s*(?:%|percent\b|milliseconds?\b|ms\b|seconds?\b|secs?\b|minutes?\b|mins?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|mb\b|gb\b|kb\b|rupees?\b|dollars?\b|inr\b|usd\b))?/gi;

export function normalizeNegation(text: string): string {
  return text.toLowerCase().replace(/[’‘]/g, "'")
    .replace(/\bcannot\b/g, "can not")
    .replace(/\bcan't\b/g, "can not")
    .replace(/\bwon't\b/g, "will not")
    .replace(/\b([a-z]+)n't\b/g, "$1 not");
}

export function isNegative(text: string): boolean {
  return /\b(?:not|no|never|without|disable[ds]?|prohibit(?:ed)?|forbid(?:den)?)\b/.test(normalizeNegation(text));
}

function normalizeQuantity(value: string): string {
  return value.toLowerCase().replace(/,/g, "").replace(/\s+/g, "")
    .replace(/(?:percent)$/, "%")
    .replace(/(?:milliseconds?|ms)$/, "ms")
    .replace(/(?:seconds?|secs?)$/, "s")
    .replace(/(?:minutes?|mins?)$/, "min")
    .replace(/(?:hours?|days?|weeks?|months?|years?)$/, (unit) => unit.replace(/s$/, ""))
    .replace(/^(?:₹|inr)/, "inr").replace(/(?:rupees?|inr)$/, "inr")
    .replace(/^([\d.]+)inr$/, "inr$1")
    .replace(/^(?:\$|usd)/, "usd").replace(/(?:dollars?|usd)$/, "usd")
    .replace(/^([\d.]+)usd$/, "usd$1");
}

export function quantities(text: string): string[] {
  return [...text.matchAll(QUANTITY)].map((match) => normalizeQuantity(match[0])).sort();
}

function dates(text: string): string[] {
  const pattern = new RegExp(
    "\\b(?:\\d{4}[-/]\\d{1,2}[-/]\\d{1,2}|\\d{1,2}[-/]\\d{1,2}[-/]\\d{2,4}|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:" + MONTHS + ")(?:\\s+\\d{4})?|(?:" + MONTHS + ")\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+\\d{4})?)\\b", "gi"
  );
  return [...text.matchAll(pattern)].map((match) => match[0].toLowerCase().replace(/(\d)(?:st|nd|rd|th)\b/g, "$1").replace(/,/g, "").replace(/\s+/g, " ")).sort();
}

export function factualValuesSupported(claim: string, evidence: string): boolean {
  const sourceQuantities = quantities(evidence);
  const sourceDates = dates(evidence);
  return quantities(claim).every((value) => sourceQuantities.includes(value)) &&
    dates(claim).every((value) => sourceDates.includes(value));
}

export function sameFacts(first: string, second: string): boolean {
  return isNegative(first) === isNegative(second) &&
    factualValuesSupported(first, second) && factualValuesSupported(second, first);
}

// Only accept near-identical spelling, not numeric, negation, or short
// product-name substitutions. Return a real source slice, never the guessed text.
function oneTypo(first: string, second: string): boolean {
  if (first === second) return true;
  if (!/^[a-z]{5,}$/.test(first) || !/^[a-z]{5,}$/.test(second)) return false;
  if (Math.abs(first.length - second.length) > 1) return false;
  if (first.length === second.length) {
    const diffs = [...first].flatMap((char, i) => char === second[i] ? [] : [i]);
    return diffs.length === 1 || (diffs.length === 2 && diffs[1] === diffs[0] + 1 &&
      first[diffs[0]] === second[diffs[1]] && first[diffs[1]] === second[diffs[0]]);
  }
  const [long, short] = first.length > second.length ? [first, second] : [second, first];
  let i = 0;
  while (i < short.length && long[i] === short[i]) i++;
  return long.slice(i + 1) === short.slice(i);
}

export function findTypoTolerantQuote(quote: string, source: string): string | null {
  const words = (value: string) => [...value.matchAll(/[\p{L}\p{N}]+(?:[.'’%-][\p{L}\p{N}]+)*/gu)];
  const wanted = words(quote).map((item) => item[0].toLowerCase());
  const candidates = words(source);
  if (wanted.length < 4 || wanted.length > 80 || candidates.length < wanted.length) return null;
  let match: string | null = null;
  for (let i = 0; i + wanted.length <= candidates.length; i++) {
    let differences = 0;
    let j = 0;
    for (; j < wanted.length; j++) {
      const word = candidates[i + j][0].toLowerCase();
      if (wanted[j] === word) continue;
      if (++differences > 1 || !oneTypo(wanted[j], word)) break;
    }
    if (j !== wanted.length || differences !== 1) continue;
    const last = candidates[i + j - 1];
    const slice = source.slice(candidates[i].index!, last.index! + last[0].length);
    if (!sameFacts(quote, slice)) continue;
    if (match && match !== slice) return null; // ambiguous recovery
    match = slice;
  }
  return match;
}

function conflictCore(text: string): string[] {
  return normalizeNegation(text).replace(/\b(?:not|no|never|without|disable[ds]?|must|should|shall|can|could|will|may)\b/g, " ")
    .replace(QUANTITY, " ").replace(/[^a-z\s]/g, " ")
    .split(/\s+/).filter((word) => word.length > 2 && !["the", "and", "for", "with", "are", "from"].includes(word));
}

export function requirementsConflict(first: string, second: string): boolean {
  const a = conflictCore(first), b = conflictCore(second);
  if (!a.length || !b.length) return false;
  const similarity = a.filter((word) => b.includes(word)).length / Math.max(a.length, b.length);
  if (similarity < 0.85) return false;
  if (isNegative(first) !== isNegative(second)) return true;
  const firstValues = quantities(first), secondValues = quantities(second);
  // Explicit differing values with matching context; do not call a range
  // contradictory unless the wording is nearly identical.
  return firstValues.length > 0 && secondValues.length > 0 &&
    a.join(" ") === b.join(" ") &&
    !factualValuesSupported(first, second) && !factualValuesSupported(second, first);
}

/** Availability of a person's appointment schedule is an application action,
 * not a system uptime or reliability target. Keep the override narrow. */
export function isSchedulingAvailability(text: string): boolean {
  return /\b(?:manage|set|update|edit|change|publish|configure|view|show|check)\s+(?:(?:their|his|her|your|own|doctor(?:s|'s|s')?|clinician(?:s|'s|s')?|staff|employee(?:s|'s|s')?|provider(?:s|'s|s')?|appointment|schedule|working)\s+){1,3}availability\b/i.test(text) ||
    /\b(?:doctors?|clinicians?|teachers?|employees?|staff|coaches?|consultants?|patients?|providers?|users?)\s+(?:can|should|must|will|shall|may)\s+(?:manage|set|update|edit|change|publish|view|check)\s+availability\b/i.test(text);
}
