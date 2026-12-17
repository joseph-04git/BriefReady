import { describe, expect, it } from "vitest";
import {
  formatCompleteBriefAsMarkdown,
  formatSectionAsMarkdown,
} from "@/lib/brief-formatter";
import { AnalyzeRequestSchema, AiBriefResponse } from "@/lib/schemas";
import {
  detectMissingDecisions,
  parseAndValidateAiResponse,
  verifyAiBrief,
  verifyQuoteInRequest,
} from "@/lib/verification";

const SAMPLE_REQUEST =
  "We need a clean and fast web portal where fitness members can see our schedule, book spots, and pay online. Coaches should manage their classes. Need it pretty soon!";

function makeAiBrief(
  overrides: Partial<AiBriefResponse> = {}
): AiBriefResponse {
  return {
    projectTitle: "Test Project",
    projectSummary: "A brief test project.",
    confirmedRequirements: [],
    unclearWording: [],
    missingInformation: [],
    deliverables: [],
    clientQuestions: [],
    ...overrides,
  };
}

describe("AnalyzeRequestSchema", () => {
  it("rejects requests shorter than 20 characters", () => {
    const res = AnalyzeRequestSchema.safeParse({ projectRequest: "Too short" });
    expect(res.success).toBe(false);
  });

  it("accepts a valid trimmed request", () => {
    const res = AnalyzeRequestSchema.safeParse({
      projectRequest: `   ${SAMPLE_REQUEST}   `,
    });
    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.data.projectRequest).toBe(SAMPLE_REQUEST);
    }
  });
});

describe("verifyQuoteInRequest", () => {
  it("detects an exact substring match", () => {
    const result = verifyQuoteInRequest(
      "members can see our schedule, book spots, and pay online",
      SAMPLE_REQUEST
    );
    expect(result).toEqual({
      verified: true,
      matchStatus: "exact",
      cleanedQuote: "members can see our schedule, book spots, and pay online",
    });
  });

  it("detects a normalized match across whitespace, smart quotes, and case", () => {
    const requestWithSmartQuotes =
      "We want a “clean” portal\nwhere   members can book spots.";
    const result = verifyQuoteInRequest(
      '"we want a "clean" portal where members can book spots"',
      requestWithSmartQuotes
    );
    expect(result.verified).toBe(true);
    expect(result.matchStatus).toBe("normalized");
  });

  it("returns the exact source substring for a normalized quote match", () => {
    const request = "Use a “low-power” sensor\nfor wildlife.";
    const result = verifyQuoteInRequest(
      'use a "low-power" sensor for wildlife.',
      request
    );

    expect(result.verified).toBe(true);
    expect(result.matchStatus).toBe("normalized");
    expect(result.cleanedQuote).toBe("Use a “low-power” sensor\nfor wildlife.");
  });

  it("matches a meaning-preserving paraphrase but returns only exact source text", () => {
    const request = "The system should work through Wi-Fi.";
    const result = verifyQuoteInRequest(
      "The system must operate via a WiFi connection.",
      request
    );

    expect(result).toEqual({
      verified: true,
      matchStatus: "normalized",
      cleanedQuote: request,
    });
  });

  it("normalizes contractions without changing the displayed source quote", () => {
    const request = "The model cannot explain the prediction.";
    const result = verifyQuoteInRequest(
      "The model can’t explain the prediction!",
      request
    );

    expect(result).toEqual({
      verified: true,
      matchStatus: "normalized",
      cleanedQuote: request,
    });
  });

  it("rejects fabricated quotes not present in the original request", () => {
    const result = verifyQuoteInRequest(
      "must integrate with Salesforce CRM and Apple Pay",
      SAMPLE_REQUEST
    );
    expect(result.verified).toBe(false);
    expect(result.matchStatus).toBe("not_found");
  });

  it("marks empty quotes as missing", () => {
    const result = verifyQuoteInRequest("   ", SAMPLE_REQUEST);
    expect(result.verified).toBe(false);
    expect(result.matchStatus).toBe("missing");
  });
});

