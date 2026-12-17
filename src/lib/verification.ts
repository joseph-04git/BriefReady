import { factualValuesSupported, findTypoTolerantQuote, isNegative, isSchedulingAvailability, requirementsConflict } from "./evidence-consistency";
import {
  AiBriefResponse,
  AiBriefResponseSchema,
  AiClientQuestion,
  AiMissingInformation,
  FlaggedAssumption,
  PriorityLevel,
  ProjectType,
  QuoteMatchStatus,
  VerificationSource,
  VerificationSummary,
  VerifiedClientQuestion,
  VerifiedDeliverable,
  VerifiedMissingInformation,
  VerifiedProjectBrief,
  VerifiedRequirement,
  VerifiedUnclearWording,
} from "./schemas";

export interface QuoteVerificationResult {
  verified: boolean;
  matchStatus: QuoteMatchStatus;
  cleanedQuote: string;
}

interface SourcedQuoteVerification extends QuoteVerificationResult {
  sourceKind?: VerificationSource["kind"];
}

function verifyQuoteAcrossSources(
  quote: string,
  originalRequest: string,
  supplementalSources: VerificationSource[]
): SourcedQuoteVerification {
  const originalCheck = verifyQuoteInRequest(quote, originalRequest);
  if (originalCheck.verified) {
    return { ...originalCheck, sourceKind: "original_request" };
  }
  for (const source of supplementalSources) {
    const check = verifyQuoteInRequest(quote, source.text);
    if (check.verified) {
      return { ...check, sourceKind: source.kind };
    }
  }
  return originalCheck;
}

export type ParseAiResponseResult =
  | { success: true; data: AiBriefResponse }
  | { success: false; error: string; issues: string[] };

type JsonRecord = Record<string, unknown>;

function isJsonRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function omitNullFields(value: JsonRecord, fields: string[]): JsonRecord {
  const normalized = { ...value };
  fields.forEach((field) => {
    if (normalized[field] === null) {
      delete normalized[field];
    }
  });
  return normalized;
}

function normalizeArray(
  value: unknown,
  normalizeString: (value: string) => JsonRecord | undefined,
  normalizeObject: (value: JsonRecord) => JsonRecord
): unknown {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return value;
  }

  return value.flatMap((item) => {
    if (typeof item === "string") {
      const normalized = normalizeString(item.trim());
      return normalized ? [normalized] : [];
    }
    if (isJsonRecord(item)) {
      return [normalizeObject(item)];
    }
    return [];
  });
}

/**
 * Repairs only structurally recoverable model output. In particular, evidence
 * is never inferred: absent or invalid evidence quotes become empty strings.
 */
export function normalizeAiResponse(
  value: unknown,
  originalRequest = ""
): unknown {
  if (!isJsonRecord(value)) {
    return value;
  }

  const response = { ...value };
  response.confirmedRequirements = normalizeArray(
    response.confirmedRequirements,
    (requirement) =>
      requirement
        ? { requirement, evidenceQuote: "" }
        : undefined,
    (item) => {
      const normalized = omitNullFields(item, ["id", "category"]);
      if (typeof normalized.evidenceQuote !== "string") {
        normalized.evidenceQuote = "";
      }
      return normalized;
    }
  );
  response.unclearWording = normalizeArray(
    response.unclearWording,
    (phrase) =>
      phrase && originalRequest.includes(phrase)
        ? {
            phrase,
            issue: "This wording may have more than one interpretation.",
            clarificationNeeded: "Please clarify the intended meaning of this phrase.",
          }
        : undefined,
    (item) => omitNullFields(item, ["id"])
  );
  response.missingInformation = normalizeArray(
    response.missingInformation,
    (topic) =>
      topic
        ? {
            topic,
            whyItMatters: "This decision affects project scope and planning.",
            suggestedDecision: "Confirm the preferred option before implementation.",
          }
        : undefined,
    (item) => omitNullFields(item, ["id", "priority"])
  );
  response.deliverables = normalizeArray(
    response.deliverables,
    (title) =>
      title
        ? {
            title,
            description: "Suggested deliverable; confirm its scope and details.",
            evidenceQuote: "",
          }
        : undefined,
    (item) => {
      const normalized = omitNullFields(item, ["id"]);
      if (typeof normalized.evidenceQuote !== "string") {
        normalized.evidenceQuote = "";
      }
      return normalized;
    }
  );
  response.clientQuestions = normalizeArray(
    response.clientQuestions,
    (question) =>
      question
        ? {
            question,
            rationale: "Clarifying this point helps define project scope.",
          }
        : undefined,
    (item) => omitNullFields(item, ["id", "priority", "category"])
  );
  return response;
}

interface MissingDecisionRule {
  idSuffix: string;
  topic: string;
  requestPattern: RegExp;
  aiCoveragePattern: RegExp;
  projectTypes?: ProjectType[];
  contextPattern?: RegExp;
  whyItMatters: string;
  suggestedDecision: string;
  priority: PriorityLevel;
  questionKey: string;
  question: string;
  questionCategory: string;
}

const AUTH_PROJECT_TYPES: ProjectType[] = [
  "Website",
  "Web application",
  "Mobile application",
  "General software",
];
const DATA_STORAGE_PROJECT_TYPES: ProjectType[] = [
  ...AUTH_PROJECT_TYPES,
  "IoT/Hardware",
];
const DEPLOYMENT_PROJECT_TYPES: ProjectType[] = [
  ...DATA_STORAGE_PROJECT_TYPES,
  "AI/ML Project",
];
const WEB_PROJECT_TYPES: ProjectType[] = [
  "Website",
  "Web application",
];
const ATTENDANCE_CONTEXT = /\b(?:attendance|student|classroom|school)\b/i;
const GENERAL_EVENT_CONTEXT =
  /\b(?:events?|workshops?|conferences?|awareness programs?|seminars?|festivals?|community gatherings?)\b/i;
const PAYMENT_CONTEXT =
  /\b(?:online payments?|payment processing|payment systems?|payment methods?|payment gateway|payment provider|payment processor|pay online|checkout)\b/i;
const TIMELINE_MENTION_PATTERN =
  /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]*(?:days?|weeks?|months?|quarters?)\b|\b(?:next|this)\s+(?:semester|term)\b|\b(?:q[1-4]|20\d{2}|january|february|march|april|may|june|july|august|september|october|november|december)\b/i;
