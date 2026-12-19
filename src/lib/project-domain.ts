import { isSchedulingAvailability, requirementsConflict, sameFacts } from "./evidence-consistency";
import { VerificationSource, VerifiedProjectBrief } from "./schemas";
import {
  claimIsSupportedByQuote,
  normalizeForComparison,
  verifyQuoteInRequest,
} from "./verification";

export type RequirementCategory =
  | "Functional"
  | "Non-functional"
  | "Business"
  | "Project constraint"
  | "Technical decision"
  | "Assumption";

export type EvidenceStatus =
  | "exact"
  | "normalized"
  | "approximate"
  | "unsupported";

export interface RequirementLedgerItem {
  id: string;
  sourceId: string;
  requirement: string;
  category: RequirementCategory;
  evidenceQuote: string;
  evidenceStatus: EvidenceStatus;
  verified: boolean;
  confidence: number;
}

export interface ProjectConstraint {
  id: string;
  kind: "Budget" | "Deadline";
  value: string;
  evidenceQuote: string;
}

export interface ReadinessDimension {
  key: "clarity" | "decisions" | "evidence" | "consistency" | "criticalRisks";
  label: string;
  score: number;
  weight: number;
  explanation: string;
}

export interface ReadinessAssessment {
  score: number;
  label: "Needs discovery" | "In progress" | "Ready to scope";
  dimensions: ReadinessDimension[];
  nextSteps: string[];
  isHeuristic: true;
}

export interface ScopeChange {
  id: string;
  kind: "added" | "removed" | "modified";
  feature: string;
  description: string;
  evidenceQuote: string;
  severity: "low" | "medium" | "high";
  recommendation: string;
  status: "pending" | "accepted" | "rejected" | "discuss";
}

export interface DependencyEdge {
  id: string;
  fromId: string;
  toId: string;
  explanation: string;
  confidence: "confirmed" | "suggested";
}

export interface AcceptanceCriterion {
  id: string;
  requirementId: string;
  requirement: string;
  text: string;
  status: "suggested" | "approved" | "rejected";
}

interface FeatureRule {
  key: string;
  label: string;
  pattern: RegExp;
  severity: ScopeChange["severity"];
}

const FEATURE_RULES: FeatureRule[] = [
  {
    key: "android",
    label: "Android application",
    pattern: /\bandroid(?:\s+(?:application|app))?\b/i,
    severity: "high",
  },
  {
    key: "whatsapp-notifications",
    label: "WhatsApp notifications",
    pattern: /\bwhats?app(?:\s+\w+){0,2}\s+notifications?\b/i,
    severity: "medium",
  },
  {
    key: "ai-recommendations",
    label: "AI recommendations",
    pattern: /\bAI(?:[- ]powered)?\s+recommendations?\b|\bAI recommend\w*\b/i,
    severity: "high",
  },
  {
    key: "multilingual",
    label: "Multilingual support",
    pattern: /\bmultilingual\b|\bmultiple languages\b/i,
    severity: "medium",
  },
  {
    key: "loyalty-points",
    label: "Loyalty points",
    pattern: /\bloyalty points?\b/i,
    severity: "medium",
  },
];

const NON_FUNCTIONAL_PATTERN =
  /\b(?:performance|latency|response time|uptime|availability|accessibility|security|encryption|reliability|scalability|capacity|throughput|backup|recovery|compliance|privacy|maintainability)\b/i;
const BUSINESS_PATTERN =
  /\b(?:revenue|conversion|retention|profit|sales target|market share|business objective|customer acquisition|reduce churn|increase sales)\b/i;
const ACTION_VERBS =
  /^(?:create|register|sign up|log in|browse|search|filter|view|add|remove|update|delete|manage|book|reserve|checkout|check out|pay|purchase|complete|send|receive|notify|track|export|import|upload|download|integrate|recommend|calculate|display|show|support|allow|enable|provide|process|apply)\b/i;
const MODAL_PREFIX =
  /^(.*?\b(?:can|could|may|must|should|will|shall|supports?|allows?|enables?|provides?)\s+)(.+)$/i;

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(36).toUpperCase().padStart(7, "0");
}