describe("parseAndValidateAiResponse", () => {
  const validPayload: AiBriefResponse = {
    projectTitle: "Fitness Studio Booking Portal",
    projectSummary: "Web portal for class scheduling, bookings, and online payments.",
    confirmedRequirements: [
      {
        id: "req-1",
        requirement: "Members can view schedules, reserve class spots, and pay online.",
        category: "Functional",
        evidenceQuote: "members can see our schedule, book spots, and pay online",
      },
    ],
    unclearWording: [
      {
        id: "unclear-1",
        phrase: "clean and fast",
        issue: "Subjective performance and design criteria.",
        clarificationNeeded: "Define target load times and visual references.",
      },
    ],
    missingInformation: [
      {
        id: "missing-1",
        topic: "Payment provider",
        whyItMatters: "Impacts checkout integration and fees.",
        suggestedDecision: "Confirm Stripe or another processor.",
        priority: "high",
      },
    ],
    deliverables: [
      {
        id: "deliv-1",
        title: "Member booking & payment flow",
        description: "Schedule view, spot reservation, and checkout.",
        evidenceQuote: "book spots, and pay online",
      },
    ],
    clientQuestions: [
      {
        id: "q-1",
        question: "Which payment processor do you want to use for online bookings?",
        priority: "high",
        category: "Technical",
        rationale: "Required before estimating checkout work.",
      },
    ],
  };

  it("parses valid JSON wrapped in markdown code fences", () => {
    const fenced = "```json\n" + JSON.stringify(validPayload) + "\n```";
    const parsed = parseAndValidateAiResponse(fenced);
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.projectTitle).toBe("Fitness Studio Booking Portal");
    }
  });

  it("rejects malformed JSON safely", () => {
    const parsed = parseAndValidateAiResponse("{ not valid json ");
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.issues.length).toBeGreaterThan(0);
    }
  });

  it("rejects JSON missing required schema fields", () => {
    const parsed = parseAndValidateAiResponse(JSON.stringify({ projectTitle: "" }));
    expect(parsed.success).toBe(false);
  });

  it("normalizes mixed string and object items without inventing evidence", () => {
    const request = "Build a clean dashboard and provide monthly reports.";
    const parsed = parseAndValidateAiResponse(
      JSON.stringify({
        projectTitle: "Monthly Reports Dashboard",
        projectSummary: "A dashboard with monthly reporting.",
        confirmedRequirements: [
          "The dashboard should provide exports.",
          {
            requirement: "Monthly reports are provided.",
            evidenceQuote: null,
          },
        ],
        unclearWording: [
          "clean",
          "fast",
          {
            phrase: "monthly reports",
            issue: "The reporting interval is unclear.",
            clarificationNeeded: "Confirm the reporting period.",
          },
        ],
        missingInformation: ["Hosting", null],
        deliverables: ["Monthly report"],
        clientQuestions: ["Which reporting period should be used?"],
      }),
      request
    );

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.confirmedRequirements[0].evidenceQuote).toBe("");
      expect(parsed.data.confirmedRequirements[1].evidenceQuote).toBe("");
      expect(parsed.data.unclearWording.map((item) => item.phrase)).toEqual([
        "clean",
        "monthly reports",
      ]);
      expect(parsed.data.unclearWording[0].issue).toContain("interpretation");
      expect(parsed.data.missingInformation[0].topic).toBe("Hosting");
      expect(parsed.data.deliverables[0].evidenceQuote).toBe("");
      expect(parsed.data.clientQuestions[0].category).toBe("Scope");
    }
  });

  it("normalizes missing and null sections to empty arrays", () => {
    const parsed = parseAndValidateAiResponse(
      JSON.stringify({
        projectTitle: "A Project Brief",
        projectSummary: "A brief summary.",
        unclearWording: null,
        missingInformation: null,
      })
    );

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.confirmedRequirements).toEqual([]);
      expect(parsed.data.unclearWording).toEqual([]);
      expect(parsed.data.missingInformation).toEqual([]);
      expect(parsed.data.deliverables).toEqual([]);
      expect(parsed.data.clientQuestions).toEqual([]);
    }
  });

  it("does not fabricate missing required top-level fields", () => {
    const parsed = parseAndValidateAiResponse(
      JSON.stringify({ confirmedRequirements: [] })
    );
    expect(parsed.success).toBe(false);
  });
});