const EXACT_DATE_PATTERN =
  /\b(?:january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(?:st|nd|rd|th)?(?:,\s*20\d{2})?\b|\b\d{1,2}(?:st|nd|rd|th)?\s+(?:january|february|march|april|may|june|july|august|september|october|november|december)(?:\s+20\d{2})?\b|\b\d{1,2}[/-]\d{1,2}(?:[/-]\d{2,4})?\b/i;
const UNRESOLVED_DECISION_PATTERN =
  /\b(?:haven['’]t|hasn['’]t|have not|has not|not yet|not selected|not chosen|not decided|not determined|undecided|unselected|still need to (?:choose|select|decide)|need to (?:choose|select|decide))\b/i;

const MISSING_DECISION_RULES: MissingDecisionRule[] = [
  {
    idSuffix: "timeline",
    topic: "Target timeline and launch milestones",
    requestPattern: TIMELINE_MENTION_PATTERN,
    aiCoveragePattern: /\b(timeline|deadline|launch|schedule|milestone|date|delivery)\b/i,
    whyItMatters:
      "Delivery expectations determine team capacity, MVP scoping, and whether phased releases are required.",
    suggestedDecision:
      "Confirm target launch date and whether an MVP can ship before full feature completion.",
    priority: "high",
    questionKey: "timeline",
    question: "What is the target date or milestone for this project?",
    questionCategory: "Timeline",
  },
  {
    idSuffix: "budget",
    topic: "Budget range and engagement model",
    requestPattern:
      /(?:[$€£₹]\s*\d|\b(?:inr|rs\.?)\s*\d|\b\d+(?:,\d{3})*(?:\.\d+)?\s*(?:k|thousand|million|usd|eur|gbp|inr|rupees?|dollars?|euros?|pounds?)\b)/i,
    aiCoveragePattern: /\b(budget|cost|pricing|price|retainer|payment|commercial)\b/i,
    whyItMatters:
      "Without a budget range, technical architecture and feature scope cannot be sized realistically.",
    suggestedDecision:
      "Align on an indicative budget band and preferred billing structure (fixed milestone vs. time & materials).",
    priority: "high",
    questionKey: "budget",
    question: "What budget range should the project stay within?",
    questionCategory: "Budget",
  },
  {
    idSuffix: "roles-auth",
    topic: "User roles, authentication, and access permissions",
    requestPattern:
      /\b(auth(?:entication)?|login|log in|sign[- ]?in|sign[- ]?up|password|sso|oauth|role|permission|access control|single sign[- ]?on)\b/i,
    aiCoveragePattern: /\b(auth|login|role|permission|access|account|user type)\b/i,
    whyItMatters:
      "Authentication flows and role-based permissions affect database schema, security rules, and UI views.",
    suggestedDecision:
      "Define every user role, required sign-in method (email/magic link/OAuth), and admin capabilities.",
    priority: "medium",
    projectTypes: AUTH_PROJECT_TYPES,
    questionKey: "authentication",
    question: "Which sign-in method and user roles should the application support?",
    questionCategory: "Users",
  },
  {
    idSuffix: "database",
    topic: "Database technology and data storage",
    requestPattern:
      /\b(?:database technology|postgres(?:ql)?|mysql|sqlite|mongo(?:db)?|supabase|firebase|firestore|dynamodb)\b/i,
    aiCoveragePattern: /\b(?:database|data storage|persistence|storage technology)\b/i,
    whyItMatters:
      "Data structure and persistence choices affect application architecture, reliability, and future reporting.",
    suggestedDecision:
      "Choose the database or confirm whether the implementation team should recommend one.",
    priority: "medium",
    projectTypes: DATA_STORAGE_PROJECT_TYPES,
    questionKey: "database",
    question: "Is there a preferred database technology for the project?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "hosting-integrations",
    topic: "Hosting environment and deployment",
    requestPattern:
      /\b(?:vercel|aws|azure|gcp|heroku|netlify|cloudflare|client-provided hosting|existing hosting environment)\b/i,
    aiCoveragePattern:
      /\b(?:host|hosting|deploy|deployment|infrastructure|cloud provider)\b/i,
    whyItMatters:
      "The hosting environment and deployment constraints affect architecture, release planning, and operating costs.",
    suggestedDecision:
      "Confirm who provides hosting and which environment or cloud platform should be used.",
    priority: "medium",
    projectTypes: DEPLOYMENT_PROJECT_TYPES,
    questionKey: "deployment",
    question: "Where should the application be hosted and deployed?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "design-assets",
    topic: "Design deliverables, branding assets, and copywriting ownership",
    requestPattern:
      /\b(figma|wireframe|mockup|prototype|brand|branding|logo|style guide|design system|copywriting|copy|content ready|illustrations?)\b/i,
    aiCoveragePattern:
      /\b(design|figma|brand|asset|copy|content|ui|ux|wireframe|mockup)\b/i,
    whyItMatters:
      "Knowing whether UI designs and copy are already prepared prevents mid-project bottlenecks.",
    suggestedDecision:
      "Confirm whether client provides Figma designs and final copy, or if UI/UX design is part of scope.",
    priority: "medium",
    projectTypes: WEB_PROJECT_TYPES,
    questionKey: "design-assets",
    question: "Will you provide the design files and final content?",
    questionCategory: "Design",
  },
  {
    idSuffix: "admin-tools",
    topic: "Administrative tools and permissions",
    requestPattern:
      /\b(?:admins?|administrators?|moderators?)\s+(?:can|will be able to|manage|edit|create|delete|view|approve|configure)\b/i,
    aiCoveragePattern: /\b(?:admin|administrator|moderator|back office)\b/i,
    whyItMatters:
      "The required administrative workflows determine permissions and management interfaces.",
    suggestedDecision:
      "Confirm which records and settings administrators need to manage.",
    priority: "medium",
    projectTypes: WEB_PROJECT_TYPES,
    questionKey: "admin-tools",
    question: "What should administrators be able to manage?",
    questionCategory: "Users",
  },
  {
    idSuffix: "payment-provider",
    topic: "Payment provider and checkout",
    requestPattern:
      /\b(?:payment providers?|payment processors?|payment gateways?|payment systems?|stripe|paypal|square|adyen|razorpay|cashfree|paytm|phonepe)\b/i,
    aiCoveragePattern:
      /\b(?:payment providers?|payment systems?|processor|gateway|checkout integration)\b/i,
    contextPattern: PAYMENT_CONTEXT,
    whyItMatters:
      "Payment processing affects checkout scope, fees, compliance, and transaction handling.",
    suggestedDecision:
      "Select a payment provider and confirm the required checkout methods.",
    priority: "high",
    projectTypes: WEB_PROJECT_TYPES,
    questionKey: "payment-provider",
    question: "Which payment provider should the online store use?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-dataset",
    topic: "Training dataset and data sources",
    requestPattern:
      /\b(?:dataset|data set|training data|training corpus|training examples|data source)\b/i,
    aiCoveragePattern: /\b(?:dataset|training data|data source|data collection)\b/i,
    whyItMatters:
      "The available data determines whether the model can be trained and how representative its results will be.",
    suggestedDecision:
      "Identify the training dataset, its source, and who is responsible for access and preparation.",
    priority: "high",
    projectTypes: ["AI/ML Project"],
    questionKey: "dataset",
    question: "Which dataset or data sources should be used for training?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-architecture",
    topic: "Model selection and architecture",
    requestPattern:
      /\b(?:model(?: selection| architecture)?|transformer|bert|random forest|neural network|classifier type)\b/i,
    aiCoveragePattern: /\b(?:model|architecture|classifier|algorithm)\b/i,
    whyItMatters:
      "Model choice affects training effort, inference cost, explainability, and deployment requirements.",
    suggestedDecision:
      "Confirm a preferred model or agree that the implementation team will evaluate suitable options.",
    priority: "medium",
    projectTypes: ["AI/ML Project"],
    questionKey: "model-architecture",
    question: "Do you have a preferred model architecture, or should one be selected during discovery?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-training",
    topic: "Training and fine-tuning approach",
    requestPattern:
      /\b(?:training approach|training strategy|training pipeline|fine[- ]?tun\w*|pretrained model|train(?:ing)? the model)\b/i,
    aiCoveragePattern: /\b(?:training|fine[- ]?tun|pretrained|train the model)\b/i,
    whyItMatters:
      "Training strategy determines data preparation, compute requirements, and iteration time.",
    suggestedDecision:
      "Decide whether to train from scratch, fine-tune a pretrained model, or use an existing model.",
    priority: "medium",
    projectTypes: ["AI/ML Project"],
    questionKey: "ml-training",
    question: "Should the model be trained from scratch, fine-tuned, or used as-is?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-evaluation",
    topic: "Evaluation metrics",
    requestPattern:
      /\b(?:evaluation metric|precision|recall|f1(?: score)?|roc[- ]?auc|confusion matrix|validation metric)\b/i,
    aiCoveragePattern: /\b(?:evaluation metric|precision|recall|f1|auc|validation metric)\b/i,
    whyItMatters:
      "Evaluation metrics define how model quality is measured beyond a general claim of accuracy.",
    suggestedDecision:
      "Choose evaluation metrics that reflect the costs of false positives and false negatives.",
    priority: "high",
    projectTypes: ["AI/ML Project"],
    questionKey: "ml-evaluation",
    question: "Which evaluation metrics should determine whether the model is successful?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-accuracy",
    topic: "Minimum accuracy target",
    requestPattern:
      /\b\d+(?:\.\d+)?\s*%/i,
    aiCoveragePattern: /\b(?:accuracy target|minimum accuracy|acceptable accuracy|success threshold)\b/i,
    whyItMatters:
      "A measurable acceptance threshold is needed to validate model performance before release.",
    suggestedDecision:
      "Set a minimum accuracy or other agreed performance threshold on representative evaluation data.",
    priority: "high",
    projectTypes: ["AI/ML Project"],
    questionKey: "ml-accuracy",
    question: "What minimum evaluation accuracy is acceptable?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "ml-explainability",
    topic: "Confidence scores and explainability",
    requestPattern:
      /\b(?:explainab\w*|interpretab\w*|confidence score|reason codes|explanation for predictions)\b/i,
    aiCoveragePattern: /\b(?:explainab\w*|interpretab\w*|confidence|reason codes)\b/i,
    whyItMatters:
      "Users may need to understand model confidence and why a prediction was made.",
    suggestedDecision:
      "Confirm whether confidence scores, explanations, or human review are required.",
    priority: "medium",
    projectTypes: ["AI/ML Project"],
    questionKey: "ml-explainability",
    question: "Should the system show confidence scores or explanations for its predictions?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "mobile-ios",
    topic: "iOS support plan",
    requestPattern: /\b(?:ios|iphone|ipad|apple app store)\b/i,
    aiCoveragePattern: /\b(?:ios|iphone|ipad|apple app store|apple platform)\b/i,
    contextPattern: ATTENDANCE_CONTEXT,
    whyItMatters:
      "Platform support determines device coverage, testing needs, and release effort.",
    suggestedDecision:
      "Confirm whether iOS is in the first release or planned for a later phase.",
    priority: "low",
    projectTypes: ["Mobile application"],
    questionKey: "ios-support",
    question: "Is iOS support required for the first release?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "mobile-notification-threshold",
    topic: "Attendance notification threshold",
    requestPattern:
      /\b(?:threshold|minimum attendance|attendance percentage|attendance rate|at least \d+\s*%|\d+\s*% attendance)\b/i,
    aiCoveragePattern: /\b(?:notification threshold|attendance threshold|minimum attendance|attendance percentage)\b/i,
    contextPattern: ATTENDANCE_CONTEXT,
    whyItMatters:
      "A threshold determines when students, staff, or guardians receive attendance alerts.",
    suggestedDecision:
      "Set the attendance percentage or event that should trigger a notification.",
    priority: "medium",
    projectTypes: ["Mobile application"],
    questionKey: "notification-threshold",
    question: "At what attendance percentage or event should notifications be sent?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "mobile-report-specs",
    topic: "Attendance report specifications",
    requestPattern:
      /\b(?:report fields|report format|report specifications|export columns|reporting requirements)\b/i,
    aiCoveragePattern: /\b(?:report fields|report format|report specifications|reporting requirements)\b/i,
    contextPattern: ATTENDANCE_CONTEXT,
    whyItMatters:
      "Report fields and formats determine what attendance data must be stored and exported.",
    suggestedDecision:
      "Specify required report fields, date ranges, filters, and export formats.",
    priority: "medium",
    projectTypes: ["Mobile application"],
    questionKey: "mobile-reports",
    question: "Which attendance fields, filters, and export formats should reports include?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "iot-components",
    topic: "Microcontrollers and hardware components",
    requestPattern:
      /\b(?:microcontroller|arduino|esp32|raspberry pi|hardware components?|controller board)\b/i,
    aiCoveragePattern: /\b(?:microcontroller|arduino|esp32|raspberry pi|hardware components?|controller board)\b/i,
    whyItMatters:
      "Hardware selection affects compatibility, power requirements, unit cost, and installation.",
    suggestedDecision:
      "Choose the supported controller and list any client-provided or required hardware components.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-components",
    question: "Are any microcontrollers or hardware components already selected?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "iot-sensors",
    topic: "Sensor types and placement",
    requestPattern:
      /\b(?:sensor type.{0,30}placement|sensor placement|where to place sensors?|(?:motion|temperature|humidity|door|light|soil) sensors? (?:installed|placed|located|mounted) (?:at|in|on|near))\b/i,
    aiCoveragePattern: /\b(?:sensor types?|sensor placement|motion|temperature|humidity|soil sensor)\b/i,
    whyItMatters:
      "Sensor type and placement determine what conditions can be measured and how reliably.",
    suggestedDecision:
      "Specify the sensor types, quantities, and placement constraints for the target environment.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-sensors",
    question: "Which sensor types and placement locations are required?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "iot-power",
    topic: "Power source and backup",
    requestPattern:
      /\b(?:battery|mains power|solar power|power source|backup power|power supply)\b/i,
    aiCoveragePattern: /\b(?:battery|mains|solar|power source|backup power|power supply)\b/i,
    whyItMatters:
      "Power availability affects component choice, uptime, field maintenance, and safe installation.",
    suggestedDecision:
      "Confirm the primary power source, expected battery life, and backup requirements.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-power",
    question: "What power source and backup runtime should each device have?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "iot-connectivity",
    topic: "Device connectivity and offline behaviour",
    requestPattern:
      /\b(?:wi[- ]?fi|bluetooth|zigbee|cellular|ethernet|offline mode|network protocol)\b/i,
    aiCoveragePattern: /\b(?:wi[- ]?fi|bluetooth|zigbee|cellular|ethernet|connectivity|offline)\b/i,
    whyItMatters:
      "Network coverage and protocol choices determine whether devices can report or be controlled reliably.",
    suggestedDecision:
      "Choose supported connectivity and define how devices behave when the network is unavailable.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-connectivity",
    question: "Which connectivity options are available, and what should devices do offline?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "iot-installation",
    topic: "Installation requirements",
    requestPattern: /\b(?:install(?:ation)?|mount(?:ing)?|weatherproof|site survey)\b/i,
    aiCoveragePattern: /\b(?:install(?:ation)?|mount(?:ing)?|site survey|weatherproof)\b/i,
    whyItMatters:
      "Physical placement and site constraints affect equipment, deployment effort, and reliability.",
    suggestedDecision:
      "Confirm installation locations, environmental conditions, and who will perform the work.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-installation",
    question: "Where will the devices be installed, and who is responsible for installation?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "iot-safety",
    topic: "Safety and compliance requirements",
    requestPattern:
      /\b(?:safety|electrical code|certification|compliance|regulatory approval)\b/i,
    aiCoveragePattern: /\b(?:safety|electrical code|certification|compliance|regulatory)\b/i,
    whyItMatters:
      "Hardware connected to power or installed in public or occupied spaces may require safety controls and approvals.",
    suggestedDecision:
      "Identify applicable safety standards, certifications, and installation restrictions.",
    priority: "high",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-safety",
    question: "Which safety standards or installation restrictions must the hardware meet?",
    questionCategory: "Technical",
  },
  {
    idSuffix: "iot-device-quantity",
    topic: "Device quantity and deployment scale",
    requestPattern:
      /\b(?:\d+\s+(?:devices?|sensors?|cameras?|appliances?)|how many\s+(?:devices?|sensors?|cameras?|appliances?))\b/i,
    aiCoveragePattern: /\b(?:device count|number of devices|deployment scale|quantity)\b/i,
    whyItMatters:
      "Device counts affect hardware cost, connectivity capacity, and deployment operations.",
    suggestedDecision:
      "Estimate the number of devices for the initial rollout and expected growth.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-device-quantity",
    question: "How many devices should the initial deployment support?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "iot-appliances",
    topic: "Smart-home appliances and device scope",
    requestPattern:
      /\b(?:lights?|thermostats?|door locks?|blinds?|garage doors?|smart bulbs?|smart plugs?)\b/i,
    aiCoveragePattern:
      /\b(?:appliances?|lights?|thermostats?|door locks?|blinds?|garage doors?)\b/i,
    contextPattern: /\b(?:smart home|home automation)\b/i,
    whyItMatters:
      "The device list determines integration support and which controls the mobile experience needs.",
    suggestedDecision:
      "List the appliances and device models that should be controllable in the first release.",
    priority: "medium",
    projectTypes: ["IoT/Hardware"],
    questionKey: "iot-appliances",
    question: "Which appliances and how many devices should the system control?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-objectives",
    topic: "Event objectives and outcomes",
    requestPattern: /\b(?:objective|purpose|goal|expected outcome|aim)\b/i,
    aiCoveragePattern: /\b(?:objective|purpose|goal|expected outcome|aim)\b/i,
    whyItMatters:
      "Objectives shape event content, success measures, and the resources required.",
    suggestedDecision:
      "Define the main purpose of the event and the outcomes it should achieve.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-objectives",
    question: "What outcomes should the event achieve?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-audience",
    topic: "Target audience and participant count",
    requestPattern: /\b(?:audience|participants?|attendees|students|target group)\b/i,
    aiCoveragePattern: /\b(?:audience|participants?|attendees|target group)\b/i,
    whyItMatters:
      "Audience size and needs influence event format, venue, accessibility, and materials.",
    suggestedDecision:
      "Identify participant groups and an expected attendance range.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-audience",
    question: "Who is the target audience, and how many participants are expected?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-participant-count",
    topic: "Expected participant count",
    requestPattern:
      /\b(?:\d+\s+(?:participants?|attendees|students|guests)|(?:participants?|attendees|students|guests)\s+(?:between|from)\s+\d+)\b/i,
    aiCoveragePattern: /\b(?:participant count|number of attendees|expected attendance|attendance range)\b/i,
    contextPattern: GENERAL_EVENT_CONTEXT,
    whyItMatters:
      "Expected attendance affects venue capacity, materials, staffing, and event cost.",
    suggestedDecision:
      "Estimate the expected participant count or range for planning.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-participant-count",
    question: "How many participants should the event plan for?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-activities",
    topic: "Event activities and deliverables",
    requestPattern: /\b(?:agenda|activities|presentations?|demonstrations?|exhibitions?)\b/i,
    aiCoveragePattern: /\b(?:agenda|activities|presentations?|demonstrations?|exhibitions?)\b/i,
    whyItMatters:
      "The event agenda determines staffing, materials, timing, and participant experience.",
    suggestedDecision:
      "Outline the sessions, activities, and materials that need to be prepared.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-activities",
    question: "Which activities or sessions should the event include?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-venue",
    topic: "Venue, resources, and logistics",
    requestPattern: /\b(?:venue|location|campus|hall|room|online event|logistics)\b/i,
    aiCoveragePattern: /\b(?:venue|location|campus|hall|room|logistics)\b/i,
    whyItMatters:
      "Venue and resource constraints affect capacity, accessibility, scheduling, and cost.",
    suggestedDecision:
      "Confirm the venue, required equipment, accessibility needs, and logistics owner.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-venue",
    question: "Where will the event take place, and what resources are available?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-responsibilities",
    topic: "Responsibilities and coordination",
    requestPattern: /\b(?:organizer|organiser|responsible|coordination|volunteer|committee|point of contact|planning owner|event.day owner)\b/i,
    aiCoveragePattern: /\b(?:organizer|organiser|responsible|coordination|volunteer|committee|point of contact|planning owner|event.day owner)\b/i,
    whyItMatters:
      "Clear ownership prevents gaps in planning, approvals, and event-day operations.",
    suggestedDecision:
      "Assign an owner for planning, approvals, communications, and event-day coordination.",
    priority: "medium",
    projectTypes: ["General Project"],
    questionKey: "general-responsibilities",
    question: "Who will own planning, approvals, and event-day coordination?",
    questionCategory: "Scope",
  },
  {
    idSuffix: "general-success",
    topic: "Event success criteria",
    requestPattern: /\b(?:success criteria|success metrics?|measure.{0,30}success|success.{0,30}measur\w*|evaluation)\b/i,
    aiCoveragePattern: /\b(?:success criteria|success metrics?|measure.{0,30}success|success.{0,30}measur\w*|evaluation)\b/i,
    whyItMatters:
      "Agreed success criteria clarify how outcomes and follow-up will be assessed.",
    suggestedDecision:
      "Choose measurable indicators such as attendance, feedback, or follow-up engagement.",
    priority: "low",
    projectTypes: ["General Project"],
    questionKey: "general-success",
    question: "How will you measure whether the event was successful?",
    questionCategory: "Scope",
  },

  {
    idSuffix: "mobile-platform", topic: "Mobile platform targets",
    requestPattern: /\b(?:android|ios|iphone|ipad)\b/i,
    aiCoveragePattern: /\b(?:platform targets?|target platforms?|android or ios|android and ios)\b/i,
    whyItMatters: "Platform choice affects build, testing and release requirements.",
    suggestedDecision: "Confirm Android, iOS, or both.", priority: "high",
    projectTypes: ["Mobile application"], questionKey: "mobile-platform",
    question: "Which mobile platforms should the first release support (Android, iOS, or both)?", questionCategory: "Scope",
  },
  {
    idSuffix: "mobile-offline", topic: "Mobile offline behaviour",
    requestPattern: /\b(?:offline[- ]only|offline[- ]first|online[- ]only|always requires internet|works offline|no offline (?:mode|support)|requires an internet connection|syncs when online)\b/i,
    aiCoveragePattern: /\b(?:offline|offline sync|internet connection)\b/i,
    contextPattern: /\b(?:offline|connectivity|field|remote|travel|delivery|inventory|sync|network)\b/i,
    whyItMatters: "Connectivity affects data access, synchronization and failure handling.",
    suggestedDecision: "Specify which actions should work without connectivity and how changes synchronize.",
    priority: "high", projectTypes: ["Mobile application"], questionKey: "mobile-offline",
    question: "Which mobile actions must work offline, and how should data synchronize when connectivity returns?", questionCategory: "Technical",
  },
  {
    idSuffix: "ml-hosting", topic: "Model inference hosting",
    requestPattern: /\b(?:on-device inference|edge inference|local inference|cloud inference|host(?:ed)? (?:on|in) (?:aws|azure|gcp|vercel|a server|the cloud)|model hosted on|inference endpoint at|self-hosted model)\b/i,
    aiCoveragePattern: /\b(?:model hosting|inference hosting|inference deployment|inference server|inference endpoint|on-device inference)\b/i,
    whyItMatters: "Model hosting affects latency, privacy, hardware and operating cost.",
    suggestedDecision: "Confirm whether inference runs on-device, on a private server, or through hosted infrastructure.",
    priority: "high", projectTypes: ["AI/ML Project"], questionKey: "ml-hosting",
    question: "Where should model inference run (on-device, private server, or hosted infrastructure)?", questionCategory: "Technical",
  },

];

const SPECULATIVE_LANGUAGE_PATTERN =
  /\b(probably|presumably|likely|assumed|assuming|might need|may want|could include|implied|inferred|unspecified)\b/i;

const ACTIONABLE_QUESTION_PREFIX =
  /^(what|how|which|who|when|where|why|do|does|did|will|would|can|could|should|is|are|have|has|please clarify|confirm)\b/i;

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  high: 0,
  medium: 1,
  low: 2,
};