// Keep relative delivery constraints separate from runtime response times.
const DURATION = String.raw`(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s+(?:hours?|days?|weeks?|months?)`;
function relativeDeadlines(source: string) {
  const pattern = new RegExp(String.raw`\b(?:(?:deadline|delivery time|delivery deadline|completion deadline)\b\s*(?:(?:is|of)\s+|[:=]\s*)?(?:(?:within|in|at most)\s+)?|(?:deliver(?:y)?|finish|complete|launch|release|build|create|give)\b[^.!?;\n]{0,85}?\b(?:within|in|by)\s+)(${DURATION})\b`, "gi");
  return [...source.matchAll(pattern)].filter((match) => {
    const prefix = match[0].slice(0, -match[1].length);
    const before = source.slice(Math.max(0, (match.index ?? 0) - 24), match.index);
    return !/\b(?:not|never|cannot)\b/i.test(prefix) &&
      !/\b(?:not|never|cannot|can't)\s*$/i.test(before) &&
      !/\b(?:orders?|payments?|notifications?|responses?|backups?|reports?|emails?|requests?|messages?|shipments?)\s*(?:within|in|by)\s*$/i.test(prefix);
  });
}
const MONEY = /(?:₹|\b(?:INR|USD|EUR|GBP)\b|\bRs\.?|\$|€|£)\s*\d+(?:,\d+)*(?:\.\d+)?|\b\d+(?:,\d+)*(?:\.\d+)?\s*(?:INR|USD|EUR|GBP|rupees?|dollars?|euros?|pounds?)\b/gi;

export function classifyRequirement(
  requirement: string,
  assumption = false,
  clarificationQuestion = ""
): RequirementCategory {
  if (assumption) return "Assumption";
  if (
    /\b(?:budget|cost ceiling|spend limit|deadline|due date|launch date|delivery date|milestone|start date)\b/i.test(requirement) ||
    /\b(?:budget|cost ceiling|spend limit|deadline|due date|delivery date|milestone|start date)\b/i.test(clarificationQuestion) ||
    new RegExp(MONEY.source, "i").test(requirement) ||
    relativeDeadlines(requirement).length > 0
  ) {
    return "Project constraint";
  }
  if (/\b(?:technology stack|tech stack|database(?: technology)?|hosting|deployment|payment (?:gateway|provider|processor)|model architecture|dataset|training approach)\b/i.test(clarificationQuestion)) return "Technical decision";
  if (BUSINESS_PATTERN.test(requirement)) return "Business";
  if (isSchedulingAvailability(requirement)) return "Functional";
  if (NON_FUNCTIONAL_PATTERN.test(requirement)) return "Non-functional";
  return "Functional";
}

export function splitCompoundRequirement(requirement: string): string[] {
  const prefixMatch = requirement.trim().match(MODAL_PREFIX);
  if (!prefixMatch) return [requirement.trim()];

  const prefix = prefixMatch[1];
  const clauses = prefixMatch[2]
    .split(/,\s*(?:and\s+)?|\s+and\s+/i)
    .map((clause) => clause.trim().replace(/[.;]+$/, ""))
    .filter(Boolean);

  if (
    clauses.length < 2 ||
    clauses.some((clause) => !ACTION_VERBS.test(clause))
  ) {
    return [requirement.trim()];
  }
  return clauses.map((clause) => `${prefix}${clause}`);
}

function levenshteinDistance(first: string, second: string): number {
  const previous = Array.from({ length: second.length + 1 }, (_, index) => index);
  for (let row = 1; row <= first.length; row += 1) {
    let diagonal = previous[0];
    previous[0] = row;
    for (let column = 1; column <= second.length; column += 1) {
      const above = previous[column];
      previous[column] = Math.min(
        previous[column] + 1,
        previous[column - 1] + 1,
        diagonal + (first[row - 1] === second[column - 1] ? 0 : 1)
      );
      diagonal = above;
    }
  }
  return previous[second.length];
}

function approximateQuoteMatch(quote: string, source: string): boolean {
  const wanted = normalizeForComparison(quote).split(/\s+/).filter(Boolean);
  const sourceWords = normalizeForComparison(source).split(/\s+/).filter(Boolean);
  if (wanted.length < 2 || sourceWords.length < wanted.length - 1) return false;

  for (
    let windowLength = Math.max(1, wanted.length - 1);
    windowLength <= wanted.length + 1;
    windowLength += 1
  ) {
    for (let start = 0; start + windowLength <= sourceWords.length; start += 1) {
      let totalDistance = 0;
      let totalLength = 0;
      const compareCount = Math.min(wanted.length, windowLength);
      for (let index = 0; index < compareCount; index += 1) {
        const left = wanted[index];
        const right = sourceWords[start + index];
        totalDistance += levenshteinDistance(left, right);
        totalLength += Math.max(left.length, right.length);
      }
      if (totalLength > 0 && 1 - totalDistance / totalLength >= 0.82) {
        return true;
      }
    }
  }
  return false;
}

function getEvidenceStatus(
  quote: string,
  source: string,
  supplementalSources: VerificationSource[]
): EvidenceStatus {
  if (!quote.trim()) return "unsupported";
  const sources = [source, ...supplementalSources.map((item) => item.text)];
  if (sources.some((item) => item.includes(quote))) return "exact";
  if (sources.some((item) => verifyQuoteInRequest(quote, item).verified)) {
    return "normalized";
  }
  return sources.some((item) => approximateQuoteMatch(quote, item))
    ? "approximate"
    : "unsupported";
}

function toLedgerItems(
  sourceId: string,
  requirement: string,
  evidenceQuote: string,
  source: string,
  assumption: boolean,
  supplementalSources: VerificationSource[],
  clarificationQuestion = ""
): RequirementLedgerItem[] {
  const atomicRequirements = splitCompoundRequirement(requirement);

  return atomicRequirements.map((atomicRequirement) => {
    const evidenceStatus = getEvidenceStatus(
      evidenceQuote,
      source,
      supplementalSources
    );
    const verified =
      !assumption &&
      evidenceStatus !== "approximate" &&
      evidenceStatus !== "unsupported" &&
      (normalizeForComparison(atomicRequirement) === normalizeForComparison(evidenceQuote) || claimIsSupportedByQuote(atomicRequirement, evidenceQuote));
    const category = classifyRequirement(atomicRequirement, assumption, clarificationQuestion);
    return {
      id: `${category === "Project constraint" ? "PC" : category === "Technical decision" ? "TD" : "FR"}-${stableHash(
        normalizeForComparison(atomicRequirement)
      )}`,
      sourceId,
      requirement: atomicRequirement,
      category,
      evidenceQuote,
      evidenceStatus,
      verified,
      confidence: verified
        ? evidenceStatus === "exact"
          ? 1
          : 0.9
        : evidenceStatus === "approximate"
          ? 0.55
          : 0,
    };
  });
}

function areDuplicateRequirements(first: string, second: string): boolean {
  const firstText = normalizeForComparison(first);
  const secondText = normalizeForComparison(second);
  if (firstText === secondText) return true;
  if (!sameFacts(first, second)) return false;
  const firstWords = new Set(firstText.split(/\s+/).filter((word) => word.length > 2));
  const secondWords = new Set(secondText.split(/\s+/).filter((word) => word.length > 2));
  if (firstWords.size === 0 || secondWords.size === 0) return false;
  const overlap = [...firstWords].filter((word) => secondWords.has(word)).length;
  return overlap / Math.min(firstWords.size, secondWords.size) >= 0.9;
}

export function buildRequirementLedger(
  brief: VerifiedProjectBrief,
  originalRequest: string,
  supplementalSources: VerificationSource[] = []
): RequirementLedgerItem[] {
  const candidates = [
    ...brief.confirmedRequirements.flatMap((item) =>
      toLedgerItems(
        item.id,
        item.requirement,
        item.evidenceQuote,
        originalRequest,
        false,
        supplementalSources,
        item.clarificationQuestion
      )
    ),
    ...brief.flaggedAssumptions.flatMap((item) =>
      toLedgerItems(
        item.id,
        item.claim,
        item.claimedQuote,
        originalRequest,
        true,
        supplementalSources
      )
    ),
  ];
  return candidates.filter(
    (item, index) =>
      candidates.findIndex((candidate) =>
        areDuplicateRequirements(candidate.requirement, item.requirement)
      ) === index
  );
}

export function extractProjectConstraints(source: string): ProjectConstraint[] {
  const constraints: ProjectConstraint[] = [];
  const budgetPattern = new RegExp(String.raw`(?:budget|cost ceiling|spending limit)[^.!?\n]{0,32}(?:${MONEY.source})|(?:${MONEY.source})`, "gi");
  for (const match of source.matchAll(budgetPattern)) {
    const evidenceQuote = match[0].trim();
    constraints.push({
      id: `PC-${stableHash(normalizeForComparison(evidenceQuote))}`,
      kind: "Budget",
      value: evidenceQuote.match(new RegExp(MONEY.source, "i"))?.[0] ?? evidenceQuote,
      evidenceQuote,
    });
  }

  const deadlinePattern =
    /\b(?:launch(?:\s+deadline)?|deadline|due date|go[- ]live|release date|deliver by)\b[^.!?\n]{0,60}\b(?:\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+20\d{2}|20\d{2}-\d{2}-\d{2})\b[^.!?\n]*/gi;
  for (const match of source.matchAll(deadlinePattern)) {
    const evidenceQuote = match[0].trim();
    constraints.push({
      id: `PC-${stableHash(normalizeForComparison(evidenceQuote))}`,
      kind: "Deadline",
      value: evidenceQuote.match(
        /\b(?:\d{1,2}\s+(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\s+20\d{2}|20\d{2}-\d{2}-\d{2})\b/i
      )?.[0] ?? evidenceQuote,
      evidenceQuote,
    });
  }
  for (const match of relativeDeadlines(source)) {
    const evidenceQuote = match[0].trim();
    constraints.push({ id: `PC-${stableHash(normalizeForComparison(evidenceQuote))}`, kind: "Deadline", value: match[1], evidenceQuote });
  }
  return constraints;
}

export function detectUnresolvedProjectDecisions(
  source: string
): Array<{ topic: string; evidenceQuote: string }> {
  const patterns = [
    {
      topic: "Payment gateway",
      pattern:
        /\b(?:payment gateway|payment provider|payment processor)\b[^.!?\n]{0,60}\b(?:not\s+(?:been\s+)?decided(?:\s+yet)?|undecided|not selected|yet to be decided|haven't chosen|have not chosen)\b|\b(?:not\s+(?:been\s+)?decided(?:\s+yet)?|undecided|not selected|yet to be decided)\b[^.!?\n]{0,60}\b(?:payment gateway|payment provider|payment processor)\b/gi,
    },
    {
      topic: "Hosting provider",
      pattern:
        /\bhosting\b[^.!?\n]{0,60}\b(?:not\s+(?:been\s+)?decided(?:\s+yet)?|undecided|not selected|haven't chosen|have not chosen)\b|\b(?:not\s+(?:been\s+)?decided(?:\s+yet)?|undecided|not selected)\b[^.!?\n]{0,60}\bhosting\b/gi,
    },
  ];
  return patterns.flatMap(({ topic, pattern }) =>
    [...source.matchAll(pattern)].map((match) => ({
      topic,
      evidenceQuote: match[0].trim(),
    }))
  );
}

export function detectRequirementContradictions(
  items: RequirementLedgerItem[]
): Array<{ firstId: string; secondId: string; explanation: string }> {
  const result: Array<{
    firstId: string;
    secondId: string;
    explanation: string;
  }> = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      const first = items[i], second = items[j];
      if (!first.verified || !second.verified || !requirementsConflict(first.requirement, second.requirement)) continue;
      result.push({
        firstId: first.id, secondId: second.id,
        explanation: "These verified statements may conflict in polarity or a stated value; ask the client which takes precedence.",
      });
    }
  }
  return result;
}

export function calculateReadiness(
  brief: VerifiedProjectBrief,
  contradictionCount = 0
): ReadinessAssessment {
  const uniqueUnclear = new Set(
    brief.unclearWording.map((item) => normalizeForComparison(item.phrase))
  ).size;
  const uniqueMissing = new Map(
    brief.missingInformation.map((item) => [
      normalizeForComparison(item.topic),
      item.priority,
    ])
  );
  // A question without a generated missing-information row still represents
  // an open decision. Avoid double counting linked or already represented gaps.
  for (const question of brief.clientQuestions) {
    if (question.relatedMissingId && brief.missingInformation.some((item) => item.id === question.relatedMissingId)) continue;
    if (question.relatedUnclearId && brief.unclearWording.some((item) => item.id === question.relatedUnclearId)) continue;
    if (question.questionKey && brief.missingInformation.some((item) => item.questionKey === question.questionKey)) continue;
    const key = normalizeForComparison(question.question);
    const previous = uniqueMissing.get(key);
    if (!previous || question.priority === "high" || (question.priority === "medium" && previous === "low")) uniqueMissing.set(key, question.priority);
  }
  const criticalGaps = [...uniqueMissing.values()].filter(
    (priority) => priority === "high"
  ).length;
  const decisionPenalty = [...uniqueMissing.values()].reduce(
    (total, priority) =>
      total + (priority === "high" ? 7 : priority === "medium" ? 3 : 1),
    0
  );
  const evidencePresent =
    brief.verification.verifiedQuotesCount > 0 &&
    brief.verification.unverifiedQuotesCount === 0;
  const dimensions: ReadinessDimension[] = [
    {
      key: "clarity",
      label: "Requirement clarity",
      score: Math.max(0, 25 - Math.min(25, uniqueUnclear * 5)),
      weight: 25,
      explanation: `${uniqueUnclear} distinct unclear phrase${uniqueUnclear === 1 ? "" : "s"} remain.`,
    },
    {
      key: "decisions",
      label: "Essential decisions",
      score: Math.max(0, 25 - Math.min(25, decisionPenalty)),
      weight: 25,
      explanation: `${uniqueMissing.size} unique project decision${uniqueMissing.size === 1 ? "" : "s"} remain open.`,
    },
    {
      key: "evidence",
      label: "Evidence quality",
      score: evidencePresent ? 20 : brief.verification.verifiedQuotesCount > 0 ? 10 : 0,
      weight: 20,
      explanation: evidencePresent
        ? "Available requirement claims have verified source support."
        : "Some claims lack verified source support or no requirement evidence was found.",
    },
    {
      key: "consistency",
      label: "Scope consistency",
      score: Math.max(0, 15 - Math.min(15, contradictionCount * 8)),
      weight: 15,
      explanation: `${contradictionCount} potential contradiction${contradictionCount === 1 ? "" : "s"} detected.`,
    },
    {
      key: "criticalRisks",
      label: "Critical risks",
      score: Math.max(0, 15 - Math.min(15, criticalGaps * 5)),
      weight: 15,
      explanation: `${criticalGaps} high-priority decision${criticalGaps === 1 ? "" : "s"} remain unresolved.`,
    },
  ];
  const score = dimensions.reduce((total, item) => total + item.score, 0);
  const nextSteps = [
    ...brief.missingInformation
      .filter((item) => item.priority === "high")
      .slice(0, 2)
      .map((item) => `Resolve ${item.topic.toLowerCase()}.`),
    ...brief.unclearWording
      .slice(0, 1)
      .map((item) => `Clarify “${item.phrase}”.`),
  ];

  return {
    score,
    label:
      score >= 80
        ? "Ready to scope"
        : score >= 55
          ? "In progress"
          : "Needs discovery",
    dimensions,
    nextSteps:
      nextSteps.length > 0
        ? nextSteps
        : uniqueMissing.size > 0 ? ["Answer the remaining client questions before confirming scope."] : ["Review the approved scope and confirm the remaining deliverables."],
    isHeuristic: true,
  };
}

export function compareScopeRequests(
  approvedBaseline: string,
  nextRequest: string,
  mode: "incremental" | "complete"
): ScopeChange[] {
  const changes: ScopeChange[] = [];
  for (const rule of FEATURE_RULES) {
    const baselineHasFeature = rule.pattern.test(approvedBaseline);
    const match = rule.pattern.exec(nextRequest);
    if (match && !baselineHasFeature) {
      const evidenceQuote = match[0];
      changes.push({
        id: `SC-${rule.key}-${stableHash(normalizeForComparison(evidenceQuote))}`,
        kind: "added",
        feature: rule.label,
        description: `${rule.label} is newly requested and is outside the approved baseline.`,
        evidenceQuote,
        severity: rule.severity,
        recommendation: "Discuss scope, dependencies, and release priority before approval.",
        status: "pending",
      });
    } else if (!match && baselineHasFeature && mode === "complete") {
      changes.push({
        id: `SC-${rule.key}-removed`,
        kind: "removed",
        feature: rule.label,
        description: `${rule.label} is absent from the complete revised brief.`,
        evidenceQuote: "",
        severity: rule.severity,
        recommendation: "Confirm that the client intentionally removed this baseline item.",
        status: "pending",
      });
    }
  }

  const before = extractProjectConstraints(approvedBaseline);
  const after = extractProjectConstraints(nextRequest);
  for (const previous of before) {
    if (mode === "incremental" && !after.some((item) => item.kind === previous.kind)) {
      continue;
    }
    const revised = after.find((item) => item.kind === previous.kind);
    if (revised && normalizeForComparison(revised.value) !== normalizeForComparison(previous.value)) {
      changes.push({
        id: `SC-${previous.kind.toLowerCase()}-${stableHash(revised.evidenceQuote)}`,
        kind: "modified",
        feature: previous.kind,
        description: `${previous.kind} changed from ${previous.value} to ${revised.value}.`,
        evidenceQuote: revised.evidenceQuote,
        severity: previous.kind === "Budget" ? "high" : "medium",
        recommendation: "Confirm the revised constraint before changing the approved baseline.",
        status: "pending",
      });
    }
  }

  const baselineStatements = extractScopeStatements(approvedBaseline);
  const revisedStatements = extractScopeStatements(nextRequest);
  const matchedBaseline = new Set<number>();
  const matchedRevised = new Set<number>();
  for (let revisedIndex = 0; revisedIndex < revisedStatements.length; revisedIndex += 1) {
    const revised = revisedStatements[revisedIndex];
    if (FEATURE_RULES.some((rule) => rule.pattern.test(revised))) continue;
    const match = baselineStatements
      .map((baseline, index) => ({
        baseline,
        index,
        similarity: phraseSimilarity(baseline, revised),
      }))
      .filter(
        ({ index, similarity }) =>
          !matchedBaseline.has(index) && similarity >= 0.45
      )
      .sort((first, second) => second.similarity - first.similarity)[0];
    if (!match) {
      if (mode === "incremental" || revisedStatements.length > 0) {
        changes.push({
          id: `SC-requirement-${stableHash(normalizeForComparison(revised))}`,
          kind: "added",
          feature: revised,
          description: `New requirement added outside the approved baseline: ${revised}`,
          evidenceQuote: revised,
          severity: inferScopeSeverity(revised),
          recommendation: "Review dependencies and agree on priority before accepting.",
          status: "pending",
        });
      }
      continue;
    }

    matchedBaseline.add(match.index);
    matchedRevised.add(revisedIndex);
    if (
      match.similarity < 0.92 &&
      normalizeForComparison(match.baseline) !== normalizeForComparison(revised)
    ) {
      changes.push({
        id: `SC-modified-${stableHash(normalizeForComparison(revised))}`,
        kind: "modified",
        feature: revised,
        description: `Requirement changed from “${match.baseline}” to “${revised}”.`,
        evidenceQuote: revised,
        severity: inferScopeSeverity(revised),
        recommendation: "Confirm the changed behavior and its acceptance criteria.",
        status: "pending",
      });
    }
  }
  if (mode === "complete") {
    baselineStatements.forEach((baseline, index) => {
      if (
        !matchedBaseline.has(index) &&
        !changes.some(
          (change) =>
            change.kind === "removed" &&
            normalizeForComparison(change.feature) ===
              normalizeForComparison(baseline)
        )
      ) {
        changes.push({
          id: `SC-requirement-removed-${stableHash(normalizeForComparison(baseline))}`,
          kind: "removed",
          feature: baseline,
          description: `Requirement is absent from the complete revised brief: ${baseline}`,
          evidenceQuote: "",
          severity: inferScopeSeverity(baseline),
          recommendation: "Confirm the client intentionally removed this approved requirement.",
          status: "pending",
        });
      }
    });
  }
  return changes;
}

function extractScopeStatements(source: string): string[] {
  const statements: string[] = [];
  const pattern =
    /\b(?:customers?|users?|members?|shoppers?|administrators?|admins?|staff|coaches|the system|the application|the app|the website|the store)\s+(?:can|could|may|must|should|will|needs?\s+to|supports?|allows?|enables?)\s+[^.!?;\n]+/gi;
  for (const match of source.matchAll(pattern)) {
    statements.push(match[0].trim());
  }
  return [...new Set(statements)];
}

function phraseSimilarity(first: string, second: string): number {
  const stopWords = new Set([
    "can",
    "could",
    "may",
    "must",
    "should",
    "will",
    "the",
    "a",
    "an",
    "to",
    "and",
    "or",
    "of",
    "for",
    "in",
    "on",
    "with",
    "by",
  ]);
  const firstWords = new Set(
    normalizeForComparison(first)
      .split(/\s+/)
      .filter((word) => word.length > 2 && !stopWords.has(word))
  );
  const secondWords = new Set(
    normalizeForComparison(second)
      .split(/\s+/)
      .filter((word) => word.length > 2 && !stopWords.has(word))
  );
  if (firstWords.size === 0 || secondWords.size === 0) return 0;
  const overlap = [...firstWords].filter((word) => secondWords.has(word)).length;
  return overlap / Math.max(firstWords.size, secondWords.size);
}

function inferScopeSeverity(text: string): ScopeChange["severity"] {
  if (/\b(?:payment|security|personal data|delete|compliance|authentication)\b/i.test(text)) {
    return "high";
  }
  if (/\b(?:notification|report|export|search|filter|language)\b/i.test(text)) {
    return "medium";
  }
  return "low";
}

/** Only source-backed functional requirements are dependency-map nodes. */
export function getDependencyNodes(items: RequirementLedgerItem[]): RequirementLedgerItem[] {
  return items.filter((item) => item.verified && item.category === "Functional");
}

export function deriveSuggestedDependencies(
  items: RequirementLedgerItem[]
): DependencyEdge[] {
  const edges: DependencyEdge[] = [];
  const eligible = getDependencyNodes(items).filter((item) => !/\b(?:not|never|cannot|without|no)\b/i.test(item.requirement));
  const nodeIds = eligible.map((item) => item.id);
  const rules: Array<{
    prerequisite: RegExp;
    dependent: RegExp;
    explanation: string;
  }> = [
    {
      prerequisite: /\b(?:add|manage|view|update|remove)\b.*\b(?:cart|basket)\b|\bshopping (?:cart|basket)\b/i,
      dependent: /\b(?:checkout|payment|pay online)\b/i,
      explanation: "Checkout usually needs a cart or equivalent order summary.",
    },
    {
      prerequisite: /\b(?:product catalog|browse products|product listings?)\b/i,
      dependent: /\b(?:AI recommendations?|product recommendations?)\b/i,
      explanation: "Recommendations depend on the catalog items they can recommend.",
    },
    {
      prerequisite: /\b(?:register|create (?:an? |their )?accounts?|sign up|authentication|sign in|log in|login)\b/i,
      dependent: /\b(?:personalized|saved|loyalty points?|account notifications?)\b/i,
      explanation: "This feature may need an identified user account.",
    },
    {
      prerequisite: /\b(?:search(?: for)?|find|browse|select|view|choose)\b.{0,60}\b(?:doctors?|clinicians?|physicians?|providers?|specialists?)\b/i,
      dependent: /\b(?:book(?:ing)?|schedule|reserve|make)\b.{0,45}\bappointments?\b|\bappointment booking\b/i,
      explanation: "Booking may use the doctor or provider selected from search results.",
    },
    {
      prerequisite: /\b(?:manage|set|update|publish|view|check|display)\b.{0,60}\b(?:availability|time slots?|appointment slots?)\b/i,
      dependent: /\b(?:book(?:ing)?|schedule|reserve|make)\b.{0,45}\bappointments?\b|\bappointment booking\b/i,
      explanation: "Appointment booking may need available time slots.",
    },
    {
      prerequisite: /\b(?:book(?:ing)?|schedule|reserve|make)\b.{0,45}\bappointments?\b|\bappointment booking\b/i,
      dependent: /\b(?:appointment reminders?|(?:receive|send|deliver|get|notify)\b.{0,35}\breminders?)\b/i,
      explanation: "Appointment reminders may need a booked appointment and its scheduled time.",
    },
    {
      prerequisite: /\b(?:book(?:ing)?|schedule|reserve|make)\b.{0,45}\bappointments?\b|\bappointment booking\b/i,
      dependent: /\b(?:cancel|reschedule)\b.{0,45}\bappointments?\b/i,
      explanation: "Changing an appointment requires an existing booking.",
    },
    {
      prerequisite: /\b(?:mark|record|track|log)\b.{0,35}\battendance\b/i,
      dependent: /\battendance\b.{0,25}\b(?:percentage|reports?|alerts?|notifications?)\b|\b(?:low attendance|attendance rate)\b/i,
      explanation: "Attendance summaries and alerts may need recorded attendance data.",
    },
    {
      prerequisite: /\b(?:collect|capture|read|measure)\b.{0,35}\b(?:sensor data|temperature|humidity|moisture)\b/i,
      dependent: /\b(?:display|monitor|show|alert|notify)\b.{0,45}\b(?:sensor data|temperature|humidity|moisture)\b/i,
      explanation: "Monitoring or displaying measured values may need sensor readings.",
    },
    {
      prerequisite: /\b(?:train|fit|training)\b.{0,35}\b(?:model|classifier)\b|\bmodel training\b/i,
      dependent: /\b(?:predict|classify|inference|predictions?|classification)\b/i,
      explanation: "Model inference may need the trained model.",
    },
  ];

  for (const rule of rules) {
    const prerequisites = eligible.filter((item) =>
      rule.prerequisite.test(item.requirement)
    );
    const dependents = eligible.filter((item) =>
      rule.dependent.test(item.requirement)
    );
    for (const prerequisite of prerequisites) {
      for (const dependent of dependents) {
        if (prerequisite.id === dependent.id) continue;
        if (edges.some((edge) => edge.fromId === prerequisite.id && edge.toId === dependent.id)) continue;
        const edge: DependencyEdge = {
          id: `DEP-${stableHash(`${prerequisite.id}:${dependent.id}`)}`,
          fromId: prerequisite.id,
          toId: dependent.id,
          explanation: rule.explanation,
          confidence: "suggested",
        };
        // Skip competing rules that would create a circular suggestion.
        if (validateDependencyGraph(nodeIds, [...edges, edge]).cycles.length === 0) {
          edges.push(edge);
        }
      }
    }
  }
  return edges;
}

/** A topological layout: every arrow enters a node in a later column.
 * Independent requirements remain visible in the first column. */
export function layoutDependencyGraph(nodeIds: string[], edges: DependencyEdge[]) {
  const layers = new Map(nodeIds.map((id) => [id, 0]));
  const incoming = new Map(nodeIds.map((id) => [id, 0]));
  const outgoing = new Map(nodeIds.map((id) => [id, [] as string[]]));
  for (const edge of edges) {
    if (!layers.has(edge.fromId) || !layers.has(edge.toId) || edge.fromId === edge.toId) continue;
    outgoing.get(edge.fromId)!.push(edge.toId);
    incoming.set(edge.toId, incoming.get(edge.toId)! + 1);
  }
  const queue = nodeIds.filter((id) => incoming.get(id) === 0);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    for (const target of outgoing.get(id) ?? []) {
      layers.set(target, Math.max(layers.get(target)!, layers.get(id)! + 1));
      incoming.set(target, incoming.get(target)! - 1);
      if (incoming.get(target) === 0) queue.push(target);
    }
  }
  const rows = new Map<number, number>();
  const positions = new Map(nodeIds.map((id) => {
    const column = layers.get(id)!;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    return [id, { x: 24 + column * 265, y: 24 + row * 90 }];
  }));
  return {
    positions,
    nodeWidth: 220,
    nodeHeight: 70,
    width: Math.max(268, 48 + Math.max(0, ...layers.values()) * 265 + 220),
    height: Math.max(118, 48 + Math.max(0, ...rows.values()) * 90 - 20),
  };
}

export function validateDependencyGraph(
  nodeIds: string[],
  edges: DependencyEdge[]
): { invalidEdges: DependencyEdge[]; cycles: string[][] } {
  const nodeSet = new Set(nodeIds);
  const invalidEdges = edges.filter(
    (edge) =>
      edge.fromId === edge.toId ||
      !nodeSet.has(edge.fromId) ||
      !nodeSet.has(edge.toId)
  );
  const adjacency = new Map<string, string[]>();
  for (const nodeId of nodeIds) adjacency.set(nodeId, []);
  for (const edge of edges) {
    if (!invalidEdges.includes(edge)) {
      adjacency.get(edge.fromId)?.push(edge.toId);
    }
  }

  const cycles: string[][] = [];
  const active = new Set<string>();
  const visited = new Set<string>();
  const path: string[] = [];
  function visit(nodeId: string): void {
    if (active.has(nodeId)) {
      const start = path.indexOf(nodeId);
      cycles.push([...path.slice(start), nodeId]);
      return;
    }
    if (visited.has(nodeId)) return;
    active.add(nodeId);
    path.push(nodeId);
    for (const next of adjacency.get(nodeId) ?? []) visit(next);
    path.pop();
    active.delete(nodeId);
    visited.add(nodeId);
  }
  nodeIds.forEach(visit);
  return { invalidEdges, cycles };
}

export function generateAcceptanceCriterion(
  requirement: RequirementLedgerItem
): AcceptanceCriterion {
  const text = requirement.requirement;
  const criteriaRules: Array<[RegExp, string]> = [
    [
      /\bhome\b.*\babout\b.*\bprojects?\b.*\bcontact\b/i,
      "Given the portfolio is open, when a visitor navigates to Home, About, Projects and Contact, then each agreed page or section opens and displays its corresponding client-approved content.",
    ],
    [
      /\bportfolio website\b/i,
      "Given the delivered portfolio is opened in a browser, when a visitor views it, then the agreed portfolio content is visible and each client-approved navigation item opens its intended page or section.",
    ],
    [
      /\b(?:register|create an account|sign up)\b/i,
      "Given a visitor has the information required by the agreed registration flow, when they submit the registration form, then the system creates an account if the submitted information meets the agreed validation rules.",
    ],
    [
      /\b(?:browse|view|see)\b.*\b(?:product|catalog|store|item)\b/i,
      "Given the catalog contains published items, when a shopper opens the catalog, then the available items are displayed and can be opened for details.",
    ],
    [
      /\b(?:add|place)\b.*\b(?:cart|basket)\b/i,
      "Given a shopper selects an available item, when they add it to the cart, then the item appears in the cart; quantity, inventory, and price rules remain subject to client approval.",
    ],
    [
      /\b(?:payment|pay|checkout|purchase)\b/i,
      "Given a shopper has reviewed the order, when they submit payment through the agreed provider, then the system displays the provider's success or failure result without changing the order total unexpectedly.",
    ],
    [
      /\b(?:notify|notification|message)\b/i,
      "Given the agreed notification-triggering event occurs, when the event is processed, then the specified recipient receives a message through the client-approved channel.",
    ],
    [
      /\b(?:recommend|recommendation)\b/i,
      "Given the approved recommendation inputs and rules are available, when a shopper requests recommendations, then the system presents results and identifies that they are recommendations; ranking criteria require client approval.",
    ],
  ];
  const matched = criteriaRules.find(([pattern]) => pattern.test(text));
  const deadline = extractProjectConstraints(text).find((item) => item.kind === "Deadline");
  const budget = extractProjectConstraints(text).find((item) => item.kind === "Budget");
  const textResult = requirement.category === "Project constraint" && deadline
    ? `Given the agreed start date and delivery definition, when the completed project is handed over, then the recorded delivery date satisfies “${deadline.value}”. Confirm the start date and what counts as delivery before approval.`
    : requirement.category === "Project constraint" && budget
    ? `Given the agreed billable scope and currency, when the final project cost is reviewed, then the cost stays within the agreed budget of ${budget.value}. Confirm inclusions before approval.`
    : requirement.category === "Technical decision"
    ? `Inspect the delivered configuration and implementation against the confirmed decision: “${text}”. Specify the exact configuration or evidence needed before approving.`
    : matched?.[1] ??
    `Acceptance criterion needs client detail: define a concrete action, expected observable result, and any applicable thresholds for “${text}” before approval.`;
  return {
    id: `AC-${stableHash(`${requirement.id}:${textResult}`)}`,
    requirementId: requirement.id,
    requirement: text,
    text: textResult,
    status: "suggested",
  };
}

export function updateAcceptanceCriterion(
  criterion: AcceptanceCriterion,
  updates: Partial<Pick<AcceptanceCriterion, "text" | "status">>
): AcceptanceCriterion {
  return { ...criterion, ...updates };
}

export function transitionScopeChange(
  change: ScopeChange,
  status: ScopeChange["status"]
): ScopeChange {
  return { ...change, status };
}
