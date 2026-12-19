// Intentionally conservative: a human must confirm a decision, not merely
// confirm that a decision exists. This is a heuristic, not semantic proof.
import { normalizeForComparison } from "./verification";

const UNCERTAIN = /\b(?:not sure|unsure|unknown|tbd|to be decided|i (?:don't|do not) know|maybe|undecided|yet to be (?:chosen|decided)|pending)\b/i;
const CURRENCY_AMOUNT = /(?:[$€£₹]\s*\d|\b(?:inr|usd|eur|gbp|rs\.?)\s*\d|\b\d[\d,.]*\s*(?:inr|usd|eur|gbp|rupees?|dollars?|euros?|pounds?)\b)/i;
const DATE_OR_DURATION = /\b(?:today|tomorrow|\d{4}-\d{2}-\d{2}|\d{1,2}\s+(?:jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*)|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:hours?|days?|weeks?|months?))\b/i;

export function clarificationValidationError(question: string, topic: string, answer: string): string | undefined {
  const value = answer.trim();
  const normalized = normalizeForComparison(value).replace(/[.!?]+$/, "").trim();
  const q = question.toLowerCase();
  const is = (key: string, pattern: RegExp) => topic === key || pattern.test(q);
  const ask = (hint: string) => `This answer does not fully resolve the question. ${hint} You can save it for follow-up instead.`;

  if (UNCERTAIN.test(value) || /^(?:later|not decided|don't know|do not know|n\/?a|nil|none|nothing|anything|whatever|ok(?:ay)?|same|yes|no|yep|nope|sure|correct|agreed|fine|not applicable|as above|as mentioned|all|both)[.!?]*$/i.test(value)) {
    return ask("State the actual decision, including what is not needed if applicable.");
  }
  if (!/[\p{L}\p{N}]/u.test(value)) return ask("Enter a meaningful client decision.");
  if (normalized === normalizeForComparison(question).replace(/[.!?]+$/, "").trim() || (/^[\p{L}\s/-]+$/u.test(value) && normalized.length > 2 && q.includes(normalized) && /^(?:visual style|design|technology|technology stack|database|hosting|budget|timeline|milestones?|core workflows?|requirements?|pages?|notifications?|integrations?|authentication|user roles|payment|payment provider|dataset|model|accuracy|content|branding|design preferences)$/i.test(normalized))) {
    return ask("Specify the actual choice rather than repeating the topic.");
  }

  // A copied list of examples is not a choice (explicit combinations remain valid).
  const choices = [...question.matchAll(/\(([^)]+)\)/g)]
    .flatMap((match) => match[1].replace(/^e\.g\.,?\s*/i, "").split(/,|\s+or\s+/i))
    .map((choice) => normalizeForComparison(choice).trim().replace(/^(?:or|and)\s+/, ""))
    .filter((choice) => choice && !/^(?:etc|both|another channel)$/.test(choice));
  const listed = [...new Set(choices)];
  if (listed.length >= 2 && /\b(?:which|choose|prefer|select)\b/i.test(question) && listed.every((choice) => normalized.includes(choice)) && !/\b(?:use|combine|both|all|frontend|backend|with|together|support)\b/i.test(value) && !/\b(?:pages|sections|fields|features|activities|platforms)\b/i.test(question)) {
    return ask("Choose the preferred option or explain how the options will work together.");
  }
  if (/\b(?:or|either)\b/i.test(value) && /\b(?:which|choose|prefer|select)\b/i.test(question) && !/\b(?:both|all|support|either is acceptable|any is acceptable|developer may choose|developer can choose)\b/i.test(value)) {
    return ask("Choose one option, or explicitly delegate the decision.");
  }

  if (is("budget", /\bbudget\b/)) {
    if (!CURRENCY_AMOUNT.test(value) && !/\b(?:no (?:fixed |set )?budget(?: limit)?|no spending limit|budget is unlimited)\b/i.test(value)) return ask("Give the amount and currency, for example ₹500 or 500 INR.");
  }
  if (topic === "timeline-details" || /\bstart date\b.*\bmilestones?\b/i.test(question)) {
    if (!DATE_OR_DURATION.test(value) || !/\b(?:milestones?|deliver|delivery|finish|complete|launch|due|deadline|final|day\s*\d|no intermediate)\b/i.test(value)) return ask("Specify the start date and delivery milestone, or state that there are no intermediate milestones.");
  } else if (is("timeline", /\b(?:deadline|target date|intended project start date|milestones?)\b/)) {
    if (!DATE_OR_DURATION.test(value) && !/\bno (?:fixed |set )?(?:deadline|milestones?|delivery date)\b/i.test(value)) return ask("Provide a date or an agreed duration.");
  }
  if (is("authentication", /\b(?:sign[- ]?in|login|authentication|user roles)\b/) && /\b(?:roles?|permissions?)\b/i.test(question)) {
    if (!/\b(?:no (?:login|sign[- ]?in|authentication|accounts?)|public (?:website|site|access)|without (?:authentication|login)|no user accounts)\b/i.test(value) && !/\b(?:admin(?:istrator)?s?|customers?|students?|teachers?|patients?|doctors?|staff|visitors?|users?|members?|editors?|owners?|guests?|managers?)\b/i.test(value)) return ask("Specify the sign-in method and who can sign in, or explicitly state that authentication is not required.");
  }
  if (is("database", /\b(?:database|data storage)\b/) && /^(?:database|storage|sql|nosql|yes|no|preferred database|a database)[.!?]*$/i.test(value)) return ask("Name the database, describe the storage approach, or state that no database is needed.");
  if (is("notification-method", /\b(?:integrations? and notifications?)\b/) && /\bintegrations?\b/i.test(question) && /\bnotifications?\b/i.test(question) && !/\b(?:integrations?|api|service|webhook|third.party|external|stripe|razorpay)\b/i.test(value)) return ask("Specify integrations as well as notifications, or explicitly say neither is needed.");
  if (/\b(?:technology stack|tech stack)\b/i.test(question) && /\b(?:html|css)\b/i.test(value) && /\bwordpress\b/i.test(value) && /\breact\b/i.test(value) && !/\b(?:use|combine|frontend|backend|with|together)\b/i.test(value)) return ask("Select a stack or explain the combination.");
  return undefined;
}