const VAGUE_TERM_RULES: { term: string; pattern: RegExp; issue: string; clarification: string }[] = [
  { term: "modern", pattern: /\bmodern\b/i, issue: "Subjective visual direction; it does not define a measurable design requirement.", clarification: "Ask for 2–3 reference websites, brand guidelines, preferred colors, and examples of what 'modern' means." },
  { term: "soon", pattern: /\bsoon\b/i, issue: "Relative timing has no agreed date or milestone.", clarification: "Ask for the exact target launch date and any fixed milestones." },
  { term: "clean", pattern: /\bclean\b/i, issue: "Subjective design or code quality term without acceptance criteria.", clarification: "Ask what visual or technical qualities define 'clean', with examples." },
  { term: "fast", pattern: /\b(?:fast|quick|quickly)\b/i, issue: "Performance expectations are not measurable.", clarification: "Ask for target page-load times, response times, or task completion targets." },
  { term: "user-friendly", pattern: /\buser[- ]friendly\b/i, issue: "Usability is subjective without a target audience or task criteria.", clarification: "Ask which users and key tasks should be easiest, and how usability will be evaluated." },
  { term: "intuitive", pattern: /\bintuitive\b/i, issue: "The expected user experience is not defined.", clarification: "Ask for target user journeys and examples of interfaces they consider intuitive." },
  { term: "easy-to-use", pattern: /\beasy[- ]to[- ]use\b/i, issue: "The expected user experience is not defined by a specific audience or task.", clarification: "Ask which users and tasks should be easy to complete and how usability will be evaluated." },
  { term: "simple", pattern: /\bsimple\b/i, issue: "The expected level of complexity is unclear.", clarification: "Ask which features are essential for the first release and what can be excluded." },
  { term: "scalable", pattern: /\b(?:scalable|scalability)\b/i, issue: "No expected user, traffic, or data scale is specified.", clarification: "Ask for expected users, concurrent traffic, data volume, and growth horizon." },
  { term: "secure", pattern: /\b(?:secure|security)\b/i, issue: "Security expectations are broad and need concrete controls.", clarification: "Ask about authentication, permissions, sensitive data, compliance, and threat requirements." },
  { term: "affordable", pattern: /\b(?:affordable|cheap|low[- ]cost)\b/i, issue: "No budget range or cost ceiling is provided.", clarification: "Ask for a budget range and whether it includes hosting and third-party services." },
  { term: "robust", pattern: /\brobust\b/i, issue: "Reliability expectations are not measurable.", clarification: "Ask for uptime, recovery, error-handling, and support expectations." },
  { term: "reliable", pattern: /\breliable\b/i, issue: "Reliability expectations are not measurable.", clarification: "Ask for uptime, recovery, error-handling, and support expectations." },
  { term: "smart", pattern: /\bsmart\b/i, issue: "The expected intelligent or automated behaviour is not specified.", clarification: "Ask which decisions or actions should be automated and what inputs they depend on." },
  { term: "efficient", pattern: /\befficient\b/i, issue: "The resource or process efficiency target is not measurable.", clarification: "Define the resource to optimize and a measurable target or comparison baseline." },
  { term: "low-power", pattern: /\blow[- ]power\b/i, issue: "Power consumption has no measurable target or operating period.", clarification: "Specify a power or energy limit and the required operating duration." },
  { term: "flexible", pattern: /\bflexible\b/i, issue: "The specific options or behaviors expected are unclear.", clarification: "Ask which settings, workflows, or options users must be able to change." },
  { term: "seamless", pattern: /\bseamless\b/i, issue: "The desired integration or user flow is unspecified.", clarification: "Ask which systems or steps should connect and what a successful flow looks like." },
  { term: "professional", pattern: /\bprofessional\b/i, issue: "Subjective brand and presentation expectation.", clarification: "Ask for brand references, audience, tone, and visual examples." },
];


const CLAIM_STOP_WORDS = new Set([
  "the", "and", "for", "with", "from", "that", "this", "their", "they",
  "will", "should", "must", "can", "could", "would", "may", "might",
  "have", "has", "had", "into", "onto", "your", "our", "its", "are",
  "was", "were", "been", "being", "a", "an", "to", "of", "in", "on",
  "by", "as", "at", "is", "be", "it", "or", "also", "user", "users",
  "provide", "provided", "provides", "required", "requirement", "requires",
  "project", "system", "use", "uses", "using", "through", "via",
]);

const CLAIM_SYNONYM_GROUPS: string[][] = [
  ["member", "members", "customer", "customers", "client", "clients", "user", "users"],
  ["book", "books", "booking", "bookings", "reserve", "reserves", "reservation", "reservations"],
  ["class", "classes", "session", "sessions", "appointment", "appointments"],
  ["pay", "pays", "paid", "payment", "payments", "purchase", "purchases", "checkout"],
  ["view", "views", "see", "display", "shows", "show", "browse"],
  ["manage", "manages", "management", "admin", "admins", "control"],
  ["schedule", "schedules", "calendar", "timetable"],
  ["product", "products", "item", "items"],
  ["notify", "notification", "notifications", "alert", "alerts", "reminder", "reminders", "send"],
  ["login", "log", "signin", "sign", "authentication", "auth", "account"],
  ["work", "works", "working", "operate", "operates", "operating", "function", "functions"],
  ["store", "stores", "shop", "shopping", "shopfront", "retail"],
  ["explain", "explains", "explained", "explaining", "explanation", "explanations"],
  ["network", "networks", "connect", "connects", "connected", "connecting", "connection", "connections", "connectivity", "wifi", "wi-fi"],
  ["electricity", "energy", "power"],
  ["consume", "consumes", "consumed", "consuming", "consumption"],
  ["less", "reduced", "reduction", "reduce", "reduces", "lower", "decrease", "decreased"],
  ["application", "applications", "app", "apps"],
];