describe("verifyAiBrief", () => {
  it("verifies semantically equivalent claims and restores exact source evidence", () => {
    const request =
      "The system should display a confidence score and explain the prediction. The system should work through Wi-Fi.";
    const verified = verifyAiBrief(
      makeAiBrief({
        confirmedRequirements: [
          {
            id: "r-explanation",
            requirement: "Provide an explanation of the prediction.",
            category: "AI/ML",
            evidenceQuote: "explain the prediction",
          },
          {
            id: "r-wifi",
            requirement: "The system must operate through Wi-Fi connectivity.",
            category: "Integration",
            evidenceQuote: "The system should operate via a WiFi connection.",
          },
        ],
      }),
      request,
      "AI/ML Project"
    );

    expect(verified.confirmedRequirements).toHaveLength(2);
    expect(verified.confirmedRequirements[0].evidenceQuote).toBe(
      "explain the prediction"
    );
    expect(verified.confirmedRequirements[1]).toMatchObject({
      requirement: "The system should operate through Wi-Fi connectivity.",
      evidenceQuote: "The system should work through Wi-Fi.",
    });
    expect(verified.flaggedAssumptions).toHaveLength(0);
  });

  it("does not confirm a semantic paraphrase that adds an unsupported capability", () => {
    const request = "The system should work through Wi-Fi.";
    const verified = verifyAiBrief(
      makeAiBrief({
        confirmedRequirements: [
          {
            id: "r-unsupported",
            requirement:
              "The system must encrypt all personal data before sending it over Wi-Fi.",
            category: "Security",
            evidenceQuote: "The system should work through Wi-Fi.",
          },
        ],
      }),
      request,
      "IoT/Hardware"
    );

    expect(verified.confirmedRequirements).toHaveLength(0);
    expect(verified.flaggedAssumptions).toHaveLength(1);
  });

  it("keeps explicitly unselected AI/ML decisions missing and deduplicates aliases", () => {
    const request =
      "Build a fake news detection system using machine learning. I haven't selected the dataset, model or accuracy target.";
    const verified = verifyAiBrief(
      makeAiBrief({
        missingInformation: [
          {
            id: "m-dataset-one",
            topic: "Training dataset and data sources",
            whyItMatters: "The data determines model quality.",
            suggestedDecision: "Choose an appropriate data source.",
            priority: "high",
          },
          {
            id: "m-dataset-two",
            topic: "Dataset selection",
            whyItMatters: "Training data must be available.",
            suggestedDecision: "Confirm the dataset and its source.",
            priority: "medium",
          },
        ],
        confirmedRequirements: [
          {
            id: "r-ml",
            requirement: "The project should use machine learning.",
            category: "AI/ML",
            evidenceQuote: "using machine learning",
          },
        ],
      }),
      request,
      "AI/ML Project"
    );

    const topics = verified.missingInformation.map((item) => item.topic);
    expect(topics).toContain("Dataset selection and data sources");
    expect(topics).toContain("Model selection and architecture");
    expect(topics).toContain("Minimum accuracy target");
    expect(topics.filter((topic) => /dataset/i.test(topic))).toHaveLength(1);
    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.flaggedAssumptions).toHaveLength(0);
  });

  it("consolidates overlapping IoT decisions and asks one useful partial-timeline follow-up", () => {
    const request =
      "The smart home should work through Wi-Fi and be affordable. I want to complete it within two months; sensors and appliances are needed.";
    const verified = verifyAiBrief(
      makeAiBrief({
        unclearWording: [
          {
            id: "u-affordable",
            phrase: "affordable",
            issue: "No cost range is defined.",
            clarificationNeeded: "Specify a budget range.",
          },
        ],
        missingInformation: [
          {
            id: "m-power-one",
            topic: "Power consumption and backup",
            whyItMatters: "Uptime and running cost depend on power.",
            suggestedDecision: "Set a consumption target and backup runtime.",
            priority: "medium",
          },
          {
            id: "m-power-two",
            topic: "Power source and backup",
            whyItMatters: "Power availability affects operation.",
            suggestedDecision: "Choose a power source and backup plan.",
            priority: "high",
          },
          {
            id: "m-sensor-one",
            topic: "Sensor types and placement",
            whyItMatters: "Sensors must cover intended locations.",
            suggestedDecision: "Specify sensor types and placements.",
            priority: "medium",
          },
          {
            id: "m-sensor-two",
            topic: "Sensor placement locations",
            whyItMatters: "Location affects sensor coverage.",
            suggestedDecision: "List placement locations.",
            priority: "low",
          },
        ],
        clientQuestions: [
          {
            id: "q-sensor-types",
            question: "Which sensor types should the system use?",
            priority: "medium",
            category: "Technical",
            rationale: "Sensor selection affects coverage.",
          },
          {
            id: "q-sensor-locations",
            question: "Where should the sensors be placed?",
            priority: "low",
            category: "Technical",
            rationale: "Placement affects coverage.",
          },
          {
            id: "q-timeline-generic",
            question: "What is the target completion timeline?",
            priority: "high",
            category: "Timeline",
            rationale: "The schedule should be clear.",
          },
        ],
      }),
      request,
      "IoT/Hardware"
    );

    expect(verified.unclearWording.map((item) => item.phrase)).toContain(
      "affordable"
    );
    expect(
      verified.missingInformation.filter((item) =>
        /power source|consumption|backup/i.test(item.topic)
      )
    ).toHaveLength(1);
    expect(
      verified.missingInformation.filter((item) => /sensor/i.test(item.topic))
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.filter((item) => /sensor/i.test(item.question))
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.some((item) =>
        /target completion timeline/i.test(item.question)
      )
    ).toBe(false);
    expect(
      verified.clientQuestions.some(
        (item) =>
          /start date/i.test(item.question) &&
          /milestones within two months/i.test(item.question)
      )
    ).toBe(true);
  });

  it("labels Android APK output as requested but keeps repository and store guide suggested", () => {
    const request =
      "The student attendance application should support Android initially.";
    const verified = verifyAiBrief(
      makeAiBrief({
        deliverables: [
          {
            id: "d-android",
            title: "Android mobile application (APK)",
            description: "An Android attendance app package.",
            evidenceQuote: "",
          },
          {
            id: "d-repository",
            title: "Source code repository",
            description: "A repository containing the implementation.",
            evidenceQuote: "",
          },
          {
            id: "d-guide",
            title: "Google Play Store deployment guide",
            description: "Instructions for store deployment.",
            evidenceQuote: "",
          },
        ],
        clientQuestions: [
          {
            id: "q-safety",
            question:
              "What safety standards or installation restrictions must the hardware meet?",
            priority: "high",
            category: "Technical",
            rationale: "Hardware can have installation constraints.",
          },
          {
            id: "q-privacy",
            question: "Do GDPR and FERPA requirements apply?",
            priority: "high",
            category: "Technical",
            rationale: "Student data can be sensitive.",
          },
          {
            id: "q-ios",
            question: "Is iOS support required for the first release?",
            priority: "high",
            category: "Technical",
            rationale: "Platform support affects testing.",
          },
        ],
      }),
      request,
      "Mobile application"
    );

    expect(verified.deliverables.map((item) => item.source)).toEqual([
      "explicit_request",
      "ai_suggested",
      "ai_suggested",
    ]);
    expect(verified.deliverables[0].evidenceQuote).toBe(request);
    expect(
      verified.clientQuestions.some((item) => /safety standards/i.test(item.question))
    ).toBe(false);
    expect(
      verified.clientQuestions.find((item) => /privacy/i.test(item.question))
        ?.question
    ).toBe(
      "What data protection and privacy requirements apply in the region where this application will be used?"
    );
    expect(
      verified.clientQuestions.find((item) => /ios support/i.test(item.question))
        ?.priority
    ).toBe("low");
  });

  it("deduplicates event coordination and success questions while retaining arrangements as scope", () => {
    const request =
      "We need to arrange speakers, venue, certificates and refreshments for a college technology awareness event next semester for students.";
    const verified = verifyAiBrief(
      makeAiBrief({
        confirmedRequirements: [
          {
            id: "r-event",
            requirement:
              "The event should arrange speakers, venue, certificates and refreshments.",
            category: "Scope",
            evidenceQuote: request,
          },
          {
            id: "r-audience",
            requirement: "The event is for students.",
            category: "Users",
            evidenceQuote: request,
          },
        ],
        missingInformation: [
          {
            id: "m-contact",
            topic: "Primary point of contact",
            whyItMatters: "Someone must coordinate the event.",
            suggestedDecision: "Name the planning contact.",
            priority: "medium",
          },
          {
            id: "m-coordination",
            topic: "Planning, approvals, and event-day coordination",
            whyItMatters: "Ownership prevents planning gaps.",
            suggestedDecision: "Assign an owner for planning and event day.",
            priority: "medium",
          },
          {
            id: "m-success-one",
            topic: "Success metrics",
            whyItMatters: "Metrics determine whether objectives were achieved.",
            suggestedDecision: "Choose attendance or feedback indicators.",
            priority: "low",
          },
          {
            id: "m-success-two",
            topic: "How success should be measured",
            whyItMatters: "Evaluation helps assess outcomes.",
            suggestedDecision: "Agree how results will be evaluated.",
            priority: "low",
          },
        ],
        deliverables: [
          {
            id: "d-venue",
            title: "Venue booking confirmation",
            description: "Confirmation that a venue was booked.",
            evidenceQuote: "venue",
          },
          {
            id: "d-certificates",
            title: "Certificate design files",
            description: "Editable certificate artwork.",
            evidenceQuote: "certificates",
          },
        ],
        clientQuestions: [
          {
            id: "q-contact",
            question: "Who is the primary point of contact?",
            priority: "medium",
            category: "Scope",
            rationale: "Planning requires a responsible owner.",
          },
          {
            id: "q-coordination",
            question:
              "Who owns planning, approvals, and event-day coordination?",
            priority: "medium",
            category: "Scope",
            rationale: "Clear coordination ownership avoids gaps.",
          },
          {
            id: "q-metrics",
            question: "What success metrics should define success?",
            priority: "low",
            category: "Scope",
            rationale: "Measures help evaluate the event.",
          },
          {
            id: "q-measure",
            question: "How should success be measured?",
            priority: "low",
            category: "Scope",
            rationale: "Evaluation confirms outcomes.",
          },
        ],
      }),
      request,
      "General Project"
    );

    expect(verified.confirmedRequirements).toHaveLength(2);
    expect(verified.deliverables.map((item) => item.source)).toEqual([
      "ai_suggested",
      "ai_suggested",
    ]);
    expect(
      verified.missingInformation.filter((item) =>
        /coordination owner/i.test(item.topic)
      )
    ).toHaveLength(1);
    expect(
      verified.missingInformation.filter((item) => /success measures/i.test(item.topic))
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.filter((item) =>
        /point of contact|coordination/i.test(item.question)
      )
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.filter((item) =>
        /success metrics|success be measured/i.test(item.question)
      )
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.some((item) => /budget/i.test(item.question))
    ).toBe(true);
    expect(
      verified.clientQuestions.some((item) => /exact event date/i.test(item.question))
    ).toBe(true);
  });

  it("separates verified requirements from unsupported claims and speculative wording", () => {
    const aiResponse: AiBriefResponse = {
      projectTitle: "Studio Portal",
      projectSummary: "Booking portal.",
      confirmedRequirements: [
        {
          id: "req-1",
          requirement: "Coaches can manage their classes.",
          category: "Users",
          evidenceQuote: "Coaches should manage their classes",
        },
        {
          id: "req-2",
          requirement: "System must send automated SMS reminders via Twilio.",
          category: "Integration",
          evidenceQuote: "automated SMS reminders via Twilio",
        },
        {
          id: "req-3",
          requirement: "Members will probably need Google OAuth login.",
          category: "Users",
          evidenceQuote: "members can see our schedule",
        },
      ],
      unclearWording: [
        {
          id: "u-1",
          phrase: "pretty soon",
          issue: "No concrete launch date.",
          clarificationNeeded: "Ask for exact launch date.",
        },
      ],
      missingInformation: [],
      deliverables: [
        {
          id: "d-1",
          title: "Coach class management view",
          description: "Allow coaches to manage scheduled classes.",
          evidenceQuote: "Coaches should manage their classes",
        },
      ],
      clientQuestions: [
        {
          id: "q-bad",
          question: "Okay?",
          priority: "low",
          category: "Scope",
          rationale: "Too vague.",
        },
        {
          id: "q-1",
          question: "What date do you need the portal live for your members?",
          priority: "high",
          category: "Timeline",
          rationale: "Clarifies 'pretty soon'.",
        },
        {
          id: "q-dup",
          question: "What date do you need the portal live for your members?",
          priority: "medium",
          category: "Timeline",
          rationale: "Duplicate question.",
        },
      ],
    };

    const verified = verifyAiBrief(aiResponse, SAMPLE_REQUEST);

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.confirmedRequirements[0].id).toBe("req-1");
    expect(verified.confirmedRequirements[0].quoteVerified).toBe(true);

    // Both the fabricated quote (req-2) and speculative wording (req-3) are flagged
    expect(verified.flaggedAssumptions).toHaveLength(2);
    expect(verified.verification.flaggedAssumptionsCount).toBe(2);

    // Unclear phrase is verified in request
    expect(verified.unclearWording[0].quoteVerified).toBe(true);

    // Deterministic checks add missing budget/timeline/auth/hosting/design gaps
    expect(verified.verification.deterministicGapsAdded).toBeGreaterThan(0);

    // Non-actionable & duplicate questions were filtered out
    expect(verified.verification.filteredQuestionsCount).toBe(2);
    expect(verified.clientQuestions[0].priority).toBe("high");
  });

  it("does not duplicate missing decisions already detected by AI", () => {
    const { items, deterministicAddedCount } = detectMissingDecisions(
      "Need an e-commerce store.",
      [
        {
          id: "m-1",
          topic: "Target launch timeline",
          whyItMatters: "Defines sprint schedule.",
          suggestedDecision: "Pick a launch week.",
          priority: "high",
        },
      ]
    );

    const timelineItems = items.filter((i) =>
      /timeline|launch/i.test(i.topic)
    );
    expect(timelineItems).toHaveLength(1);
    expect(deterministicAddedCount).toBe(4);
  });

  it("confirms machine-learning intent and asks only for project-specific ML decisions", () => {
    const request = "I want to use machine learning for fake news detection.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Fake News Detection",
        projectSummary: "A machine-learning fake news detector.",
        confirmedRequirements: [
          {
            id: "r-ml",
            requirement: "The project should use machine learning.",
            category: "AI/ML",
            evidenceQuote: "I want to use machine learning",
          },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [
          {
            id: "d-detection",
            title: "Fake news detection system",
            description: "Detect fake news using machine learning.",
            evidenceQuote: "fake news detection",
          },
          {
            id: "d-model",
            title: "Trained model",
            description: "A model trained and tuned for the task.",
            evidenceQuote: "",
          },
          {
            id: "d-api",
            title: "Prediction API",
            description: "An API for consuming predictions.",
            evidenceQuote: "",
          },
          {
            id: "d-report",
            title: "Testing report",
            description: "A report documenting test results.",
            evidenceQuote: "",
          },
          {
            id: "d-documentation",
            title: "Project documentation",
            description: "Documentation explaining how to operate the system.",
            evidenceQuote: "",
          },
        ],
        clientQuestions: [
          {
            id: "q-dataset-one",
            question: "Which dataset or data sources should be used for training?",
            priority: "high",
            category: "Technical",
            rationale: "The model needs training data.",
          },
          {
            id: "q-dataset-two",
            question: "What training data source do you want to use?",
            priority: "medium",
            category: "Technical",
            rationale: "The dataset needs to be identified.",
          },
        ],
      },
      request,
      "AI/ML Project"
    );

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.confirmedRequirements[0].evidenceQuote).toBe(
      "I want to use machine learning"
    );
    expect(verified.flaggedAssumptions).toHaveLength(0);
    expect(verified.deliverables.map((item) => item.source)).toEqual([
      "explicit_request",
      "ai_suggested",
      "ai_suggested",
      "ai_suggested",
      "ai_suggested",
    ]);
    expect(verified.missingInformation.map((item) => item.topic)).toEqual(
      expect.arrayContaining([
        "Training dataset and data sources",
        "Model selection and architecture",
        "Training and fine-tuning approach",
        "Evaluation metrics",
        "Minimum accuracy target",
        "Confidence scores and explainability",
      ])
    );
    expect(
      verified.clientQuestions.filter((item) =>
        /dataset/i.test(item.question)
      )
    ).toHaveLength(1);
    expect(
      verified.clientQuestions.some((item) =>
        /accuracy/i.test(item.question)
      )
    ).toBe(true);
  });

  it("classifies Android attendance apps as requested and keeps inferred artifacts suggested", () => {
    const request = "I need an Android attendance application for students.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Student Attendance App",
        projectSummary: "An Android application for student attendance.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [
          {
            id: "d-app",
            title: "Android attendance application",
            description: "Record student attendance on Android.",
            evidenceQuote: "",
          },
          {
            id: "d-api",
            title: "Attendance API",
            description: "A backend API for attendance records.",
            evidenceQuote: "",
          },
          {
            id: "d-report",
            title: "Attendance testing report",
            description: "A document of test cases and results.",
            evidenceQuote: "",
          },
        ],
        clientQuestions: [],
      },
      request,
      "Mobile application"
    );

    expect(verified.deliverables[0].source).toBe("explicit_request");
    expect(verified.deliverables[0].evidenceQuote).toBe(request);
    expect(verified.deliverables.slice(1).map((item) => item.source)).toEqual([
      "ai_suggested",
      "ai_suggested",
    ]);
    expect(
      verified.clientQuestions.some((item) =>
        /attendance percentage|notification/i.test(item.question)
      )
    ).toBe(true);
    expect(verified.missingInformation.map((item) => item.topic)).toEqual(
      expect.arrayContaining([
        "iOS support plan",
        "Attendance notification threshold",
        "Attendance report specifications",
      ])
    );
  });

  it("asks about payment providers only when online payment or checkout is requested", () => {
    const request =
      "Create an online shopping website where customers can buy products.";
    const simpleStore = verifyAiBrief(
      {
        projectTitle: "Online Shopping Website",
        projectSummary: "Customers can browse and buy products online.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request,
      "Website"
    );

    expect(
      simpleStore.missingInformation.map((item) => item.topic)
    ).not.toContain("Payment provider and checkout");
    expect(
      simpleStore.clientQuestions.some((item) => /payment provider/i.test(item.question))
    ).toBe(false);

    const checkoutRequest =
      "Create an online shopping website with checkout and online payments.";
    const paymentRequested = verifyAiBrief(
      {
        projectTitle: "Online Shopping Website",
        projectSummary: "Customers can browse and pay online.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      checkoutRequest,
      "Website"
    );

    expect(paymentRequested.missingInformation.map((item) => item.topic)).toContain(
      "Payment provider and checkout"
    );
    expect(paymentRequested.clientQuestions).toContainEqual(
      expect.objectContaining({
        question: "Which payment provider should the online store use?",
        priority: "high",
      })
    );
  });

  it("deduplicates vague phrases and suppresses 'smart' for a smart-home domain term", () => {
    const request =
      "The smart home should be reliable, reliable, cheap, and cheap to run.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Smart Home",
        projectSummary: "A reliable smart home system.",
        confirmedRequirements: [],
        unclearWording: [
          {
            id: "u-reliable-1",
            phrase: "reliable",
            issue: "Reliability is not measurable.",
            clarificationNeeded: "Specify uptime expectations.",
          },
          {
            id: "u-reliable-2",
            phrase: "reliable",
            issue: "Reliability is not measurable.",
            clarificationNeeded: "Specify uptime expectations.",
          },
          {
            id: "u-smart",
            phrase: "smart",
            issue: "The term is broad.",
            clarificationNeeded: "Define smart behaviour.",
          },
        ],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request,
      "IoT/Hardware"
    );

    const phrases = verified.unclearWording.map((item) =>
      item.phrase.toLowerCase()
    );
    expect(phrases.filter((phrase) => phrase === "reliable")).toHaveLength(1);
    expect(phrases).not.toContain("smart");
    expect(phrases.filter((phrase) => phrase === "cheap")).toHaveLength(1);
  });

  it("asks the smart-home device-scope question without adding agriculture gaps", () => {
    const request =
      "A smart home automation system connects sensors and appliances over Wi-Fi and includes a mobile application.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Smart Home Automation",
        projectSummary: "A connected system for home devices.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [
          {
            id: "d-mobile",
            title: "Mobile application",
            description: "Control smart-home appliances from a mobile app.",
            evidenceQuote: "mobile application",
          },
        ],
        clientQuestions: [],
      },
      request,
      "IoT/Hardware"
    );

    expect(verified.clientQuestions).toContainEqual(
      expect.objectContaining({
        question:
          "Which appliances and how many devices should the system control?",
      })
    );
    expect(verified.deliverables[0].source).toBe("explicit_request");
    expect(
      verified.missingInformation.some((item) =>
        /animal|crop|field/i.test(item.topic)
      )
    ).toBe(false);
  });

  it("does not ask for dataset or accuracy already specified by the client", () => {
    const request =
      "Use the Kaggle dataset and require at least 92% evaluation accuracy.";
    const verified = verifyAiBrief(
      {
        projectTitle: "ML Classifier",
        projectSummary: "A classifier trained on an identified dataset.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [
          {
            id: "q-dataset",
            question: "Which dataset or data sources should be used for training?",
            priority: "high",
            category: "Technical",
            rationale: "The model needs training data.",
          },
          {
            id: "q-accuracy",
            question: "What minimum evaluation accuracy is acceptable?",
            priority: "high",
            category: "Technical",
            rationale: "An acceptance target is required.",
          },
        ],
      },
      request,
      "AI/ML Project"
    );

    expect(
      verified.clientQuestions.some((item) =>
        /dataset|accuracy/i.test(item.question)
      )
    ).toBe(false);
    expect(
      verified.missingInformation.some((item) =>
        /dataset|accuracy/i.test(item.topic)
      )
    ).toBe(false);
  });


  it("moves vague-only claims such as modern and soon out of confirmed requirements", () => {
    const request = "We need a modern website and want to launch soon.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Modern Website",
        projectSummary: "A website with a modern visual style.",
        confirmedRequirements: [
          { id: "r-modern", requirement: "The website should look modern.", category: "Design", evidenceQuote: "modern" },
          { id: "r-soon", requirement: "The project should launch soon.", category: "Timeline", evidenceQuote: "soon" },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(0);
    expect(verified.flaggedAssumptions).toHaveLength(0);
    expect(verified.unclearWording.map((item) => item.phrase)).toEqual(
      expect.arrayContaining(["modern", "soon"])
    );
  });


  it("rejects a real quote when it does not support the AI claim", () => {
    const request = "Customers can see our product catalog.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Product Catalog",
        projectSummary: "A catalog for customers.",
        confirmedRequirements: [
          {
            id: "r-unrelated",
            requirement: "The platform will provide AI-powered personalized recommendations.",
            category: "Functional",
            evidenceQuote: "Customers can see our product catalog",
          },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(0);
    expect(verified.flaggedAssumptions).toHaveLength(1);
    expect(verified.flaggedAssumptions[0].reason).toContain("key terms do not sufficiently support");
  });

  it("keeps concrete functionality confirmed while flagging vague modifiers", () => {
    const request = "Members can book classes through a clean and fast portal.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Class Booking Portal",
        projectSummary: "Members can book classes.",
        confirmedRequirements: [
          { id: "r-book", requirement: "Members can book classes.", category: "Functional", evidenceQuote: "Members can book classes" },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.unclearWording.map((item) => item.phrase)).toEqual(
      expect.arrayContaining(["clean", "fast"])
    );
  });

  it("keeps a measurable intent confirmed and avoids repeating its clarification", () => {
    const request = "The sensor should consume less electricity.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Low-Power Sensor",
        projectSummary: "A sensor that consumes less electricity.",
        confirmedRequirements: [
          {
            id: "r-energy",
            requirement: "The sensor should consume less electricity.",
            category: "Performance",
            evidenceQuote: "The sensor should consume less electricity.",
          },
        ],
        unclearWording: [
          {
            id: "u-energy",
            phrase: "consume less electricity",
            issue: "The desired reduction is not quantified.",
            clarificationNeeded: "Specify a measurable energy target.",
          },
          {
            id: "u-energy-repeat",
            phrase: "consume less electricity",
            issue: "The desired reduction is not quantified.",
            clarificationNeeded: "Ask for the energy savings goal.",
          },
        ],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.confirmedRequirements[0].scopeClarification).toBe(
      "Confirm the target energy or power reduction (for example, a percentage or kWh) and the measurement period."
    );
    expect(verified.unclearWording).toHaveLength(0);
  });

  it("consolidates duplicate clarification variants for the same vague phrase", () => {
    const request = "Members can book classes through a fast portal.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Class Booking Portal",
        projectSummary: "Members can book classes.",
        confirmedRequirements: [
          {
            id: "r-fast-booking",
            requirement: "Members can book classes through a fast portal.",
            category: "Functional",
            evidenceQuote: request,
          },
        ],
        unclearWording: [
          {
            id: "u-fast-one",
            phrase: "fast",
            issue: "Performance is not measurable.",
            clarificationNeeded: "Specify a target response time.",
          },
          {
            id: "u-fast-two",
            phrase: "fast",
            issue: "Performance is not measurable.",
            clarificationNeeded: "Define an acceptable page-load time.",
          },
        ],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.confirmedRequirements[0].scopeClarification).toBe(
      "fast: Specify a target response time."
    );
    expect(verified.unclearWording).toHaveLength(0);
  });

  it("preserves source modality when verifying semantically equivalent wording", () => {
    const request = "The system should work at night.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Night Operation",
        projectSummary: "The system works at night.",
        confirmedRequirements: [
          {
            id: "r-night",
            requirement: "The system must operate at night.",
            category: "Functional",
            evidenceQuote: "The system should work at night.",
          },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [],
        clientQuestions: [],
      },
      request
    );

    expect(verified.confirmedRequirements).toHaveLength(1);
    expect(verified.confirmedRequirements[0].requirement).toBe(
      "The system should operate at night."
    );
    expect(verified.confirmedRequirements[0].evidenceQuote).toBe(request);
  });

  it("separates explicit deliverables from AI suggestions and asks for wildlife species", () => {
    const request =
      "We need wildlife detection and a detailed dashboard for researchers.";
    const verified = verifyAiBrief(
      {
        projectTitle: "Wildlife Detection Dashboard",
        projectSummary: "Detect wildlife and provide a researcher dashboard.",
        confirmedRequirements: [],
        unclearWording: [],
        missingInformation: [],
        deliverables: [
          {
            id: "d-explicit",
            title: "Wildlife detection",
            description: "Detect wildlife for researchers.",
            evidenceQuote: "wildlife detection",
          },
          {
            id: "d-suggested",
            title: "Admin dashboard",
            description: "Manage detection settings.",
            evidenceQuote: "",
          },
        ],
        clientQuestions: [],
      },
      request
    );

    expect(verified.deliverables.map((item) => item.source)).toEqual([
      "explicit_request",
      "ai_suggested",
    ]);
    expect(verified.clientQuestions).toContainEqual(
      expect.objectContaining({
        question: "Which animal species must the system detect?",
      })
    );

    const deliverablesMarkdown = formatSectionAsMarkdown(
      verified,
      "deliverables"
    );
    expect(deliverablesMarkdown).toContain("Client-requested");
    expect(deliverablesMarkdown).toContain("AI suggestion — confirm scope");
  });

  it("formats markdown exports cleanly with edited state and checklist marks", () => {
    const verified = verifyAiBrief(
      {
        projectTitle: "Test Project",
        projectSummary: "Summary text.",
        confirmedRequirements: [
          {
            id: "r1",
            requirement: "Online booking",
            category: "Functional",
            evidenceQuote: "book spots",
          },
        ],
        unclearWording: [],
        missingInformation: [],
        deliverables: [
          {
            id: "d1",
            title: "Booking UI",
            description: "Calendar and checkout.",
            evidenceQuote: "book spots",
          },
        ],
        clientQuestions: [],
      },
      SAMPLE_REQUEST
    );

    verified.deliverables[0].completed = true;

    const deliverablesMd = formatSectionAsMarkdown(verified, "deliverables");
    expect(deliverablesMd).toContain("- [x] **Booking UI**");

    const fullMd = formatCompleteBriefAsMarkdown(verified);
    expect(fullMd).toContain("# Test Project");
    expect(fullMd).toContain("## Confirmed Requirements");
    expect(fullMd).toContain("## Questions for Client");
  });
});