const CLAIM_SYNONYM_LOOKUP = new Map<string, string>();
for (const group of CLAIM_SYNONYM_GROUPS) {
  for (const word of group) CLAIM_SYNONYM_LOOKUP.set(word, group[0]);
}

function claimKeywords(value: string): Set<string> {
  return new Set(
    value.toLowerCase()
      .replace(/wi[\s-]?fi/g, "wifi")
      .replace(/\b(?:doesn['’]t|don['’]t|didn['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|hasn['’]t|haven['’]t|hadn['’]t|can['’]t|cannot|won['’]t|wouldn['’]t|shouldn['’]t|mustn['’]t)\b/g, " not ")
      .replace(/[^a-z0-9\s-]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 2 && !CLAIM_STOP_WORDS.has(word))
      .map((word) => CLAIM_SYNONYM_LOOKUP.get(word) ?? word)
  );
}

/**
 * A quote existing in the source is necessary but not sufficient. Require
 * meaningful overlap between the claim and the quoted evidence to catch
 * claims that attach unrelated or exaggerated functionality to a real quote.
 */
export function claimIsSupportedByQuote(requirement: string, quote: string): boolean {
  const claimWords = claimKeywords(requirement);
  if (claimWords.size === 0) return false;
  const quoteWords = claimKeywords(quote);
  const claimIsNegative = ["not", "no", "never", "without"].some((word) =>
    claimWords.has(word)
  );
  const quoteIsNegative = ["not", "no", "never", "without"].some((word) =>
    quoteWords.has(word)
  );
  if (claimIsNegative !== quoteIsNegative || isNegative(requirement) !== isNegative(quote)) return false;
  if (!factualValuesSupported(requirement, quote)) return false;
  const overlap = [...claimWords].filter((word) => quoteWords.has(word)).length;
  return overlap / claimWords.size >= 0.75;
}

const COORDINATED_ACTION = /^(?:create|register|sign up|log in|browse|search|filter|view|add|remove|update|delete|manage|book|reserve|checkout|check out|pay|purchase|complete|send|receive|notify|track|export|import|upload|download|integrate|recommend|calculate|display|show|support|allow|enable|provide|process|apply)\b/i;

/** Recover an exact source span for a coordinated action whose short quote
 * omitted the shared actor. Require the reconstructed clause to match the
 * claim, including its actor, modality and factual values; never invent a quote. */
function findCoordinatedRequirementEvidence(requirement: string, source: string): { requirement: string; evidenceQuote: string } | null {
  const spans = source.match(/[^.!?]+(?:[.!?]+|$)/g) ?? [source];
  const normalizedClause = (value: string) => normalizeForComparison(value).replace(/[.!?;,]+$/, "");
  for (const span of spans) {
    const evidenceQuote = span.trim();
    const collapsed = evidenceQuote.replace(/\s+/g, " ");
    const modal = collapsed.match(/^(.{1,100}?\b(?:can|could|may|must|should|will|shall)\s+)(.+)$/i);
    if (!modal) continue;
    const clauses = modal[2].split(/,\s*(?:and\s+)?|\s+and\s+/i).map((clause) => clause.trim()).filter(Boolean);
    if (clauses.length < 2 || clauses.some((clause) => !COORDINATED_ACTION.test(clause))) continue;
    const faithful = preserveSourceModality(requirement, evidenceQuote);
    if (clauses.some((clause) => normalizedClause(modal[1] + clause) === normalizedClause(faithful)) &&
        factualValuesSupported(faithful, evidenceQuote) && isNegative(faithful) === isNegative(evidenceQuote)) {
      return { requirement: faithful, evidenceQuote };
    }
  }
  return null;
}

function findSupportingRequirementEvidence(
  requirement: string,
  originalRequest: string
): { requirement: string; evidenceQuote: string } | null {
  const coordinated = findCoordinatedRequirementEvidence(requirement, originalRequest);
  if (coordinated) return coordinated;
  const sourceSegments =
    originalRequest.match(/[^.!?\n]+(?:[.!?]+|(?=\n)|$)/g) ?? [originalRequest];
  for (const segment of sourceSegments) {
    const evidenceQuote = segment.trim();
    if (!evidenceQuote) continue;
    const sourceFaithfulRequirement = preserveSourceModality(
      requirement,
      evidenceQuote
    );
    if (claimIsSupportedByQuote(sourceFaithfulRequirement, evidenceQuote)) {
      return {
        requirement: sourceFaithfulRequirement,
        evidenceQuote,
      };
    }
  }
  return null;
}

const GENERIC_DELIVERABLE_TERMS = new Set([
  "app",
  "application",
  "component",
  "feature",
  "flow",
  "interface",
  "module",
  "platform",
  "project",
  "solution",
  "system",
  "tool",
  "ui",
  "ux",
  "workflow",
  "apk",
  "package",
]);

function deliverableIsSupportedByQuote(title: string, quote: string): boolean {
  const titleWords = claimKeywords(title);
  const supportingWords = claimKeywords(quote);
  const substantiveTitleWords = [...titleWords].filter(
    (word) => !GENERIC_DELIVERABLE_TERMS.has(word)
  );
  if (substantiveTitleWords.length === 0) {
    return claimIsSupportedByQuote(title, quote);
  }

  return substantiveTitleWords.every(
    (word) =>
      supportingWords.has(word) ||
      (word === "mobile" &&
        (supportingWords.has("android") || supportingWords.has("ios")))
  );
}

function findSupportingSourceQuote(
  deliverableTitle: string,
  originalRequest: string
): string | null {
  const sourceSegments =
    originalRequest.match(/[^.!?\n]+(?:[.!?]+|$)/g) ?? [originalRequest];
  for (const segment of sourceSegments) {
    const sourceQuote = segment.trim();
    if (
      sourceQuote &&
      deliverableIsSupportedByQuote(deliverableTitle, sourceQuote)
    ) {
      return sourceQuote;
    }
  }
  return null;
}

function preserveSourceModality(requirement: string, quote: string): string {
  const sourceModal = quote.match(/\b(must|shall|should|may|might|could|can)\b/i)?.[1];
  const requirementModal = requirement.match(
    /\b(must|shall|should|may|might|could|can)\b/i
  )?.[1];
  if (!sourceModal || !requirementModal) return requirement;

  const strength: Record<string, number> = {
    may: 1,
    might: 1,
    could: 1,
    can: 2,
    should: 3,
    shall: 4,
    must: 4,
  };
  if (strength[requirementModal.toLowerCase()] <= strength[sourceModal.toLowerCase()]) {
    return requirement;
  }
  return requirement.replace(
    new RegExp(`\\b${requirementModal}\\b`, "i"),
    sourceModal.toLowerCase()
  );
}

const CONCRETE_ACTION_PATTERN = /\b(allow|enable|support|provide|display|show|view|book|reserve|pay|purchase|manage|create|edit|delete|upload|download|search|filter|send|receive|track|export|import|integrate|notify|register|login|log in|sign in|consume|use|reduce|lower|decrease|cut|save|conserve|control|monitor|detect|classify|measure|process|record|display)\b/i;

const MEASURABLE_INTENT_RULES: {
  pattern: RegExp;
  clarification: string;
}[] = [
  {
    pattern:
      /\b(?:consume|use|reduce|lower|decrease|cut|save|conserve)\w*\b.{0,35}\b(?:electricity|energy|power)\b|\b(?:electricity|energy|power)\b.{0,35}\b(?:less|reduce|lower|decrease|cut|efficient)\w*\b/i,
    clarification:
      "Confirm the target energy or power reduction (for example, a percentage or kWh) and the measurement period.",
  },
];

function detectLexiconVagueWording(originalRequest: string): VerifiedUnclearWording[] {
  const found: VerifiedUnclearWording[] = [];
  const isSmartHomeRequest = /\b(?:smart home|home automation)\b/i.test(
    originalRequest
  );
  for (const rule of VAGUE_TERM_RULES) {
    if (rule.term === "smart" && isSmartHomeRequest) continue;
    const match = originalRequest.match(rule.pattern);
    if (!match?.[0]) continue;
    const phrase = match[0];
    found.push({
      id: `vague-${rule.term.replace(/[^a-z0-9]+/gi, "-")}`,
      phrase,
      quoteVerified: true,
      matchStatus: "exact",
      issue: rule.issue,
      clarificationNeeded: rule.clarification,
    });
  }
  return found;
}

/**
 * Normalizes punctuation and whitespace for resilient substring matching
 * without altering semantic content.
 */
export function normalizeForComparison(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/**
 * Strips outer quotation marks and leading/trailing ellipses that LLMs
 * occasionally wrap around extracted evidence quotes.
 */
function cleanQuoteCandidate(rawQuote: string): string {
  let cleaned = rawQuote.trim();
  cleaned = cleaned.replace(/^["'\u201C\u2018]+|["'\u201D\u2019]+$/g, "").trim();
  cleaned = cleaned.replace(/^\.{3}|…$/g, "").replace(/\.{3}$/, "").trim();
  return cleaned;
}

/**
 * Verifies deterministically whether an AI-provided quote actually exists
 * inside the user's original project request.
 */
export function verifyQuoteInRequest(
  rawQuote: string,
  originalRequest: string
): QuoteVerificationResult {
  const cleanedQuote = cleanQuoteCandidate(rawQuote);
  if (!cleanedQuote) {
    return {
      verified: false,
      matchStatus: "missing",
      cleanedQuote: "",
    };
  }

  if (cleanedQuote.length < 4) {
    return {
      verified: false,
      matchStatus: "not_found",
      cleanedQuote,
    };
  }

  if (originalRequest.includes(cleanedQuote)) {
    return {
      verified: true,
      matchStatus: "exact",
      cleanedQuote,
    };
  }

  const normalizedRequest = normalizeForComparison(originalRequest);
  const normalizedQuote = normalizeForComparison(cleanedQuote);

  const matchIndex = normalizedRequest.indexOf(normalizedQuote);
  if (normalizedQuote.length >= 4 && matchIndex !== -1) {
    const sourceMapping = normalizeWithSourceRanges(originalRequest);
    const sourceStart = sourceMapping.sourceStarts[matchIndex];
    const sourceEnd =
      sourceMapping.sourceEnds[matchIndex + normalizedQuote.length - 1];
    return {
      verified: true,
      matchStatus: "normalized",
      cleanedQuote: originalRequest.slice(sourceStart, sourceEnd),
    };
  }

  const recovered = findTypoTolerantQuote(cleanedQuote, originalRequest);
  if (recovered) return { verified: true, matchStatus: "normalized", cleanedQuote: recovered };

  const semanticMatch = findSupportingRequirementEvidence(
    cleanedQuote,
    originalRequest
  );
  if (semanticMatch) {
    return {
      verified: true,
      matchStatus: "normalized",
      cleanedQuote: semanticMatch.evidenceQuote,
    };
  }

  return {
    verified: false,
    matchStatus: "not_found",
    cleanedQuote,
  };
}

function normalizeWithSourceRanges(text: string): {
  normalized: string;
  sourceStarts: number[];
  sourceEnds: number[];
} {
  let normalized = "";
  const sourceStarts: number[] = [];
  const sourceEnds: number[] = [];

  for (let sourceStart = 0; sourceStart < text.length; ) {
    const codePoint = text.codePointAt(sourceStart);
    if (codePoint === undefined) break;
    const sourceCharacter = String.fromCodePoint(codePoint);
    const sourceEnd = sourceStart + sourceCharacter.length;
    const normalizedCharacter = sourceCharacter
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .toLowerCase();

    for (let index = 0; index < normalizedCharacter.length; index += 1) {
      const character = normalizedCharacter[index];
      if (/\s/.test(character)) {
        if (normalized.length === 0) continue;
        const lastIndex = normalized.length - 1;
        if (normalized[lastIndex] === " ") {
          sourceEnds[lastIndex] = sourceEnd;
          continue;
        }
        normalized += " ";
        sourceStarts.push(sourceStart);
        sourceEnds.push(sourceEnd);
        continue;
      }

      normalized += character;
      sourceStarts.push(sourceStart);
      sourceEnds.push(sourceEnd);
    }

    sourceStart = sourceEnd;
  }

  if (normalized.endsWith(" ")) {
    normalized = normalized.slice(0, -1);
    sourceStarts.pop();
    sourceEnds.pop();
  }

  return { normalized, sourceStarts, sourceEnds };
}

/**
 * Safely parses raw model output (handling accidental markdown fences or
 * surrounding text) and validates it against AiBriefResponseSchema.
 */
export function parseAndValidateAiResponse(
  rawText: string,
  originalRequest = ""
): ParseAiResponseResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      success: false,
      error: "The AI model returned an empty response.",
      issues: ["Empty response payload"],
    };
  }

  const withoutFences = trimmed
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(withoutFences);
  } catch {
    const firstBrace = withoutFences.indexOf("{");
    const lastBrace = withoutFences.lastIndexOf("}");

    if (firstBrace !== -1 && lastBrace > firstBrace) {
      const candidate = withoutFences.slice(firstBrace, lastBrace + 1);
      try {
        parsedJson = JSON.parse(candidate);
      } catch {
        return {
          success: false,
          error: "The AI model returned malformed JSON that could not be parsed.",
          issues: ["Response was not valid JSON"],
        };
      }
    } else {
      return {
        success: false,
        error: "The AI model did not return a JSON object.",
        issues: ["No JSON object found in response"],
      };
    }
  }

  const validation = AiBriefResponseSchema.safeParse(
    normalizeAiResponse(parsedJson, originalRequest)
  );
  if (!validation.success) {
    const issues = validation.error.issues.map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "root";
      return `${path}: ${issue.message}`;
    });

    return {
      success: false,
      error: "The AI response did not match the required brief structure.",
      issues,
    };
  }

  return {
    success: true,
    data: validation.data,
  };
}

/**
 * Checks whether a question is relevant and actionable rather than empty or generic.
 */
function isActionableQuestion(question: string): boolean {
  const cleaned = question.trim();
  if (cleaned.length < 12) {
    return false;
  }
  const hasQuestionMark = cleaned.endsWith("?");
  const startsWithInterrogative = ACTIONABLE_QUESTION_PREFIX.test(cleaned);
  return hasQuestionMark || startsWithInterrogative;
}

const QUESTION_TOPIC_PATTERNS: Record<string, RegExp> = {
  "mobile-platform": /\b(?:mobile platforms?|android or ios|android and ios)\b/i,
  "mobile-offline": /\b(?:offline|synchroniz\w*|connectivity returns)\b/i,
  "ml-hosting": /\b(?:model inference|model hosting|inference hosting|inference deployment)\b/i,
  timeline: /\b(?:timeline|deadline|date|milestone|delivery date)\b/i,
  budget: /\b(?:budget|cost|price|funding|billing)\b/i,
  authentication: /\b(?:authentication|sign[- ]?in|login|user roles|access method)\b/i,
  database: /\b(?:database|data storage|persistence)\b/i,
  deployment: /\b(?:hosting|hosted|deployment|deploy|cloud platform)\b/i,
  "design-assets": /\b(?:design files|figma|brand|content|copy)\b/i,
  "admin-tools": /\b(?:administrator|admin|management tools)\b/i,
  "payment-provider": /\b(?:payment providers?|payment processors?|payment gateways?|payment systems?|checkout providers?)\b/i,
  "notification-method": /\b(?:notification|reminder|alert)s?\s+(?:delivery\s+)?(?:methods?|channels?|mechanisms?|medium|types?)\b/i,
  "app-store-release": /\b(?:app[- ]store\s+(?:release|submission|publishing|publication|process)|google play(?: store)?\s+(?:release|submission|publishing|publication|submission process)|play store\s+(?:release|submission|publishing|publication))\b/i,
  dataset: /\b(?:dataset|data source|training data|training corpus)\b/i,
  "model-architecture": /\b(?:model architecture|model selection|classifier|algorithm)\b/i,
  "ml-training": /\b(?:training approach|training strategy|training method|fine[- ]?tun|train(?:ing)? from scratch|train the model)\b/i,
  "ml-evaluation": /\b(?:evaluation metrics?|precision|recall|f1|auc)\b/i,
  "ml-accuracy": /\b(?:accuracy|minimum accuracy|accuracy target|performance threshold)\b/i,
  "ml-explainability": /\b(?:explainab|interpretab|confidence score|prediction explanation)\w*/i,
  "ios-support": /\b(?:ios|iphone|ipad|apple platform)\b/i,
  "notification-threshold": /\b(?:notification threshold|attendance percentage|attendance alert)\b/i,
  "mobile-reports": /\b(?:report|reporting|export)\b/i,
  "iot-components": /\b(?:microcontroller|hardware component|controller board|arduino|esp32)\b/i,
  "iot-sensors": /\b(?:sensor types?|sensor placement|where to place sensors?|sensors?.{0,35}(?:plac\w*|locat\w*|position\w*)|(?:plac\w*|locat\w*|position\w*).{0,35}sensors?|motion sensors? (?:installed|placed|located|mounted) (?:at|in|on|near)|temperature sensors? (?:installed|placed|located|mounted) (?:at|in|on|near))\b/i,
  "iot-power": /\b(?:power source|power consumption|energy consumption|battery|solar|backup runtime|backup power|power supply)\b/i,
  "iot-connectivity": /\b(?:connectivity|wi[- ]?fi|bluetooth|zigbee|offline)\b/i,
  "iot-installation": /\b(?:installation|install|mount|site)\b/i,
  "iot-safety": /\b(?:safety|certification|electrical code|compliance)\b/i,
  "iot-device-quantity": /\b(?:device count|number of devices|how many devices)\b/i,
  "iot-appliances": /\b(?:appliance|lights?|thermostats?|door locks?|blinds?|smart plugs?)\b/i,
  "general-objectives": /\b(?:objective|purpose|goal|outcome)\b/i,
  "general-audience": /\b(?:audience|participants|attendees|target group)\b/i,
  "general-participant-count": /\b(?:how many participants|participant count|number of attendees)\b/i,
  "general-activities": /\b(?:activities|agenda|sessions|presentations)\b/i,
  "general-venue": /\b(?:venue|location|logistics|resources)\b/i,
  "general-responsibilities": /\b(?:responsibilities|coordination|organizer|owner|point of contact|planning|approvals|event.day)\b/i,
  "general-success": /\b(?:success criteria|measure\w*.{0,30}success|success.{0,30}measur\w*|success metrics?|evaluation metrics?)\b/i,
  privacy: /\b(?:privacy|data protection|personal data|gdpr|ferpa)\b/i,
};

const ANSWERED_QUESTION_PATTERNS: Record<string, RegExp> = {
  "mobile-platform": /\b(?:android|ios|iphone|ipad)\b/i,
  "mobile-offline": /\b(?:offline[- ]only|offline[- ]first|online[- ]only|works offline|no offline (?:support|mode)|syncs when online|requires an internet connection)\b/i,
  "ml-hosting": /\b(?:on-device inference|edge inference|local inference|cloud inference|model hosted on|self-hosted model)\b/i,
  timeline: /\b(?:\d+\s*(?:days?|weeks?|months?)|q[1-4]|january|february|march|april|may|june|july|august|september|october|november|december|20\d{2})\b/i,
  budget: /(?:[$€£₹]\s*\d|\b(?:inr|rs\.?)\s*\d|\b\d[\d,]*(?:\.\d+)?\s*(?:usd|eur|gbp|inr|rupees?|dollars?|euros?|pounds?)\b)/i,
  authentication: /\b(?:oauth|sso|saml|password|magic link|email sign[- ]?in|google sign[- ]?in|apple sign[- ]?in)\b/i,
  database: /\b(?:postgres(?:ql)?|mysql|sqlite|mongo(?:db)?|supabase|firebase|firestore|dynamodb)\b/i,
  deployment: /\b(?:vercel|aws|azure|gcp|heroku|netlify|self[- ]hosted)\b/i,
  "design-assets": /\b(?:figma|brand guidelines|design files|final copy|content ready)\b/i,
  "admin-tools": /\b(?:admins?|administrators?)\s+(?:can|will|manage|edit|create|delete|approve)\b/i,
  "payment-provider": /\b(?:stripe|paypal|square|adyen|razorpay|cashfree|paytm|phonepe)\b/i,
  "notification-method": /\b(?:(?:push|sms|email|whatsapp)\s+(?:notifications?|reminders?|alerts?)|(?:notifications?|reminders?|alerts?).{0,18}\bvia\s+(?:push|sms|email|whatsapp))\b/i,
  "app-store-release": /\b(?:client|team|developer|agency)\s+(?:will|must|shall|should)\s+(?:publish|submit|release)\b/i,
  dataset: /\b(?:dataset|data set|training data|training corpus|data source|kaggle|hugging ?face)\b/i,
  "model-architecture": /\b(?:bert|transformer|random forest|neural network|model architecture|classifier)\b/i,
  "ml-training": /\b(?:fine[- ]?tun\w*|pretrained|train(?:ed|ing)? (?:the )?model from scratch)\b/i,
  "ml-evaluation": /\b(?:precision|recall|f1(?: score)?|roc[- ]?auc|confusion matrix)\b/i,
  "ml-accuracy": /\b\d+(?:\.\d+)?\s*%/i,
  "ml-explainability": /\b(?:explainab\w*|interpretab\w*|confidence score|reason codes)\b/i,
  "ios-support": /\b(?:ios|iphone|ipad|apple app store)\b/i,
  "notification-threshold": /(?:\b\d+(?:\.\d+)?\s*%|\bat least\s+\d+\b|\bthreshold\s*(?:is|of|:)\s*\d+\b)/i,
  "mobile-reports": /\b(?:report fields|report format|export columns|report specifications)\b/i,
  "iot-components": /\b(?:arduino|esp32|raspberry pi|microcontroller|controller board)\b/i,
  "iot-sensors": /\b(?:sensor types?|sensor placement|where to place sensors?|(?:motion|temperature|humidity|door|light|soil) sensors? (?:installed|placed|located|mounted) (?:at|in|on|near))\b/i,
  "iot-power": /\b(?:battery|mains power|solar power|power source|backup power)\b/i,
  "iot-connectivity": /\b(?:wi[- ]?fi|bluetooth|zigbee|cellular|ethernet)\b/i,
  "iot-installation": /\b(?:installed at|installation at|mount(?:ed|ing)? on|site survey)\b/i,
  "iot-safety": /\b(?:safety standard|certification|electrical code|compliance approval)\b/i,
  "iot-device-quantity": /\b\d+\s+(?:devices?|sensors?|cameras?|appliances?)\b/i,
  "iot-appliances": /\b(?:lights?|thermostats?|door locks?|blinds?|garage doors?|smart bulbs?|smart plugs?)\b/i,
  "general-objectives": /\b(?:objective|purpose|goal|expected outcome)\b/i,
  "general-audience": /\b(?:for (?:students|teachers|parents|staff|the public)|participants|attendees)\b/i,
  "general-participant-count": /\b(?:\d+\s+(?:participants?|attendees|students|guests)|(?:participants?|attendees|students|guests)\s+(?:between|from)\s+\d+)\b/i,
  "general-activities": /\b(?:agenda|activities|presentations?|demonstrations?|exhibitions?)\b/i,
  "general-venue": /\b(?:venue|location|campus|hall|room|online event)\b/i,
  "general-responsibilities": /\b(?:organizer|organiser|committee|volunteers?|coordination)\b/i,
  "general-success": /\b(?:success criteria|success metrics?|measure.{0,30}success|evaluation)\b/i,
  privacy: /\b(?:privacy requirements?|data protection|personal data handling)\b/i,
};

const DETERMINISTIC_QUESTION_TEMPLATES: Record<
  string,
  { question: string; category: string }
> = {
  "mobile-platform": { question: "Which mobile platforms should the first release support (Android, iOS, or both)?", category: "Scope" },
  "mobile-offline": { question: "Which mobile actions must work offline, and how should data synchronize when connectivity returns?", category: "Technical" },
  "ml-hosting": { question: "Where should model inference run (on-device, private server, or hosted infrastructure)?", category: "Technical" },
  timeline: {
    question: "What is the target date or milestone for this project?",
    category: "Timeline",
  },
  "timeline-details": {
    question:
      "What is the intended start date, and are there specific milestones within the stated timeline?",
    category: "Timeline",
  },
  budget: {
    question: "What budget range should the project stay within?",
    category: "Budget",
  },
  authentication: {
    question: "Which sign-in method and user roles should the application support?",
    category: "Users",
  },
  database: {
    question: "Is there a preferred database technology for the project?",
    category: "Technical",
  },
  deployment: {
    question: "Where should the application be hosted and deployed?",
    category: "Technical",
  },
  "design-assets": {
    question: "Will you provide the design files and final content?",
    category: "Design",
  },
  "admin-tools": {
    question: "What should administrators be able to manage?",
    category: "Users",
  },
  "payment-provider": {
    question: "Which payment provider should the online store use?",
    category: "Technical",
  },
  "notification-method": { question: "Which notification method should be used (push, SMS, email, or another channel)?", category: "Scope" },
  "app-store-release": { question: "Who will handle app-store release and submission assets?", category: "Scope" },
  dataset: {
    question: "Which dataset or data sources should be used for training?",
    category: "Technical",
  },
  "model-architecture": {
    question: "Do you have a preferred model architecture, or should one be selected during discovery?",
    category: "Technical",
  },
  "ml-training": {
    question: "Should the model be trained from scratch, fine-tuned, or used as-is?",
    category: "Technical",
  },
  "ml-evaluation": {
    question: "Which evaluation metrics should determine whether the model is successful?",
    category: "Technical",
  },
  "ml-accuracy": {
    question: "What minimum evaluation accuracy is acceptable?",
    category: "Technical",
  },
  "ml-explainability": {
    question: "Should the system show confidence scores or explanations for its predictions?",
    category: "Technical",
  },
  "ios-support": {
    question: "Is iOS support required for the first release?",
    category: "Technical",
  },
  "notification-threshold": {
    question: "At what attendance percentage or event should notifications be sent?",
    category: "Scope",
  },
  "mobile-reports": {
    question: "Which attendance fields, filters, and export formats should reports include?",
    category: "Scope",
  },
  "iot-components": {
    question: "Are any microcontrollers or hardware components already selected?",
    category: "Technical",
  },
  "iot-sensors": {
    question: "Which sensor types and placement locations are required?",
    category: "Technical",
  },
  "iot-power": {
    question: "What power source and backup runtime should each device have?",
    category: "Technical",
  },
  "iot-connectivity": {
    question: "Which connectivity options are available, and what should devices do offline?",
    category: "Technical",
  },
  "iot-installation": {
    question: "Where will the devices be installed, and who is responsible for installation?",
    category: "Scope",
  },
  "iot-safety": {
    question: "Which safety standards or installation restrictions must the hardware meet?",
    category: "Technical",
  },
  "iot-device-quantity": {
    question: "How many devices should the initial deployment support?",
    category: "Scope",
  },
  "iot-appliances": {
    question: "Which appliances and how many devices should the system control?",
    category: "Scope",
  },
  "general-objectives": {
    question: "What outcomes should the event achieve?",
    category: "Scope",
  },
  "general-audience": {
    question: "Who is the target audience, and how many participants are expected?",
    category: "Scope",
  },
  "general-participant-count": {
    question: "How many participants should the event plan for?",
    category: "Scope",
  },
  "general-activities": {
    question: "Which activities or sessions should the event include?",
    category: "Scope",
  },
  "general-venue": {
    question: "Where will the event take place, and what resources are available?",
    category: "Scope",
  },
  "general-responsibilities": {
    question: "Who will own planning, approvals, and event-day coordination?",
    category: "Scope",
  },
  "general-success": {
    question: "How will you measure whether the event was successful?",
    category: "Scope",
  },
};

export function questionKeys(question: string): string[] {
  return Object.entries(QUESTION_TOPIC_PATTERNS)
    .filter(([, pattern]) => pattern.test(question))
    .map(([key]) => key);
}

function hasUnresolvedDecisionMention(
  question: string,
  originalRequest: string
): boolean {
  const keys = questionKeys(question);
  return keys.some((key) => {
    const pattern = QUESTION_TOPIC_PATTERNS[key];
    const match = originalRequest.match(pattern);
    if (!match || match.index === undefined) return false;
    const start = Math.max(0, match.index - 90);
    const end = Math.min(
      originalRequest.length,
      match.index + match[0].length + 90
    );
    const context = originalRequest
      .slice(start, end)
      .replace(/[\u2018\u2019]/g, "'");
    return UNRESOLVED_DECISION_PATTERN.test(context);
  });
}

function hasPartialTimeline(originalRequest: string): boolean {
  return (
    TIMELINE_MENTION_PATTERN.test(originalRequest) &&
    !EXACT_DATE_PATTERN.test(originalRequest)
  );
}

function questionAlreadyAnswered(question: string, originalRequest: string): boolean {
  const keys = questionKeys(question);
  if (hasUnresolvedDecisionMention(question, originalRequest)) return false;
  if (hasPartialTimeline(originalRequest) && keys.includes("timeline")) {
    return true;
  }
  return (
    keys.length > 0 &&
    keys.every((key) => ANSWERED_QUESTION_PATTERNS[key]?.test(originalRequest))
  );
}

function questionsAreDuplicates(first: string, second: string): boolean {
  const firstText = normalizeForComparison(first);
  const secondText = normalizeForComparison(second);
  if (firstText === secondText) return true;
  const firstKeys = questionKeys(first);
  return firstKeys.some((key) => questionKeys(second).includes(key));
}

function contextAroundMatch(
  request: string,
  pattern: RegExp
): string | null {
  const match = request.match(pattern);
  if (!match || match.index === undefined) return null;
  const start = Math.max(0, match.index - 90);
  const end = Math.min(request.length, match.index + match[0].length + 90);
  return request.slice(start, end).replace(/[\u2018\u2019]/g, "'");
}

const CANONICAL_MISSING_TOPICS: Record<string, string> = {
  "payment-provider": "Payment provider selection",
  "notification-method": "Notification method",
  "app-store-release": "App-store release process",
  dataset: "Dataset selection and data sources",
  "model-architecture": "Model selection and architecture",
  "ml-training": "Training and fine-tuning approach",
  "ml-evaluation": "Evaluation metrics",
  "ml-accuracy": "Minimum accuracy target",
  "iot-sensors": "Sensor types and placement",
  "iot-power": "Power source, consumption, and backup",
  "iot-connectivity": "Device connectivity and offline behaviour",
  "general-responsibilities": "Planning and event-day coordination owner",
  "general-success": "Success measures and evaluation criteria",
};

function missingDecisionGroup(topic: string): string | null {
  const keys = questionKeys(topic).filter((key) =>
    Object.prototype.hasOwnProperty.call(CANONICAL_MISSING_TOPICS, key)
  );
  return keys.length === 1 ? keys[0] : null;
}

function combineDecisionText(first: string, second: string): string {
  const normalizedFirst = normalizeForComparison(first);
  const normalizedSecond = normalizeForComparison(second);
  if (normalizedFirst.includes(normalizedSecond)) return first;
  if (normalizedSecond.includes(normalizedFirst)) return second;
  return `${first.trim()} ${second.trim()}`;
}

function deduplicateMissingDecisions(
  items: VerifiedMissingInformation[]
): VerifiedMissingInformation[] {
  const deduplicated: VerifiedMissingInformation[] = [];

  for (const item of items) {
    const group = missingDecisionGroup(item.topic);
    const existingIndex = group
      ? deduplicated.findIndex(
          (existing) => missingDecisionGroup(existing.topic) === group
        )
      : -1;
    if (group === null || existingIndex < 0) {
      deduplicated.push(group ? { ...item, questionKey: group } : item);
      continue;
    }

    const existing = deduplicated[existingIndex];
    deduplicated[existingIndex] = {
      ...existing,
      topic: CANONICAL_MISSING_TOPICS[group],
      whyItMatters:
        item.whyItMatters.length > existing.whyItMatters.length
          ? item.whyItMatters
          : existing.whyItMatters,
      suggestedDecision: combineDecisionText(
        existing.suggestedDecision,
        item.suggestedDecision
      ),
      priority:
        PRIORITY_RANK[item.priority] < PRIORITY_RANK[existing.priority]
          ? item.priority
          : existing.priority,
      source:
        existing.source === "ai" || item.source === "ai" ? "ai" : "deterministic_check",
      questionKey: group,
    };
  }

  return deduplicated;
}

function isQuestionRelevantToProjectType(
  question: string,
  projectType: ProjectType,
  originalRequest: string
): boolean {
  const keys = questionKeys(question);
  const mentionsHardware =
    /\b(?:hardware|microcontrollers?|sensors?|cameras?|appliances?|embedded|physical devices?)\b/i.test(
      originalRequest
    );
  const mentionsPhysicalInstallation =
    /\b(?:hardware|electrical|installation|install|mount|weatherproof|site survey|physical site|safety requirements?)\b/i.test(
      originalRequest
    );
  const mentionsMobile =
    /\b(?:mobile app|mobile application|android|ios|attendance app|attendance application)\b/i.test(
      originalRequest
    );
  const mentionsMl =
    /\b(?:machine learning|deep learning|artificial intelligence|ai\/ml|neural network|model training)\b/i.test(
      originalRequest
    );
  const isHardwareQuestion = keys.some((key) => key.startsWith("iot-"));
  const isInstallationOrSafetyQuestion = keys.some((key) =>
    ["iot-installation", "iot-safety"].includes(key)
  );
  const isMobileQuestion = keys.some((key) =>
    ["ios-support", "notification-threshold", "mobile-reports", "mobile-platform"].includes(key)
  );
  const isMlQuestion = keys.some((key) =>
    ["dataset", "model-architecture", "ml-training", "ml-evaluation", "ml-accuracy", "ml-explainability", "ml-hosting"].includes(key)
  );
  const isGeneralProjectQuestion = keys.some((key) =>
    key.startsWith("general-")
  );
  const isSoftwareQuestion = keys.some((key) =>
    [
      "authentication",
      "database",
      "deployment",
      "design-assets",
      "admin-tools",
      "payment-provider",
    ].includes(key)
  );
  const mentionsSoftware =
    /\b(?:software|website|web app|web application|mobile app|mobile application|application|platform|system|portal)\b/i.test(
      originalRequest
    );

  if (keys.includes("payment-provider") && !PAYMENT_CONTEXT.test(originalRequest)) {
    return false;
  }
  if (
    isSoftwareQuestion &&
    projectType === "General Project" &&
    !mentionsSoftware
  ) {
    return false;
  }
  if (
    isHardwareQuestion &&
    projectType !== "IoT/Hardware" &&
    !mentionsHardware
  ) {
    return false;
  }
  if (
    isInstallationOrSafetyQuestion &&
    projectType !== "IoT/Hardware" &&
    !mentionsPhysicalInstallation
  ) {
    return false;
  }
  if (
    isMobileQuestion &&
    projectType !== "Mobile application" &&
    !mentionsMobile
  ) {
    return false;
  }
  if (isMlQuestion && projectType !== "AI/ML Project" && !mentionsMl) {
    return false;
  }
  if (
    isGeneralProjectQuestion &&
    projectType !== "General Project" &&
    !GENERAL_EVENT_CONTEXT.test(originalRequest)
  ) {
    return false;
  }
  return true;
}

function isOptionalMobileQuestion(
  question: string,
  projectType: ProjectType
): boolean {
  return (
    projectType === "Mobile application" &&
    /\b(?:ios|iphone|ipad|app.store|offline|analytics|device capabilities)\b/i.test(
      question
    )
  );
}

function partialTimelineFollowup(originalRequest: string): string {
  const duration = originalRequest.match(
    /\b(?:(?:within|in|over|for)\s+)?(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)[\s-]*(?:days?|weeks?|months?|quarters?)\b/i
  );
  if (duration?.[0]) {
    const timeframe = duration[0].replace(/^(?:within|in|over|for)\s+/i, "");
    return `What is the intended project start date, and are there specific milestones within ${timeframe}?`;
  }
  if (/\b(?:next|this)\s+(?:semester|term)\b/i.test(originalRequest)) {
    if (GENERAL_EVENT_CONTEXT.test(originalRequest)) {
      return "What exact event date and milestones should be planned for the upcoming semester?";
    }
    return "What exact project start date and milestones should be planned for the upcoming semester?";
  }
  return DETERMINISTIC_QUESTION_TEMPLATES["timeline-details"].question;
}

/**
 * Runs deterministic checks for common project decisions missing from both
 * the original request and the AI's missingInformation list.
 */
export function detectMissingDecisions(
  originalRequest: string,
  aiMissingInfo: AiMissingInformation[],
  projectType: ProjectType = "General software"
): {
  items: VerifiedMissingInformation[];
  deterministicAddedCount: number;
} {
  const relevantAiMissingInfo = aiMissingInfo.filter(
    (item) =>
      isQuestionRelevantToProjectType(
        item.topic,
        projectType,
        originalRequest
      ) &&
      ((hasPartialTimeline(originalRequest) &&
        questionKeys(item.topic).includes("timeline")) ||
        !questionAlreadyAnswered(item.topic, originalRequest))
  );
  const baseItems: VerifiedMissingInformation[] = relevantAiMissingInfo.map(
    (item, idx) => ({
      id: item.id || `missing-ai-${idx + 1}`,
      topic: item.topic,
      whyItMatters: item.whyItMatters,
      suggestedDecision: item.suggestedDecision,
      priority: item.priority,
      source: "ai",
    })
  );

  for (const rule of MISSING_DECISION_RULES) {
    if (rule.projectTypes && !rule.projectTypes.includes(projectType)) {
      continue;
    }
    if (rule.contextPattern && !rule.contextPattern.test(originalRequest)) {
      continue;
    }

    const mentionedInRequest = rule.requestPattern.test(originalRequest);
    const unresolvedMention = mentionedInRequest &&
      UNRESOLVED_DECISION_PATTERN.test(
        contextAroundMatch(originalRequest, rule.requestPattern) ?? ""
      );
    const partialTimeline =
      rule.idSuffix === "timeline" && hasPartialTimeline(originalRequest);
    if (mentionedInRequest && !unresolvedMention && !partialTimeline) {
      continue;
    }

    const alreadyCoveredByAi = relevantAiMissingInfo.some((item) =>
      rule.aiCoveragePattern.test(`${item.topic} ${item.suggestedDecision}`)
    );
    if (alreadyCoveredByAi) {
      continue;
    }

    baseItems.push({
      id: `missing-det-${rule.idSuffix}`,
      topic: partialTimeline
        ? "Exact project dates and milestones"
        : rule.topic,
      whyItMatters: rule.whyItMatters,
      suggestedDecision: rule.suggestedDecision,
      priority: rule.priority,
      source: "deterministic_check",
      questionKey: partialTimeline ? "timeline-details" : rule.questionKey,
    });
  }

  const deduplicatedItems = deduplicateMissingDecisions(baseItems);
  deduplicatedItems.sort(
    (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]
  );

  return {
    items: deduplicatedItems,
    deterministicAddedCount: deduplicatedItems.filter(
      (item) => item.source === "deterministic_check"
    ).length,
  };
}

/**
 * Filters, normalizes, deduplicates, and prioritizes client questions.
 */
export function normalizeClientQuestions(
  rawQuestions: AiClientQuestion[],
  missingInfo: VerifiedMissingInformation[],
  originalRequest: string,
  projectType: ProjectType = "General software"
): {
  questions: VerifiedClientQuestion[];
  filteredCount: number;
} {
  const seen = new Set<string>();
  const validQuestions: VerifiedClientQuestion[] = [];
  let filteredCount = 0;

  for (const item of rawQuestions) {
    if (
      !isQuestionRelevantToProjectType(
        item.question,
        projectType,
        originalRequest
      )
    ) {
      filteredCount += 1;
      continue;
    }
    if (
      !isActionableQuestion(item.question) ||
      questionAlreadyAnswered(item.question, originalRequest)
    ) {
      filteredCount += 1;
      continue;
    }

    const regionNeutralQuestion =
      /\b(?:gdpr|ferpa)\b/i.test(item.question)
        ? "What data protection and privacy requirements apply in the region where this application will be used?"
        : item.question.trim();
    const normalizedQuestion = regionNeutralQuestion.endsWith("?")
      ? regionNeutralQuestion
      : `${regionNeutralQuestion}?`;

    const dedupeKey = normalizeForComparison(normalizedQuestion);
    if (
      seen.has(dedupeKey) ||
      validQuestions.some((existing) =>
        questionsAreDuplicates(existing.question, normalizedQuestion)
      )
    ) {
      filteredCount += 1;
      continue;
    }

    seen.add(dedupeKey);
    validQuestions.push({
      id: item.id || `question-${validQuestions.length + 1}`,
      question: normalizedQuestion,
      priority: isOptionalMobileQuestion(normalizedQuestion, projectType)
        ? "low"
        : item.priority,
      category: item.category,
      rationale: item.rationale,
    });
  }

  // Turn unanswered gaps into questions unless the AI already asked about them.
  for (const gap of missingInfo) {
    const questionKey =
      gap.questionKey ?? questionKeys(gap.topic)[0];
    const template = questionKey ? DETERMINISTIC_QUESTION_TEMPLATES[questionKey] : undefined;
    if (!template) {
      if (!validQuestions.some((item) => questionsAreDuplicates(item.question, gap.topic) || normalizeForComparison(item.question).includes(normalizeForComparison(gap.topic)))) {
        validQuestions.push({ id: `question-det-${gap.id}`, relatedMissingId: gap.id, questionKey, question: `What should be agreed for ${gap.topic.toLowerCase().replace(/[.!?]+$/, "")}?`, priority: gap.priority, category: "Scope", rationale: gap.whyItMatters });
      }
      continue;
    }
    const question =
      questionKey === "iot-device-quantity" &&
      /\b(?:smart home|home automation)\b/i.test(originalRequest)
        ? "Which appliances and how many devices should the system control?"
        : questionKey === "timeline-details" ||
            (questionKey === "timeline" &&
              hasPartialTimeline(originalRequest))
          ? partialTimelineFollowup(originalRequest)
          : questionKey === "payment-provider" && projectType === "Mobile application"
            ? "Which payment provider should the application use?"
            : template.question;
    const isPartialTimelineQuestion =
      questionKey === "timeline-details" ||
      (questionKey === "timeline" && hasPartialTimeline(originalRequest));
    const alreadyAsked = validQuestions.some((item) =>
      questionsAreDuplicates(item.question, question)
    );
    if (
      alreadyAsked ||
      (!isPartialTimelineQuestion &&
        questionAlreadyAnswered(question, originalRequest))
    ) {
      continue;
    }

    validQuestions.push({
      id: `question-det-${gap.id}`,
      relatedMissingId: gap.id, questionKey,
      question,
      priority:
        questionKey === "ios-support" ? "low" : gap.priority,
      category: template.category,
      rationale: gap.whyItMatters,
    });
  }

  const isWildlifeDetectionRequest =
    /\b(?:wildlife|wild animals?|animal species)\b/i.test(originalRequest) &&
    /\b(?:detect|detection|identify|recognize|classify|monitor|track)\b/i.test(
      originalRequest
    );
  const hasSpeciesQuestion = validQuestions.some((item) =>
    /\b(?:species|animal|wildlife)\b/i.test(item.question)
  );
  if (isWildlifeDetectionRequest && !hasSpeciesQuestion) {
    validQuestions.push({
      id: "question-det-wildlife-species",
      question: "Which animal species must the system detect?",
      priority: "high",
      category: "Scope",
      rationale:
        "The target species determine the training data, detection approach, and acceptance criteria.",
    });
  }

  for (const question of validQuestions) {
    if (question.relatedMissingId) continue;
    const matches = missingInfo.filter((gap) => questionKeys(question.question).includes(gap.questionKey ?? "") || questionsAreDuplicates(question.question, gap.topic));
    if (matches.length === 1) {
      question.relatedMissingId = matches[0].id;
      question.questionKey = matches[0].questionKey ?? questionKeys(matches[0].topic)[0];
    }
  }
  validQuestions.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

  return {
    questions: validQuestions,
    filteredCount,
  };
}

/**
 * Applies the full deterministic verification layer on top of a Zod-validated
 * AI response. Separates confirmed, quote-backed requirements from unverified
 * claims or assumptions, verifies unclear wording quotes, supplements missing
 * project decisions, and enforces actionable prioritized client questions.
 */
export function verifyAiBrief(
  aiBrief: AiBriefResponse,
  originalRequest: string,
  projectType: ProjectType = "General software",
  supplementalSources: VerificationSource[] = []
): VerifiedProjectBrief {
  const confirmedRequirements: VerifiedRequirement[] = [];
  const flaggedAssumptions: FlaggedAssumption[] = [];
  const warnings: string[] = [];
  const decisionContext = [
    originalRequest,
    ...supplementalSources.map((source) => source.text),
  ].join("\n");

  let verifiedQuotesCount = 0;
  let unverifiedQuotesCount = 0;

  const aiUnclearWording: VerifiedUnclearWording[] = aiBrief.unclearWording.map(
    (item, index) => {
      const quoteCheck = verifyQuoteInRequest(item.phrase, originalRequest);
      return {
        id: item.id || `unclear-${index + 1}`,
        phrase: quoteCheck.cleanedQuote || item.phrase,
        quoteVerified: quoteCheck.verified,
        matchStatus: quoteCheck.matchStatus,
        issue: item.issue,
        clarificationNeeded: item.clarificationNeeded,
      };
    }
  );
  const uniqueAiUnclearWording = aiUnclearWording.filter(
    (item, index, items) =>
      items.findIndex(
        (candidate) =>
          normalizeForComparison(candidate.phrase) ===
          normalizeForComparison(item.phrase)
      ) === index
  );
  const isSmartHomeRequest = /\b(?:smart home|home automation)\b/i.test(
    originalRequest
  );
  const scopedAiUnclearWording = uniqueAiUnclearWording.filter(
    (item) => !(isSmartHomeRequest && /\bsmart\b/i.test(item.phrase))
  );
  scopedAiUnclearWording.forEach((item) => {
    if (item.quoteVerified) {
      verifiedQuotesCount += 1;
    } else {
      unverifiedQuotesCount += 1;
    }
  });
  const lexiconUnclear = detectLexiconVagueWording(originalRequest);
  const allUnclearWording = [
    ...scopedAiUnclearWording,
    ...lexiconUnclear.filter((item) =>
      !scopedAiUnclearWording.some((aiItem) => {
        const aiPhrase = normalizeForComparison(aiItem.phrase);
        const lexiconPhrase = normalizeForComparison(item.phrase);
        return aiPhrase.includes(lexiconPhrase) || lexiconPhrase.includes(aiPhrase);
      })
    ),
  ];
  const attachedUnclearIds = new Set<string>();

  aiBrief.confirmedRequirements.forEach((item, index) => {
    const id = item.id || `req-${index + 1}`;
    const quoteCheck = verifyQuoteAcrossSources(
      item.evidenceQuote,
      originalRequest,
      supplementalSources
    );
    const proposedRequirement = preserveSourceModality(
      item.requirement,
      quoteCheck.cleanedQuote
    );
    const directQuoteSupportsClaim =
      quoteCheck.verified &&
      claimIsSupportedByQuote(proposedRequirement, quoteCheck.cleanedQuote);
    const supportingEvidence = directQuoteSupportsClaim
      ? {
          requirement: proposedRequirement,
          evidenceQuote: quoteCheck.cleanedQuote,
        }
      : findSupportingRequirementEvidence(proposedRequirement, originalRequest);
    const requirement = supportingEvidence?.requirement ?? proposedRequirement;
    const evidenceQuote =
      supportingEvidence?.evidenceQuote ?? quoteCheck.cleanedQuote;
    const evidenceSource = directQuoteSupportsClaim
      ? quoteCheck.sourceKind
      : supportingEvidence
        ? "original_request"
        : undefined;
    const hasSpeculativeLanguage = SPECULATIVE_LANGUAGE_PATTERN.test(
      requirement
    );
    const containsVagueTerm = VAGUE_TERM_RULES.some((rule) =>
      rule.pattern.test(`${requirement} ${evidenceQuote}`)
    );
    const hasConcreteAction = CONCRETE_ACTION_PATTERN.test(requirement);
    const vagueOnlyClaim = containsVagueTerm && !hasConcreteAction;
    const attachedUnclear = allUnclearWording.filter((unclear) => {
      const phrase = normalizeForComparison(unclear.phrase);
      const normalizedRequirement = normalizeForComparison(requirement);
      const isPartOfRequirement =
        unclear.quoteVerified &&
        phrase.length > 0 &&
        normalizedRequirement.includes(phrase);
      return isPartOfRequirement;
    });
    const measurableClarification = MEASURABLE_INTENT_RULES.find((rule) =>
      rule.pattern.test(requirement)
    )?.clarification;
    const attachedClarifications = new Map<string, string>();
    for (const unclear of attachedUnclear) {
      const clarificationKey = normalizeForComparison(unclear.phrase);
      if (!attachedClarifications.has(clarificationKey)) {
        attachedClarifications.set(
          clarificationKey,
          `${unclear.phrase}: ${unclear.clarificationNeeded}`
        );
      }
    }
    const scopeClarification =
      measurableClarification ?? [...attachedClarifications.values()].join(" ");

    if (supportingEvidence && !hasSpeculativeLanguage && !vagueOnlyClaim) {
      if (confirmedRequirements.some((existing) => normalizeForComparison(existing.requirement) === normalizeForComparison(requirement))) return;
      verifiedQuotesCount += 1;
      attachedUnclear.forEach((unclear) => attachedUnclearIds.add(unclear.id));
      confirmedRequirements.push({
        id: confirmedRequirements.some((existing) => existing.id === id) ? `req-dedup-${index + 1}-${id}` : id,
        requirement,
        category: isSchedulingAvailability(requirement) ? "Functional" : item.category,
        evidenceQuote,
        ...(evidenceSource ? { evidenceSource } : {}),
        ...(scopeClarification ? { scopeClarification } : {}),
        quoteVerified: true,
        matchStatus: verifyQuoteAcrossSources(
          evidenceQuote,
          originalRequest,
          supplementalSources
        ).matchStatus as "exact" | "normalized",
      });
      return;
    }

    if (supportingEvidence || quoteCheck.verified) {
      verifiedQuotesCount += 1;
    } else {
      unverifiedQuotesCount += 1;
    }
    if (vagueOnlyClaim) {
      if (!allUnclearWording.some((unclear) => normalizeForComparison(evidenceQuote).includes(normalizeForComparison(unclear.phrase)))) {
        allUnclearWording.push({ id: `unclear-vague-${id}`, phrase: evidenceQuote || requirement, quoteVerified: quoteCheck.verified, matchStatus: quoteCheck.matchStatus, issue: "The requirement lacks a concrete scope or measurable target.", clarificationNeeded: "What specific behaviour or target should be agreed?" });
      }
      return;
    }
    let reason =
      "No matching quote was found in the supplied source material, so this cannot be treated as a confirmed requirement.";
    if (vagueOnlyClaim) {
      reason =
        "The source wording is too subjective or non-specific to be an actionable confirmed requirement. It is listed under Unclear Wording for clarification.";
    } else if (quoteCheck.verified && !supportingEvidence) {
      reason =
        "The quote exists in the supplied source material, but its key terms do not sufficiently support this claim. The claim may overstate or change what the client actually requested.";
    } else if (quoteCheck.matchStatus === "missing") {
      reason =
        "The AI did not provide an evidence quote from the supplied source material; reclassified as an unverified assumption.";
    } else if (hasSpeculativeLanguage) {
      reason =
        "Requirement wording contains speculative or assumed language and was separated from confirmed facts.";
    }

    flaggedAssumptions.push({
      id: `flagged-${id}`,
      claim: requirement,
      category: item.category,
      claimedQuote: quoteCheck.cleanedQuote,
      ...(quoteCheck.sourceKind
        ? { claimedSource: quoteCheck.sourceKind }
        : {}),
      reason,
      matchStatus: quoteCheck.matchStatus,
    });
  });

  const conflicts = new Map<number, string[]>();
  for (let i = 0; i < confirmedRequirements.length; i++) {
    for (let j = i + 1; j < confirmedRequirements.length; j++) {
      if (!requirementsConflict(confirmedRequirements[i].requirement, confirmedRequirements[j].requirement)) continue;
      conflicts.set(i, [...(conflicts.get(i) ?? []), confirmedRequirements[j].requirement]);
      conflicts.set(j, [...(conflicts.get(j) ?? []), confirmedRequirements[i].requirement]);
    }
  }
  for (let i = confirmedRequirements.length - 1; i >= 0; i--) {
    const opposing = conflicts.get(i);
    if (!opposing) continue;
    const [item] = confirmedRequirements.splice(i, 1);
    allUnclearWording.push({
      id: `conflict-${item.id}`, phrase: item.evidenceQuote,
      quoteVerified: true, matchStatus: item.matchStatus,
      issue: `Potential conflict with: ${opposing.join("; ")}`,
      clarificationNeeded: "Which conflicting requirement or value should take precedence?",
    });
  }
  if (conflicts.size) warnings.push(`${conflicts.size} potentially conflicting requirements moved to Unclear Wording for client review.`);
  const confirmedEvidence = new Set(confirmedRequirements.map((item) => normalizeForComparison(item.evidenceQuote)));
  const unclearWording = allUnclearWording.filter(
    (item) => !attachedUnclearIds.has(item.id) && !confirmedEvidence.has(normalizeForComparison(item.phrase))
  );

  const deliverables: VerifiedDeliverable[] = aiBrief.deliverables.map(
    (item, index) => {
      const quoteCheck = verifyQuoteAcrossSources(
        item.evidenceQuote,
        originalRequest,
        supplementalSources
      );
      if (item.evidenceQuote) {
        if (quoteCheck.verified) {
          verifiedQuotesCount += 1;
        } else {
          unverifiedQuotesCount += 1;
        }
      }

      const aiQuoteSupportsDeliverable =
        quoteCheck.verified &&
        deliverableIsSupportedByQuote(item.title, quoteCheck.cleanedQuote);
      const sourceQuote = aiQuoteSupportsDeliverable
        ? quoteCheck.cleanedQuote
        : findSupportingSourceQuote(item.title, originalRequest);
      const finalQuote = sourceQuote ?? quoteCheck.cleanedQuote;
      const finalQuoteCheck = finalQuote
        ? verifyQuoteAcrossSources(
            finalQuote,
            originalRequest,
            supplementalSources
          )
        : quoteCheck;
      if (sourceQuote && sourceQuote !== quoteCheck.cleanedQuote) {
        verifiedQuotesCount += 1;
      }
      const explicitlyRequested = Boolean(
        sourceQuote && finalQuoteCheck.verified
      );

      return {
        id: item.id || `deliv-${index + 1}`,
        title: item.title,
        description: item.description,
        evidenceQuote: finalQuote,
        ...(finalQuoteCheck.sourceKind
          ? { evidenceSource: finalQuoteCheck.sourceKind }
          : {}),
        quoteVerified: finalQuoteCheck.verified,
        matchStatus: finalQuoteCheck.matchStatus,
        source: explicitlyRequested ? "explicit_request" : "ai_suggested",
        completed: false,
      };
    }
  );

  const missingDecisionResult = detectMissingDecisions(
    decisionContext,
    aiBrief.missingInformation,
    projectType
  );

  const questionResult = normalizeClientQuestions(
    aiBrief.clientQuestions,
    missingDecisionResult.items,
    decisionContext,
    projectType
  );

  for (const req of confirmedRequirements.filter((item) => item.scopeClarification)) {
    const detail = req.scopeClarification!;
    const existing = questionResult.questions.find((item) => normalizeForComparison(item.question) === normalizeForComparison(detail));
    if (existing) existing.relatedRequirementId = req.id;
    else questionResult.questions.push({
      id: `question-scope-detail-${req.id}`, relatedRequirementId: req.id,
      question: `For “${req.requirement.slice(0, 240)}”, what should the client specify? ${detail}`.slice(0, 995),
      priority: "medium", category: "Scope", rationale: "The intent is confirmed but its measurable details remain open.",
    });
  }
  for (const unclear of unclearWording.filter((item) => !item.id.startsWith("conflict-") && item.quoteVerified)) {
    const existing = questionResult.questions.find((item) =>
      normalizeForComparison(item.question).includes(normalizeForComparison(unclear.phrase)) ||
      normalizeForComparison(item.question) === normalizeForComparison(unclear.clarificationNeeded));
    if (existing) {
      if (!existing.relatedUnclearId) existing.relatedUnclearId = unclear.id;
    } else {
      questionResult.questions.push({
        id: `question-clarify-${unclear.id}`, relatedUnclearId: unclear.id,
        question: `For “${unclear.phrase.slice(0, 240)}”, ${unclear.clarificationNeeded.replace(/[.!?]+$/, "").slice(0, 650)}?`,
        priority: "medium", category: "Scope", rationale: unclear.issue,
      });
    }
  }
  // Conflict candidates are actionable, even when the model omitted a question.
  const conflictItems = unclearWording.filter((item) => item.id.startsWith("conflict-"));
  if (conflictItems.length > 0) {
    questionResult.questions.unshift({
      id: "question-resolve-conflicts",
      question: conflictItems.length === 2
        ? `Which requirement takes precedence: “${conflictItems[0].phrase.slice(0, 350)}” or “${conflictItems[1].phrase.slice(0, 350)}”?`
        : "Which of the conflicting requirements listed in Unclear Wording should take precedence?",
      priority: "high", category: "Scope",
      rationale: "Conflicting client statements cannot both be treated as confirmed scope.",
    });
  }

  questionResult.questions.sort((a,b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);

  if (flaggedAssumptions.length > 0) {
    warnings.push(
      `${flaggedAssumptions.length} AI requirement claim${
        flaggedAssumptions.length === 1 ? " was" : "s were"
      } moved to Flagged Assumptions because supporting quotes could not be verified in the original request.`
    );
  }

  if (confirmedRequirements.length === 0 && aiBrief.confirmedRequirements.length > 0) {
    warnings.push(
      "None of the extracted requirements had verifiable quotes in the supplied source material. Review the client input or flagged assumptions carefully."
    );
  }

  if (missingDecisionResult.deterministicAddedCount > 0) {
    warnings.push(
      `Verification added ${missingDecisionResult.deterministicAddedCount} standard project decision gap${
        missingDecisionResult.deterministicAddedCount === 1 ? "" : "s"
      } not covered in the request.`
    );
  }

  const verification: VerificationSummary = {
    totalClaimsEvaluated: aiBrief.confirmedRequirements.length,
    verifiedRequirementsCount: confirmedRequirements.length,
    flaggedAssumptionsCount: flaggedAssumptions.length,
    verifiedQuotesCount,
    unverifiedQuotesCount,
    deterministicGapsAdded: missingDecisionResult.deterministicAddedCount,
    filteredQuestionsCount: questionResult.filteredCount,
    warnings,
  };

  return {
    projectTitle: aiBrief.projectTitle,
    projectSummary: aiBrief.projectSummary,
    confirmedRequirements,
    flaggedAssumptions,
    unclearWording,
    missingInformation: missingDecisionResult.items,
    deliverables,
    clientQuestions: questionResult.questions,
    verification,
  };
}
