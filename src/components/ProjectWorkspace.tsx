"use client";

import {
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Activity,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BookOpenCheck,
  Check,
  CircleHelp,
  Download,
  FileCheck2,
  FileText,
  GitCompareArrows,
  LayoutDashboard,
  Loader2,
  MessageSquareText,
  Network,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type {
  AnalyzeApiSuccess,
  ClientClarification,
  ProjectType,
  SemanticReviewApiResponse,
  VerificationSource,
  VerifiedProjectBrief,
} from "@/lib/schemas";
import { SemanticReviewApiResponseSchema } from "@/lib/schemas";
import { normalizeForComparison } from "@/lib/verification";
import {
  buildRequirementLedger,
  calculateReadiness,
  compareScopeRequests,
  deriveSuggestedDependencies,
  getDependencyNodes,
  layoutDependencyGraph,
  detectRequirementContradictions,
  extractProjectConstraints,
  generateAcceptanceCriterion,
  validateDependencyGraph,
  updateAcceptanceCriterion,
  type AcceptanceCriterion,
  type RequirementLedgerItem,
} from "@/lib/project-domain";
import {
  applyClientAnswer,
  addClarificationFollowUp,
  addWorkspaceVersion,
  buildConfirmedClarificationContext,
  clearWorkspaceStore,
  createWorkspaceProject,
  createWorkspaceStore,
  findActiveProject,
  readWorkspaceStore,
  replaceProject,
  restoreWorkspaceVersion,
  selectProject,
  updateApprovedBaseline,
  updateProjectAcceptanceCriteria,
  updateWorkspaceResult,
  writeWorkspaceStore,
  type WorkspaceProject,
  type WorkspaceStore,
} from "@/lib/workspace-state";
import {
  formatSectionAsMarkdown,
} from "@/lib/brief-formatter";
import { BriefResults } from "./BriefResults";

type WorkspaceSection =
  | "overview"
  | "analysis"
  | "verification"
  | "readiness"
  | "clarification"
  | "scope"
  | "dependencies"
  | "criteria"
  | "history"
  | "exports";

const WORKSPACE_SECTIONS: Array<{
  id: WorkspaceSection;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "overview", label: "Project overview", icon: LayoutDashboard },
  { id: "analysis", label: "Brief analysis", icon: FileText },
  { id: "verification", label: "Semantic verification", icon: ShieldCheck },
  { id: "readiness", label: "Project readiness", icon: Activity },
  { id: "clarification", label: "Client clarification", icon: MessageSquareText },
  { id: "scope", label: "Scope Guardian", icon: GitCompareArrows },
  { id: "dependencies", label: "Dependency map", icon: Network },
  { id: "criteria", label: "Acceptance criteria", icon: BookOpenCheck },
  { id: "history", label: "Version history", icon: Archive },
  { id: "exports", label: "Export center", icon: Download },
];

const PANEL_CLASS =
  "rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-5 sm:p-6";
const INPUT_CLASS =
  "w-full rounded-lg border border-white/10 bg-[#070b14] px-3 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:border-violet-500 focus:outline-none";
const BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.1] disabled:cursor-not-allowed disabled:opacity-50";
const PRIMARY_BUTTON_CLASS =
  "inline-flex items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-violet-600 to-blue-600 px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:from-violet-500 hover:to-blue-500 disabled:cursor-not-allowed disabled:opacity-50";

interface ExportOptions {
  originalRequest: boolean;
  confirmedRequirements: boolean;
  sourceEvidence: boolean;
  projectConstraints: boolean;
  semanticFindings: boolean;
  missingDecisions: boolean;
  clientAnswers: boolean;
  readiness: boolean;
  scopeChanges: boolean;
  dependencies: boolean;
  acceptanceCriteria: boolean;
  deliverables: boolean;
}

const DEFAULT_EXPORT_OPTIONS: ExportOptions = {
  originalRequest: true,
  confirmedRequirements: true,
  sourceEvidence: true,
  projectConstraints: true,
  semanticFindings: true,
  missingDecisions: true,
  clientAnswers: true,
  readiness: true,
  scopeChanges: true,
  dependencies: true,
  acceptanceCriteria: true,
  deliverables: true,
};

interface ProjectWorkspaceProps {
  initialResult: AnalyzeApiSuccess | null;
  initialSource: string;
  onReanalyze: (
    originalRequest: string,
    projectType: ProjectType,
    clarifications: ClientClarification[]
  ) => Promise<AnalyzeApiSuccess>;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function selectedSourceEvidence(
  project: WorkspaceProject
): VerificationSource[] {
  return buildConfirmedClarificationContext(project).map((item) => ({
    id: item.id,
    label: `Client answer: ${item.question}`,
    text: item.answer,
    kind: "client_clarification",
  }));
}

function categoryColor(category: string): string {
  if (category === "Project constraint") {
    return "border-blue-500/30 bg-blue-500/10 text-blue-200";
  }
  if (category === "Non-functional") {
    return "border-amber-500/30 bg-amber-500/10 text-amber-200";
  }
  if (category === "Business") {
    return "border-cyan-500/30 bg-cyan-500/10 text-cyan-200";
  }
  if (category === "Assumption") {
    return "border-rose-500/30 bg-rose-500/10 text-rose-200";
  }
  return "border-violet-500/30 bg-violet-500/10 text-violet-200";
}

function labelForEvidence(item: RequirementLedgerItem): string {
  if (item.evidenceStatus === "approximate") {
    return "Approximate match · not confirmed";
  }
  if (item.evidenceStatus === "unsupported") {
    return "Unsupported · not confirmed";
  }
  return item.evidenceStatus === "exact" ? "Exact source match" : "Normalized source match";
}

function readinessColor(score: number): string {
  if (score >= 80) return "text-emerald-300";
  if (score >= 55) return "text-amber-300";
  return "text-rose-300";
}

function briefComparisonItems(brief: VerifiedProjectBrief): string[] {
  return [
    ...brief.confirmedRequirements.map(
      (item) => `Confirmed requirement: ${item.requirement}`
    ),
    ...brief.flaggedAssumptions.map(
      (item) => `Flagged assumption: ${item.claim}`
    ),
    ...brief.unclearWording.map(
      (item) => `Unclear wording: ${item.phrase}`
    ),
    ...brief.missingInformation.map(
      (item) => `Open decision: ${item.topic}`
    ),
  ];
}

export function ProjectWorkspace({
  initialResult,
  initialSource,
  onReanalyze,
}: ProjectWorkspaceProps) {
  const [store, setStore] = useState<WorkspaceStore>(createWorkspaceStore());
  const [hydrated, setHydrated] = useState(false);
  const [activeSection, setActiveSection] = useState<WorkspaceSection>("overview");
  const [storageError, setStorageError] = useState("");
  const [actionError, setActionError] = useState("");
  const [actionNotice, setActionNotice] = useState("");
  const [pendingAnalysis, setPendingResult] = useState<{projectId: string; updatedAt: string; result: AnalyzeApiSuccess} | null>(null);
  const [isReanalyzing, setIsReanalyzing] = useState(false);
  const [isReviewing, setIsReviewing] = useState(false);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [followUpDrafts, setFollowUpDrafts] = useState<Record<string, string>>({});
  const [scopeDraft, setScopeDraft] = useState("");
  const [scopeMode, setScopeMode] = useState<"incremental" | "complete">("incremental");
  const [versionName, setVersionName] = useState("");
  const [comparisonVersionId, setComparisonVersionId] = useState("");
  const [reviewResult, setReviewResult] = useState<{
    projectId: string;
    analyzedAt: string;
    review: SemanticReviewApiResponse;
  } | null>(null);
  const [selectedRequirement, setSelectedRequirement] =
    useState<RequirementLedgerItem | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [exportOptions, setExportOptions] = useState(DEFAULT_EXPORT_OPTIONS);
  const handledAnalysis = useRef<string | null>(null);
  const reanalysisBusy = useRef(false);
  const reviewBusy = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const readResult = readWorkspaceStore();
      if (readResult.success) {
        setStore(readResult.store);
      } else {
        setStorageError(readResult.error);
      }
      setHydrated(true);
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    if (!hydrated || !initialResult) return;
    const timer = window.setTimeout(() => {
      const analysisId = initialResult.meta.analyzedAt;
      if (handledAnalysis.current === analysisId) return;
      handledAnalysis.current = analysisId;

      const previousProject = store.projects.find(
        (project) => project.result.meta.analyzedAt === analysisId
      );
      if (previousProject) {
        const nextStore = selectProject(store, previousProject.id);
        setStore(nextStore);
        return;
      }

      const newProject = createWorkspaceProject(initialResult, initialSource);
      const nextStore = replaceProject(store, newProject);
      setStore(nextStore);
      const writeResult = writeWorkspaceStore(nextStore);
      setStorageError(writeResult.success ? "" : writeResult.error);
      setActiveSection("overview");
      setPendingResult(null);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hydrated, initialResult, initialSource, store]);

  const project = findActiveProject(store);
  const projectId = project?.id;
  const projectAnalyzedAt = project?.result.meta.analyzedAt;
  const pendingResult = pendingAnalysis && pendingAnalysis.projectId === projectId && pendingAnalysis.updatedAt === project?.updatedAt ? pendingAnalysis.result : null;
  const semanticReview =
    reviewResult &&
    reviewResult.projectId === projectId &&
    reviewResult.analyzedAt === projectAnalyzedAt
      ? reviewResult.review
      : null;
  const comparisonVersion = project?.versions.find(
    (version) => version.id === comparisonVersionId
  );
  const versionDiff = comparisonVersion && project
    ? {
        added: briefComparisonItems(project.result.brief).filter(
          (item) =>
            !briefComparisonItems(comparisonVersion.result.brief).some(
              (previous) =>
                normalizeForComparison(previous) === normalizeForComparison(item)
            )
        ),
        removed: briefComparisonItems(comparisonVersion.result.brief).filter(
          (item) =>
            !briefComparisonItems(project.result.brief).some(
              (current) =>
                normalizeForComparison(current) === normalizeForComparison(item)
            )
        ),
      }
    : null;
  const supplementalSources = project ? selectedSourceEvidence(project) : [];
  const ledger = project
    ? buildRequirementLedger(
        project.result.brief,
        project.originalRequest,
        supplementalSources
      )
    : [];
  const constraints = project
    ? [
        ...extractProjectConstraints(project.originalRequest),
        ...supplementalSources.flatMap((source) =>
          extractProjectConstraints(source.text).map((item) => ({
            ...item,
            id: `${source.id}-${item.id}`,
          }))
        ),
      ]
    : [];
  const contradictions = detectRequirementContradictions(ledger);
  const readiness = project
    ? calculateReadiness(project.result.brief, contradictions.length)
    : null;
  const dependencyNodes = getDependencyNodes(ledger);
  const dependencies = deriveSuggestedDependencies(dependencyNodes);
  const dependencyLayout = layoutDependencyGraph(dependencyNodes.map((item) => item.id), dependencies);
  const dependencyValidation = validateDependencyGraph(
    dependencyNodes.map((item) => item.id),
    dependencies
  );
  const selectedDependency = dependencyNodes.find((item) => item.id === selectedRequirement?.id);
  const criteria = ledger.filter((item) => item.verified).map((item) =>
    project?.acceptanceCriteria.find((criterion) => criterion.requirementId === item.id) ??
    generateAcceptanceCriterion(item)
  );

  const persistStore = (nextStore: WorkspaceStore) => {
    setStore(nextStore);
    const writeResult = writeWorkspaceStore(nextStore);
    setStorageError(writeResult.success ? "" : writeResult.error);
  };

  const saveProject = (nextProject: WorkspaceProject) => {
    persistStore(replaceProject(store, nextProject));
  };

  const openSection = (section: WorkspaceSection) => {
    setActionError("");
    setActiveSection(section);
    if (
      section === "criteria" &&
      project &&
      project.acceptanceCriteria.length === 0
    ) {
      saveProject(
        updateProjectAcceptanceCriteria(
          project,
          ledger.filter((item) => item.verified).map(generateAcceptanceCriterion)
        )
      );
    }
  };

  const handleUpdateBrief = (brief: VerifiedProjectBrief) => {
    if (!project) return;
    saveProject({
      ...project,
      updatedAt: new Date().toISOString(),
      result: { ...project.result, brief },
    });
  };

  const applyAnswer = (threadId: string, answer: string, resolve: boolean) => {
    if (!project || isReanalyzing) return false;
    const applied = applyClientAnswer(project, threadId, answer, resolve);
    if (!applied.success) {
      setActionError(applied.error);
      return false;
    }
    setActionError("");
    setActionNotice(resolve ? "Answer confirmed. Brief, questions and exports updated." : "Answer saved for follow-up.");
    setReviewResult(null);
    setPendingResult(null);
    saveProject(applied.project);
    return true;
  };

  const handleAnswerSubmit = (threadId: string, resolve: boolean) => {
    if (applyAnswer(threadId, answerDrafts[threadId] ?? "", resolve)) {
      setAnswerDrafts((current) => ({ ...current, [threadId]: "" }));
    }
  };

  const handleQuestionAnswer = (questionId: string, answer: string, resolve: boolean) => {
    if (!project) return false;
    const question = project.result.brief.clientQuestions.find((item) => item.id === questionId);
    const thread = project.clarifications.find((item) => item.questionId === questionId || normalizeForComparison(item.question) === normalizeForComparison(question?.question ?? ""));
    if (!thread) {
      setActionError("This question is no longer open. Refresh the project and try again.");
      return false;
    }
    return applyAnswer(thread.id, answer, resolve);
  };

  const handleAddFollowUp = (threadId: string) => {
    if (!project) return;
    const question = followUpDrafts[threadId]?.trim();
    if (!question) return;
    const clarifications = project.clarifications.map((thread) =>
      thread.id === threadId
        ? addClarificationFollowUp(thread, question)
        : thread
    );
    setFollowUpDrafts((current) => ({ ...current, [threadId]: "" }));
    saveProject({ ...project, clarifications, updatedAt: new Date().toISOString() });
  };

  const handleReanalyze = async () => {
    if (!project || reanalysisBusy.current) return;
    reanalysisBusy.current = true;
    setIsReanalyzing(true);
    setActionError("");
    setPendingResult(null);
    try {
      const result = await onReanalyze(
        project.originalRequest,
        project.projectType,
        buildConfirmedClarificationContext(project)
      );
      setPendingResult({ projectId: project.id, updatedAt: project.updatedAt, result });
      setActiveSection("clarification");
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Reanalysis failed."
      );
    } finally {
      reanalysisBusy.current = false;
      setIsReanalyzing(false);
    }
  };

  const handleSemanticReview = async () => {
    if (!project || reviewBusy.current) return;
    reviewBusy.current = true;
    setActionError("");
    setReviewResult(null);
    setIsReviewing(true);
    try {
      const response = await fetch("/api/review", {
        method: "POST",
        signal: AbortSignal.timeout(42_000),
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          originalRequest: project.originalRequest,
          supplementalSources: supplementalSources.map(
            ({ id, label, text }) => ({ id, label, text })
          ),
          requirements: project.result.brief.confirmedRequirements.map(
            ({ id, requirement }) => ({ id, requirement })
          ),
          scopeUpdate: scopeDraft,
        }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) {
        const apiError = payload as { error?: string };
        throw new Error(apiError.error || "Semantic review failed.");
      }
      const parsed = SemanticReviewApiResponseSchema.safeParse(payload);
      if (!parsed.success) {
        throw new Error("Semantic review response failed validation.");
      }
      setReviewResult({
        projectId: project.id,
        analyzedAt: project.result.meta.analyzedAt,
        review: parsed.data,
      });
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : "Semantic review failed."
      );
    } finally {
      reviewBusy.current = false;
      setIsReviewing(false);
    }
  };

  const acceptReanalysis = () => {
    if (!project || !pendingResult) return;
    const merged = updateWorkspaceResult(project, pendingResult);
    const withVersion = addWorkspaceVersion(
      merged,
      `Clarified brief ${merged.versions.length}`
    );
    saveProject(withVersion);
    setPendingResult(null);
  };

  const analyzeScopeChange = () => {
    if (!project) return;
    const generated = compareScopeRequests(
      project.approvedBaseline,
      scopeDraft,
      scopeMode
    );
    const previous = new Map(
      project.scopeChanges.map((item) => [item.id, item.status])
    );
    const scopeChanges = generated.map((item) => ({
      ...item,
      status: previous.get(item.id) ?? item.status,
    }));
    saveProject({ ...project, scopeChanges, updatedAt: new Date().toISOString() });
    if (generated.length === 0) {
      setActionError("No scope changes were detected for this comparison.");
    }
  };

  const updateScopeChange = (
    changeId: string,
    status: "accepted" | "rejected" | "discuss"
  ) => {
    if (!project) return;
    saveProject(updateApprovedBaseline(project, changeId, status));
  };

  const updateCriterion = (
    criterionId: string,
    updates: Partial<Pick<AcceptanceCriterion, "text" | "status">>
  ) => {
    if (!project) return;
    const nextCriteria = criteria.map((criterion) =>
      criterion.id === criterionId
        ? updateAcceptanceCriterion(criterion, updates)
        : criterion
    );
    saveProject(updateProjectAcceptanceCriteria(project, nextCriteria));
  };

  const saveNamedVersion = () => {
    if (!project || !versionName.trim()) return;
    saveProject(addWorkspaceVersion(project, versionName));
    setVersionName("");
  };

  const handleRestoreVersion = (versionId: string) => {
    if (!project) return;
    const version = project.versions.find((item) => item.id === versionId);
    if (!version) return;
    if (
      !window.confirm(
        `Restore “${version.name}”? The current brief will be replaced by that saved version.`
      )
    ) {
      return;
    }
    const restored = restoreWorkspaceVersion(project, versionId);
    if (!restored) {
      setActionError("That saved version could not be found.");
      return;
    }
    saveProject(restored);
    setActiveSection("overview");
  };

  const createExport = (): string => {
    if (!project || !readiness) return "";
    const brief = project.result.brief;
    const sections = [`# ${brief.projectTitle}`, "", brief.projectSummary];
    if (exportOptions.originalRequest) {
      sections.push("", "## Original client request", "", project.originalRequest);
    }
    if (exportOptions.confirmedRequirements) {
      sections.push(
        "",
        formatSectionAsMarkdown(brief, "confirmed"),
        "",
        "## Atomic requirement ledger",
        ...ledger.map(
          (item) =>
            `- **${item.id} · ${item.category} · ${item.verified ? "verified" : "unverified"}** ${item.requirement}`
        )
      );
    }
    if (exportOptions.sourceEvidence) {
      sections.push(
        "",
        "## Source evidence",
        ...ledger
          .filter((item) => item.evidenceQuote)
          .map(
            (item) =>
              `- ${item.id}: “${item.evidenceQuote}” (${item.evidenceStatus})`
          )
      );
    }
    if (exportOptions.projectConstraints) {
      sections.push(
        "",
        "## Project constraints",
        ...(constraints.length
          ? constraints.map(
              (item) =>
                `- **${item.kind}:** ${item.value} — evidence: “${item.evidenceQuote}”`
            )
          : ["- No budget or exact deadline was identified."])
      );
    }
    if (exportOptions.semanticFindings) {
      sections.push(
        "",
        "## Semantic verification findings",
        ...(contradictions.length
          ? contradictions.map(
              (item) =>
                `- ${item.explanation} (${item.firstId}, ${item.secondId})`
            )
          : ["- No deterministic contradictions detected."]),
        ...(semanticReview?.findings.map(
          (item) =>
            `- **AI suggestion · ${item.kind}** ${item.explanation} — evidence: “${item.evidenceQuote}” (${item.evidenceSource})`
        ) ?? []),
        ...(semanticReview?.scopeNotes.map(
          (note) => `- **AI scope suggestion:** ${note}`
        ) ?? [])
      );
    }
    if (exportOptions.missingDecisions) {
      sections.push("", formatSectionAsMarkdown(brief, "missing"), "", formatSectionAsMarkdown(brief, "questions"));
    }
    if (exportOptions.clientAnswers) {
      sections.push(
        "",
        "## Client clarification history",
        ...project.clarifications.flatMap((thread) => [
          `### ${thread.question} (${thread.status.replace("_", " ")})`,
          ...(thread.answers.length
            ? thread.answers.map(
                (answer) =>
                  `- ${new Date(answer.createdAt).toLocaleString()}: ${answer.answer}`
              )
            : ["- No answer recorded."]),
          ...thread.followUps.map((followUp) => `- Follow-up: ${followUp}`),
        ])
      );
    }
    if (exportOptions.readiness) {
      sections.push(
        "",
        `## Heuristic project readiness: ${readiness.score}/100`,
        ...readiness.dimensions.map(
          (dimension) =>
            `- ${dimension.label}: ${dimension.score}/${dimension.weight} — ${dimension.explanation}`
        ),
        ...readiness.nextSteps.map((step) => `- Next: ${step}`)
      );
    }
    if (exportOptions.scopeChanges) {
      sections.push(
        "",
        "## Approved scope changes",
        ...(project.scopeChanges.length
          ? project.scopeChanges.map(
              (change) =>
                `- **${change.status.toUpperCase()} · ${change.kind.toUpperCase()} · ${change.severity.toUpperCase()}** ${change.description}${change.evidenceQuote ? ` — evidence: “${change.evidenceQuote}”` : ""}`
            )
          : ["- No scope changes have been reviewed."])
      );
    }
    if (exportOptions.dependencies) {
      const exportedDependencies = [
        ...dependencies.map((edge) => {
          const from = ledger.find((item) => item.id === edge.fromId);
          const to = ledger.find((item) => item.id === edge.toId);
          return `- ${from?.requirement ?? edge.fromId} → ${to?.requirement ?? edge.toId} (deterministic suggestion): ${edge.explanation}`;
        }),
        ...(semanticReview?.dependencies.map(
          (edge) =>
            `- ${edge.fromId} → ${edge.toId} (AI suggestion): ${edge.reason}`
        ) ?? []),
      ];
      sections.push(
        "",
        "## Requirement dependencies",
        ...(exportedDependencies.length
          ? exportedDependencies
          : ["- No dependency relationships were inferred."])
      );
    }
    if (exportOptions.acceptanceCriteria) {
      const exportedCriteria = [
        ...criteria.map(
          (criterion) =>
            `- **${criterion.status.toUpperCase()} · ${criterion.requirementId}** ${criterion.requirement}\n  - ${criterion.text}`
        ),
        ...(semanticReview?.criteria.map(
          (criterion) =>
            `- **AI suggestion · ${criterion.requirementId}**\n  - ${criterion.criterion}`
        ) ?? []),
      ];
      sections.push(
        "",
        "## Acceptance criteria",
        ...(exportedCriteria.length
          ? exportedCriteria
          : ["- No acceptance criteria are available."])
      );
    }
    if (exportOptions.deliverables) {
      sections.push("", formatSectionAsMarkdown(brief, "deliverables"));
    }
    return sections.join("\n");
  };

  const copyExport = async () => {
    try {
      await navigator.clipboard.writeText(createExport());
      setActionError("");
    } catch (error) {
      setActionError(
        error instanceof Error
          ? `Could not copy the export: ${error.message}`
          : "Could not copy the export."
      );
    }
  };

  const downloadMarkdown = () => {
    try {
      const blob = new Blob([createExport()], { type: "text/markdown;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${(project?.name ?? "briefready").toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 60) || "briefready"}-brief.md`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setActionError("");
    } catch {
      setActionError("Unable to download Markdown. Try copying the export instead.");
    }
  };

  const printExport = () => {
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      setActionError("The PDF/print window was blocked by the browser.");
      return;
    }
    const documentText = createExport();
    printWindow.document.write(
      `<!doctype html><html><head><meta charset="utf-8"><title>BriefReady project brief</title><style>body{font-family:Arial,sans-serif;color:#172033;margin:32px}h1{font-size:24px;border-bottom:2px solid #6d5ce8;padding-bottom:12px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.6 Arial,sans-serif} @page{size:auto;margin:18mm} @media print{body{margin:0}}</style></head><body><h1>BriefReady project brief</h1><pre>${escapeHtml(documentText)}</pre><script>window.onload=()=>window.print()</script></body></html>`
    );
    printWindow.document.close();
    setActionError("");
  };

  const clearSavedData = () => {
    if (!window.confirm("Delete all BriefReady projects saved on this device?")) {
      return;
    }
    const result = clearWorkspaceStore();
    if (!result.success) {
      setStorageError(result.error);
      return;
    }
    setStore(createWorkspaceStore());
    setStorageError("");
    setActionError("");
  };

  if (!hydrated) {
    return (
      <div className={`${PANEL_CLASS} mt-8 flex items-center gap-3 text-sm text-slate-300`}>
        <Loader2 className="h-4 w-4 animate-spin text-violet-300" />
        Loading locally saved projects…
      </div>
    );
  }

  if (!project) {
    return (
      <section className={`${PANEL_CLASS} mt-8`}>
        <div className="flex items-start gap-3">
          <LayoutDashboard className="mt-0.5 h-5 w-5 text-violet-300" />
          <div>
            <h2 className="font-semibold text-white">Your project workspace</h2>
            <p className="mt-1 text-sm text-slate-400">
              Generate a brief to open a project workspace. Saved projects remain on this device only.
            </p>
            {storageError && (
              <div className="mt-3">
                <p role="alert" className="text-xs text-rose-300">{storageError}</p>
                <button
                  type="button"
                  className={`${BUTTON_CLASS} mt-3`}
                  onClick={clearSavedData}
                >
                  Clear invalid local data
                </button>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mt-10 space-y-4" aria-label="Project workspace">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-violet-300">
            Project workspace · Stored on this device
          </p>
          <h2 className="mt-1 text-2xl font-bold text-white">{project.name}</h2>
          <p className="mt-1 text-xs text-slate-400">
            {project.projectType} · Updated {new Date(project.updatedAt).toLocaleString()}
          </p>
        </div>
        {store.projects.length > 1 && (
          <label className="text-xs text-slate-400">
            Open project
            <select
              aria-label="Open saved project"
              value={project.id}
              onChange={(event) => {
                persistStore(selectProject(store, event.target.value));
                setPendingResult(null);
                setActionError("");
                setActionNotice("");
                setAnswerDrafts({});
                setFollowUpDrafts({});
              }}
              className="mt-1 block min-w-56 rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-sm text-white"
            >
              {store.projects.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>

      {actionNotice && !actionError && <p role="status" className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 p-3 text-sm text-emerald-200">{actionNotice}</p>}
      {(storageError || actionError) && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          {storageError || actionError}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav
          aria-label="Project workspace sections"
          className="flex gap-2 overflow-x-auto rounded-2xl border border-white/[0.08] bg-[#0d1322] p-2 lg:sticky lg:top-20 lg:h-fit lg:flex-col lg:overflow-visible"
        >
          {WORKSPACE_SECTIONS.map((section) => {
            const Icon = section.icon;
            const selected = activeSection === section.id;
            return (
              <button
                key={section.id}
                type="button"
                aria-current={selected ? "page" : undefined}
                onClick={() => openSection(section.id)}
                className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium transition-colors lg:w-full ${
                  selected
                    ? "bg-violet-500/15 text-violet-100 ring-1 ring-violet-400/30"
                    : "text-slate-400 hover:bg-white/[0.05] hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{section.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="min-w-0 space-y-4">
          {activeSection === "overview" && readiness && (
            <div className="space-y-4">
              <div className={`${PANEL_CLASS} grid gap-5 md:grid-cols-[1fr_auto] md:items-center`}>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Heuristic readiness · not AI accuracy or success probability
                  </p>
                  <div className="mt-2 flex items-end gap-3">
                    <span className={`text-5xl font-bold ${readinessColor(readiness.score)}`}>
                      {readiness.score}
                    </span>
                    <span className="pb-1 text-sm text-slate-400">/ 100 · {readiness.label}</span>
                  </div>
                  <div className="mt-4 h-2 overflow-hidden rounded-full bg-white/10">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-violet-500 to-emerald-400"
                      style={{ width: `${readiness.score}%` }}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2 text-center">
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                    <p className="text-lg font-semibold text-emerald-300">{project.result.brief.confirmedRequirements.length}</p>
                    <p className="text-[10px] text-slate-400">Verified</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-3">
                    <p className="text-lg font-semibold text-amber-300">{project.result.brief.missingInformation.length}</p>
                    <p className="text-[10px] text-slate-400">Open decisions</p>
                  </div>
                </div>
              </div>
              <div className={`${PANEL_CLASS}`}>
                <h3 className="font-semibold text-white">Project snapshot</h3>
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-300">
                  {project.result.brief.projectSummary}
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-xl border border-white/[0.08] bg-[#080d18] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Original source</p>
                    <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs text-slate-300">{project.originalRequest}</p>
                  </div>
                  <div className="rounded-xl border border-white/[0.08] bg-[#080d18] p-3">
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">Approved baseline</p>
                    <p className="mt-1 line-clamp-4 whitespace-pre-wrap text-xs text-slate-300">{project.approvedBaseline}</p>
                  </div>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={() => openSection("analysis")}>
                    <FileText className="h-4 w-4" /> Review brief
                  </button>
                  <button type="button" className={BUTTON_CLASS} onClick={() => openSection("clarification")}>
                    <MessageSquareText className="h-4 w-4" /> Clarify scope
                  </button>
                  <button type="button" className={BUTTON_CLASS} onClick={() => openSection("scope")}>
                    <GitCompareArrows className="h-4 w-4" /> Review scope changes
                  </button>
                </div>
              </div>
              <div className={`${PANEL_CLASS}`}>
                <h3 className="font-semibold text-white">Next steps</h3>
                <ul className="mt-3 space-y-2">
                  {readiness.nextSteps.map((step) => (
                    <li key={step} className="flex gap-2 text-sm text-slate-300">
                      <CircleHelp className="mt-0.5 h-4 w-4 shrink-0 text-violet-300" />
                      {step}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeSection === "analysis" && (
            <BriefResults
              brief={project.result.brief}
              meta={project.result.meta}
              originalRequest={project.originalRequest}
              supplementalSources={supplementalSources}
              isRegenerating={isReanalyzing}
              onUpdateBrief={handleUpdateBrief}
              onRegenerate={handleReanalyze}
              onApplyAnswer={handleQuestionAnswer}
              key={project.id}
            />
          )}

          {activeSection === "verification" && (
            <div className="space-y-4">
              <div className={PANEL_CLASS}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-lg font-semibold text-white">Atomic requirement ledger</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Stable IDs are content-derived. Approximate text matches are never confirmed evidence.
                    </p>
                  </div>
                  <ShieldCheck className="h-5 w-5 text-emerald-300" />
                </div>
                {ledger.length === 0 ? (
                  <p className="mt-4 rounded-lg border border-dashed border-white/10 p-4 text-sm text-slate-400">
                    No requirement claims were available to verify.
                  </p>
                ) : (
                  <div className="mt-4 space-y-3">
                    {ledger.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setSelectedRequirement(item)}
                        className="block w-full rounded-xl border border-white/[0.08] bg-[#080d18] p-4 text-left hover:border-violet-400/30"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[11px] text-violet-200">{item.id}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[10px] ${categoryColor(item.category)}`}>
                            {item.category}
                          </span>
                          <span className={`ml-auto text-[10px] ${item.verified ? "text-emerald-300" : "text-amber-300"}`}>
                            {labelForEvidence(item)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-slate-100">{item.requirement}</p>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Evidence confidence: {Math.round(item.confidence * 100)}%
                          {item.verified ? " · verified" : " · unconfirmed"}
                        </p>
                        {item.evidenceQuote && (
                          <q className="mt-2 block border-l-2 border-violet-400/40 pl-2 text-xs italic text-slate-400">
                            {item.evidenceQuote}
                          </q>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className={PANEL_CLASS}>
                <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                  <div>
                    <h3 className="font-semibold text-white">AI-assisted semantic review</h3>
                    <p className="mt-1 text-xs text-slate-400">
                      Suggestions are validated against supplied requirements and exact source quotes; they do not change confirmed scope.
                    </p>
                  </div>
                  <button
                    type="button"
                    className={BUTTON_CLASS}
                    onClick={handleSemanticReview}
                    disabled={isReviewing}
                  >
                    {isReviewing ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ShieldCheck className="h-4 w-4" />
                    )}
                    {isReviewing ? "Reviewing…" : "Run semantic review"}
                  </button>
                </div>
                {semanticReview && (
                  <div className="mt-4 space-y-4">
                    <div>
                      <h4 className="text-sm font-semibold text-amber-100">Evidence-backed findings</h4>
                      {semanticReview.findings.length ? (
                        <ul className="mt-2 space-y-2">
                          {semanticReview.findings.map((item, index) => (
                            <li key={`${item.kind}-${index}`} className="rounded-lg border border-white/[0.08] bg-[#080d18] p-3 text-xs">
                              <p className="font-semibold text-amber-200">{item.kind} · suggestion</p>
                              <p className="mt-1 text-slate-300">{item.explanation}</p>
                              <q className="mt-2 block text-slate-400">{item.evidenceQuote}</q>
                              <p className="mt-1 text-[10px] text-slate-500">Source: {item.evidenceSource}</p>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-slate-400">No evidence-backed AI findings were returned.</p>
                      )}
                    </div>
                    <div className="grid gap-4 md:grid-cols-2">
                      <div>
                        <h4 className="text-sm font-semibold text-violet-100">Suggested dependencies</h4>
                        {semanticReview.dependencies.map((item) => (
                          <p key={`${item.fromId}-${item.toId}`} className="mt-2 text-xs text-slate-300">
                            {item.fromId} → {item.toId}: {item.reason}
                          </p>
                        ))}
                        {semanticReview.dependencies.length === 0 && <p className="mt-2 text-xs text-slate-500">None suggested.</p>}
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-violet-100">Suggested acceptance criteria</h4>
                        {semanticReview.criteria.map((item, index) => (
                          <p key={`${item.requirementId}-${index}`} className="mt-2 text-xs text-slate-300">
                            {item.requirementId}: {item.criterion}
                          </p>
                        ))}
                        {semanticReview.criteria.length === 0 && <p className="mt-2 text-xs text-slate-500">None suggested.</p>}
                      </div>
                    </div>
                    {semanticReview.scopeNotes.length > 0 && (
                      <div>
                        <h4 className="text-sm font-semibold text-violet-100">Scope discussion suggestions</h4>
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-300">
                          {semanticReview.scopeNotes.map((note) => <li key={note}>{note}</li>)}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {selectedRequirement && (
                <div className={PANEL_CLASS}>
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="font-semibold text-white">Verification detail · {selectedRequirement.id}</h4>
                    <button type="button" aria-label="Close verification detail" className={BUTTON_CLASS} onClick={() => setSelectedRequirement(null)}>
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="mt-2 text-sm text-slate-300">{selectedRequirement.requirement}</p>
                  <p className="mt-2 text-xs text-slate-400">
                    {selectedRequirement.verified
                      ? "This claim is supported by an exact or normalized source quote and passed claim-to-evidence checks."
                      : "This item is an assumption or an approximate/unsupported match. It must not be treated as confirmed scope."}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Evidence source: {selectedRequirement.evidenceStatus === "unsupported" ? "none verified" : selectedRequirement.evidenceStatus === "approximate" ? "approximate only" : selectedRequirement.evidenceStatus}
                  </p>
                </div>
              )}

              <div className={PANEL_CLASS}>
                <h3 className="font-semibold text-white">Budget and deadline constraints</h3>
                {constraints.length === 0 ? (
                  <p className="mt-3 text-sm text-slate-400">No explicit budget or date constraint was found in the source materials.</p>
                ) : (
                  <ul className="mt-3 space-y-2">
                    {constraints.map((constraint) => {
                      const source = supplementalSources.find((item) =>
                        item.text.includes(constraint.evidenceQuote)
                      );
                      return (
                        <li key={constraint.id} className="rounded-lg border border-white/[0.08] bg-[#080d18] p-3">
                          <p className="text-sm font-medium text-white">{constraint.kind}: {constraint.value}</p>
                          <q className="mt-1 block text-xs text-slate-400">{constraint.evidenceQuote}</q>
                          <p className="mt-1 text-[10px] text-slate-500">{source?.label ?? "Original client request"}</p>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className={PANEL_CLASS}>
                <h3 className="font-semibold text-white">Consistency and specificity checks</h3>
                {contradictions.length === 0 && project.result.brief.unclearWording.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-white/10 p-4 text-sm text-slate-400">
                    No deterministic contradictions or unclear wording were detected.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {contradictions.map((item) => (
                      <div key={`${item.firstId}:${item.secondId}`} className="rounded-lg border border-rose-500/20 bg-rose-500/[0.05] p-3">
                        <p className="text-xs font-semibold text-rose-200">Potential contradiction · {item.firstId} / {item.secondId}</p>
                        <p className="mt-1 text-xs text-slate-300">{item.explanation}</p>
                      </div>
                    ))}
                    {project.result.brief.unclearWording.map((item) => (
                      <div key={item.id} className="rounded-lg border border-amber-500/20 bg-amber-500/[0.05] p-3">
                        <p className="text-xs font-semibold text-amber-200">Specificity · “{item.phrase}”</p>
                        <p className="mt-1 text-xs text-slate-300">{item.issue} {item.clarificationNeeded}</p>
                        <q className="mt-1 block text-[11px] text-slate-500">{item.phrase}</q>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSection === "readiness" && readiness && (
            <div className={PANEL_CLASS}>
              <p className="text-xs font-semibold uppercase tracking-wider text-violet-300">Transparent heuristic</p>
              <h3 className="mt-1 text-xl font-semibold text-white">Project readiness · {readiness.score}/100</h3>
              <p className="mt-1 text-xs text-slate-400">
                This is not an AI accuracy score or a probability of project success. Requirement count does not affect the score.
              </p>
              <div className="mt-5 space-y-4">
                {readiness.dimensions.map((dimension) => (
                  <div key={dimension.key}>
                    <div className="flex justify-between gap-3 text-xs">
                      <span className="font-medium text-slate-200">{dimension.label}</span>
                      <span className="font-mono text-slate-400">{dimension.score}/{dimension.weight}</span>
                    </div>
                    <div className="mt-1.5 h-1.5 rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-400"
                        style={{ width: `${dimension.score / dimension.weight * 100}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] text-slate-500">{dimension.explanation}</p>
                  </div>
                ))}
              </div>
              <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#080d18] p-4">
                <h4 className="text-sm font-semibold text-white">How to improve readiness</h4>
                <ul className="mt-2 space-y-1.5">
                  {readiness.nextSteps.map((step) => (
                    <li key={step} className="text-xs text-slate-300">• {step}</li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {activeSection === "clarification" && (
            <div className="space-y-4">
              <div className={PANEL_CLASS}>
                <h3 className="text-lg font-semibold text-white">Client clarification history</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Confirm a client answer to update your brief, open questions and exports immediately. Save uncertain answers for follow-up. Original client text stays unchanged.
                </p>
                {project.clarifications.every((thread) => thread.status === "resolved") ? (
                  <p className="mt-4 text-sm text-slate-400">No clarification questions are open.</p>
                ) : (
                  <div className="mt-4 space-y-4">
                    {project.clarifications.filter((thread) => thread.status !== "resolved").map((thread) => (
                      <article key={thread.id} className="rounded-xl border border-white/[0.08] bg-[#080d18] p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <span className="font-mono text-[10px] text-violet-300">{thread.id}</span>
                            <h4 className="mt-1 text-sm font-medium text-white">{thread.question}</h4>
                          </div>
                          <span className="rounded-full bg-amber-500/10 px-2 py-1 text-xs text-amber-200">{thread.status === "partially_resolved" ? "Follow-up needed" : "Open"}</span>
                        </div>
                        {thread.answers.map((answer) => (
                          <div key={answer.id} className="mt-3 border-l-2 border-emerald-500/50 pl-3">
                            <p className="whitespace-pre-wrap text-sm text-emerald-100">{answer.answer}</p>
                            <p className="mt-1 text-[10px] text-slate-500">{new Date(answer.createdAt).toLocaleString()}</p>
                          </div>
                        ))}
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <textarea
                            aria-label={`Answer ${thread.question}`}
                            rows={2}
                            maxLength={2000}
                            value={answerDrafts[thread.id] ?? ""}
                            onChange={(event) =>
                              setAnswerDrafts((current) => ({
                                ...current,
                                [thread.id]: event.target.value,
                              }))
                            }
                            placeholder="Record the client's answer…"
                            className={INPUT_CLASS}
                          />
                          <button
                            type="button"
                            onClick={() => handleAnswerSubmit(thread.id, true)}
                            disabled={!answerDrafts[thread.id]?.trim() || isReanalyzing}
                            className={BUTTON_CLASS}
                          >
                            <Check className="h-4 w-4" /> Confirm &amp; update brief
                          </button>
                          <button type="button" className={BUTTON_CLASS} disabled={!answerDrafts[thread.id]?.trim() || isReanalyzing} onClick={() => handleAnswerSubmit(thread.id, false)}>Save for follow-up</button>
                        </div>
                        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                          <input
                            aria-label={`Follow-up for ${thread.question}`}
                            value={followUpDrafts[thread.id] ?? ""}
                            onChange={(event) =>
                              setFollowUpDrafts((current) => ({
                                ...current,
                                [thread.id]: event.target.value,
                              }))
                            }
                            placeholder="Add a necessary follow-up question…"
                            className={INPUT_CLASS}
                          />
                          <button type="button" className={BUTTON_CLASS} onClick={() => handleAddFollowUp(thread.id)}>
                            Add follow-up
                          </button>
                        </div>
                        {thread.followUps.length > 0 && (
                          <ul className="mt-3 space-y-1 text-xs text-amber-200">
                            {thread.followUps.map((followUp) => <li key={followUp}>Follow-up: {followUp}</li>)}
                          </ul>
                        )}
                      </article>
                    ))}
                  </div>
                )}
                {project.clarifications.some((thread) => thread.status === "resolved") && (
                  <details className="mt-4 rounded-lg border border-emerald-500/20 p-3">
                    <summary className="cursor-pointer text-sm text-emerald-200">Resolved answer history ({project.clarifications.filter((thread) => thread.status === "resolved").length})</summary>
                    {project.clarifications.filter((thread) => thread.status === "resolved").map((thread) => (
                      <div key={thread.id} className="mt-3 border-t border-white/10 pt-2 text-sm">
                        <p className="text-slate-200">{thread.question}</p>
                        {thread.answers.map((answer) => <p key={answer.id} className="mt-1 text-emerald-200">{answer.answer}</p>)}
                      </div>
                    ))}
                  </details>
                )}
                <button
                  type="button"
                  className={`${PRIMARY_BUTTON_CLASS} mt-4`}
                  onClick={handleReanalyze}
                  disabled={isReanalyzing || buildConfirmedClarificationContext(project).length === 0}
                >
                  {isReanalyzing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                  Optional AI reanalysis with confirmed answers
                </button>
              </div>

              {pendingResult && (
                <div className="rounded-2xl border border-amber-400/30 bg-amber-500/[0.06] p-5">
                  <h3 className="font-semibold text-amber-100">Reanalysis preview</h3>
                  <p className="mt-1 text-xs text-amber-100/70">
                    Previously confirmed requirements are preserved. Nothing is applied until you accept this preview.
                  </p>
                  <p className="mt-3 text-sm text-white">{pendingResult.brief.projectTitle}</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-slate-300">
                    {pendingResult.brief.confirmedRequirements.map((item) => (
                      <li key={item.id}>{item.requirement}</li>
                    ))}
                  </ul>
                  <div className="mt-4 flex gap-2">
                    <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={acceptReanalysis}>
                      <Check className="h-4 w-4" /> Accept reanalysis
                    </button>
                    <button type="button" className={BUTTON_CLASS} onClick={() => setPendingResult(null)}>
                      Discard preview
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {activeSection === "scope" && (
            <div className="space-y-4">
              <div className={PANEL_CLASS}>
                <h3 className="text-lg font-semibold text-white">Scope Guardian</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Compare a client update against the approved baseline. Incremental updates never imply removals. No financial or time estimate is fabricated.
                </p>
                <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                  <label className="text-xs text-slate-400">
                    Request type
                    <select
                      value={scopeMode}
                      onChange={(event) =>
                        setScopeMode(event.target.value as typeof scopeMode)
                      }
                      className="mt-1 block rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-sm text-white"
                    >
                      <option value="incremental">Incremental client request</option>
                      <option value="complete">Complete revised brief</option>
                    </select>
                  </label>
                  <button type="button" className={BUTTON_CLASS} onClick={() => setScopeDraft(project.approvedBaseline)}>
                    Use approved baseline
                  </button>
                </div>
                <textarea
                  aria-label="New client scope request"
                  rows={5}
                  value={scopeDraft}
                  onChange={(event) => setScopeDraft(event.target.value)}
                  placeholder="Paste an incremental request or a complete revised brief…"
                  className={`${INPUT_CLASS} mt-3`}
                />
                <button type="button" className={`${PRIMARY_BUTTON_CLASS} mt-3`} disabled={!scopeDraft.trim()} onClick={analyzeScopeChange}>
                  <GitCompareArrows className="h-4 w-4" /> Compare with approved baseline
                </button>
              </div>
              <div className={PANEL_CLASS}>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-semibold text-white">Approved baseline</h4>
                  <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-200">Accepted scope only</span>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-xs leading-5 text-slate-300">{project.approvedBaseline}</p>
              </div>
              <div className={PANEL_CLASS}>
                <h4 className="font-semibold text-white">Scope changes</h4>
                {project.scopeChanges.length === 0 ? (
                  <p className="mt-3 rounded-lg border border-dashed border-white/10 p-4 text-sm text-slate-400">
                    No changes have been compared yet.
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {project.scopeChanges.map((change) => (
                      <article key={change.id} className="rounded-xl border border-white/[0.08] bg-[#080d18] p-4">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-violet-500/20 bg-violet-500/10 px-2 py-0.5 text-[10px] uppercase text-violet-200">{change.kind}</span>
                          <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${change.severity === "high" ? "bg-rose-500/10 text-rose-200" : change.severity === "medium" ? "bg-amber-500/10 text-amber-200" : "bg-slate-500/10 text-slate-300"}`}>{change.severity} impact</span>
                          <span className="ml-auto text-[10px] uppercase text-slate-400">{change.status}</span>
                        </div>
                        <h5 className="mt-2 text-sm font-semibold text-white">{change.feature}</h5>
                        <p className="mt-1 text-xs text-slate-300">{change.description}</p>
                        {change.evidenceQuote && <q className="mt-2 block text-xs italic text-slate-400">{change.evidenceQuote}</q>}
                        <p className="mt-2 text-[11px] text-violet-200">{change.recommendation}</p>
                        {change.status === "pending" && (
                          <div className="mt-3 flex flex-wrap gap-2">
                            <button type="button" className={BUTTON_CLASS} onClick={() => updateScopeChange(change.id, "accepted")}><Check className="h-3.5 w-3.5 text-emerald-300" /> Accept</button>
                            <button type="button" className={BUTTON_CLASS} onClick={() => updateScopeChange(change.id, "rejected")}><X className="h-3.5 w-3.5 text-rose-300" /> Reject</button>
                            <button type="button" className={BUTTON_CLASS} onClick={() => updateScopeChange(change.id, "discuss")}><MessageSquareText className="h-3.5 w-3.5" /> Discuss</button>
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSection === "dependencies" && (
            <div className={PANEL_CLASS}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-semibold text-white">Requirement dependency map</h3>
                  <p className="mt-1 text-xs text-slate-400">
                    Arrows point from a prerequisite to the feature that may use it. Connections are suggestions, not client-approved dependencies.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  <button type="button" aria-label="Zoom out" className={BUTTON_CLASS} onClick={() => setZoom((value) => Math.max(0.65, value - 0.1))}>−</button>
                  <button type="button" aria-label="Zoom in" className={BUTTON_CLASS} onClick={() => setZoom((value) => Math.min(1.5, value + 0.1))}>+</button>
                  <button type="button" aria-label="Pan left" className={BUTTON_CLASS} onClick={() => setPan((value) => ({ ...value, x: value.x - 30 }))}><ArrowLeft className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Pan right" className={BUTTON_CLASS} onClick={() => setPan((value) => ({ ...value, x: value.x + 30 }))}><ArrowRight className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Pan up" className={BUTTON_CLASS} onClick={() => setPan((value) => ({ ...value, y: value.y - 30 }))}><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Pan down" className={BUTTON_CLASS} onClick={() => setPan((value) => ({ ...value, y: value.y + 30 }))}><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" className={BUTTON_CLASS} onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Reset</button>
                </div>
              </div>
              {dependencyNodes.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-white/10 p-4 text-sm text-slate-400">
                  No verified functional requirements yet. Verify or clarify requirements before mapping dependencies.
                </p>
              ) : (
                <>
                  <p className="mt-4 text-xs text-slate-300">
                    {dependencyNodes.length} verified functional requirements · {dependencies.length} suggested connections
                  </p>
                  {dependencies.length === 0 && (
                    <p className="mt-2 text-xs text-slate-400">No dependency relationships inferred. Verified requirements are shown as standalone nodes.</p>
                  )}
                  <div className="mt-3 max-h-[520px] overflow-auto rounded-xl border border-white/[0.08] bg-[#080d18]" aria-label="Scrollable dependency map">
                    <svg
                      role="img"
                      aria-label="Suggested requirement dependency graph"
                      viewBox={`0 0 ${dependencyLayout.width} ${dependencyLayout.height}`}
                      width={dependencyLayout.width}
                      height={dependencyLayout.height}
                      className="block max-w-none"
                    >
                      <defs>
                        <marker id="dependency-arrow" markerWidth="10" markerHeight="8" refX="8" refY="4" orient="auto">
                          <path d="M0,0 L0,8 L9,4 z" fill="#a78bfa" />
                        </marker>
                      </defs>
                      <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
                        {dependencies.map((edge) => {
                          const from = dependencyLayout.positions.get(edge.fromId);
                          const to = dependencyLayout.positions.get(edge.toId);
                          if (!from || !to) return null;
                          const x1 = from.x + dependencyLayout.nodeWidth;
                          const x2 = to.x - 2;
                          const y1 = from.y + dependencyLayout.nodeHeight / 2;
                          const y2 = to.y + dependencyLayout.nodeHeight / 2;
                          const middle = (x1 + x2) / 2;
                          return (
                            <path key={edge.id} data-dependency-edge={edge.id} d={`M${x1} ${y1} C${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`} fill="none" stroke="#a78bfa" strokeWidth="2" markerEnd="url(#dependency-arrow)" />
                          );
                        })}
                        {dependencyNodes.map((item) => {
                          const { x, y } = dependencyLayout.positions.get(item.id)!;
                          const connected = dependencies.some((edge) => edge.fromId === item.id || edge.toId === item.id);
                          const label = item.requirement.length > 57 ? item.requirement.slice(0, 54) + "…" : item.requirement;
                          let split = label.length > 29 ? label.lastIndexOf(" ", 29) : -1;
                          if (label.length > 29 && split < 1) split = 29;
                          return (
                            <g
                              key={item.id}
                              role="button"
                              tabIndex={0}
                              data-dependency-node={item.id}
                              aria-label={`${item.id}: ${item.requirement}`}
                              onClick={() => setSelectedRequirement(item)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter" || event.key === " ") {
                                  event.preventDefault();
                                  setSelectedRequirement(item);
                                }
                              }}
                              className="cursor-pointer"
                            >
                              <title>{item.requirement}</title>
                              <rect x={x} y={y} width={dependencyLayout.nodeWidth} height={dependencyLayout.nodeHeight} rx="10" fill={connected ? "#14291f" : "#151d2c"} stroke={connected ? "#34d399" : "#64748b"} />
                              <text x={x + 11} y={y + 18} fill="#a5b4fc" fontSize="10" fontWeight="600">{item.id}</text>
                              <text x={x + 11} y={y + 37} fill="#e2e8f0" fontSize="11">{split < 0 ? label : label.slice(0, split)}</text>
                              {split >= 0 && <text x={x + 11} y={y + 53} fill="#e2e8f0" fontSize="11">{label.slice(split).trim()}</text>}
                            </g>
                          );
                        })}
                      </g>
                    </svg>
                  </div>
                  <p className="mt-2 text-xs text-slate-400">Select a node to see its full requirement and source. Scroll the map if needed.</p>
                  {selectedDependency && (
                    <div className="mt-3 rounded-lg border border-violet-500/20 bg-violet-500/[0.06] p-3">
                      <p className="text-xs font-semibold text-violet-100">{selectedDependency.id} · {selectedDependency.category}</p>
                      <p className="mt-1 text-xs text-slate-300">{selectedDependency.requirement}</p>
                      <p className="mt-1 text-[10px] text-slate-500">{selectedDependency.evidenceQuote || "No verified source quote."}</p>
                    </div>
                  )}
                  {dependencyValidation.invalidEdges.length > 0 || dependencyValidation.cycles.length > 0 ? (
                    <p className="mt-3 text-xs text-rose-300">
                      Graph validation found {dependencyValidation.invalidEdges.length} invalid edge(s) and {dependencyValidation.cycles.length} circular dependency path(s).
                    </p>
                  ) : (
                    <p className="mt-3 text-xs text-slate-400">Graph validation: no circular dependency or invalid reference detected.</p>
                  )}
                  <div className="mt-4 space-y-2" aria-label="Text dependency fallback">
                    <h4 className="text-sm font-semibold text-white">Accessible text view</h4>
                    {dependencies.length === 0 && <p className="text-xs text-slate-400">No suggested connections.</p>}
                    {dependencies.map((edge) => {
                      const from = ledger.find((item) => item.id === edge.fromId);
                      const to = ledger.find((item) => item.id === edge.toId);
                      return (
                        <p key={`text-${edge.id}`} className="rounded-lg border border-white/[0.08] p-3 text-xs text-slate-300">
                          {to?.id} “{to?.requirement}” may depend on {from?.id} “{from?.requirement}” — {edge.explanation}
                        </p>
                      );
                    })}
                    <h5 className="mt-3 text-xs font-semibold text-slate-300">Verified requirements</h5>
                    {dependencyNodes.map((item) => (
                      <button type="button" key={item.id} className="block w-full rounded-lg border border-white/[0.08] p-2 text-left text-xs text-slate-300 hover:bg-white/[0.05]" onClick={() => setSelectedRequirement(item)}>{item.id} · {item.requirement}</button>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {activeSection === "criteria" && (
            <div className={PANEL_CLASS}>
              <h3 className="text-lg font-semibold text-white">Acceptance criteria</h3>
              <p className="mt-1 text-xs text-slate-400">
                Generated criteria are suggestions. Confirm business rules and measurable targets with the client before approval.
              </p>
              <div className="mt-4 space-y-4">
                {criteria.map((criterion) => (
                  <article key={criterion.id} className="rounded-xl border border-white/[0.08] bg-[#080d18] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <span className="font-mono text-[10px] text-violet-300">{criterion.requirementId}</span>
                        <h4 className="mt-1 text-sm font-medium text-white">{criterion.requirement}</h4>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] uppercase ${
                        criterion.status === "approved" ? "bg-emerald-500/10 text-emerald-200" :
                        criterion.status === "rejected" ? "bg-rose-500/10 text-rose-200" :
                        "bg-amber-500/10 text-amber-200"
                      }`}>{criterion.status} suggestion</span>
                    </div>
                    <textarea
                      aria-label={`Acceptance criterion for ${criterion.requirementId}`}
                      rows={4}
                      value={criterion.text}
                      onChange={(event) => updateCriterion(criterion.id, { text: event.target.value, status: "suggested" })}
                      className={`${INPUT_CLASS} mt-3`}
                    />
                    <div className="mt-2 flex gap-2">
                      <button type="button" className={BUTTON_CLASS} onClick={() => updateCriterion(criterion.id, { status: "approved" })}><Check className="h-3.5 w-3.5" /> Approve</button>
                      <button type="button" className={BUTTON_CLASS} onClick={() => updateCriterion(criterion.id, { status: "rejected" })}><X className="h-3.5 w-3.5" /> Reject</button>
                    </div>
                  </article>
                ))}
                {criteria.length === 0 && <p className="text-sm text-slate-400">No requirement criteria can be generated yet.</p>}
              </div>
            </div>
          )}

          {activeSection === "history" && (
            <div className="space-y-4">
              <div className={PANEL_CLASS}>
                <h3 className="text-lg font-semibold text-white">Version history</h3>
                <p className="mt-1 text-xs text-slate-400">
                  Project versions, answers, and approved scope are stored locally on this device; they are not cloud-synchronized.
                </p>
                <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <input
                    aria-label="Version name"
                    value={versionName}
                    onChange={(event) => setVersionName(event.target.value)}
                    placeholder="Name this version…"
                    className={INPUT_CLASS}
                  />
                  <button type="button" className={PRIMARY_BUTTON_CLASS} disabled={!versionName.trim()} onClick={saveNamedVersion}>
                    <Plus className="h-4 w-4" /> Save version
                  </button>
                </div>
                <div className="mt-4 space-y-3">
                  {[...project.versions].reverse().map((version) => (
                    <article key={version.id} className="rounded-xl border border-white/[0.08] bg-[#080d18] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h4 className="text-sm font-semibold text-white">{version.name}</h4>
                          <p className="mt-1 text-[10px] text-slate-500">{new Date(version.createdAt).toLocaleString()}</p>
                          <p className="mt-1 text-xs text-slate-400">
                            {version.result.brief.confirmedRequirements.length} verified requirements · {version.clarifications.reduce((total, thread) => total + thread.answers.length, 0)} saved answers
                          </p>
                        </div>
                        <button type="button" className={BUTTON_CLASS} onClick={() => handleRestoreVersion(version.id)}>
                          <RotateCcw className="h-3.5 w-3.5" /> Restore with confirmation
                        </button>
                        <button
                          type="button"
                          className={BUTTON_CLASS}
                          onClick={() => setComparisonVersionId(version.id)}
                        >
                          <GitCompareArrows className="h-3.5 w-3.5" /> Compare with current
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
                {comparisonVersion && (
                  <div className="mt-4 rounded-xl border border-violet-500/20 bg-violet-500/[0.05] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="text-sm font-semibold text-violet-100">
                        Comparing “{comparisonVersion.name}” with current brief
                      </h4>
                      <button
                        type="button"
                        aria-label="Clear version comparison"
                        className={BUTTON_CLASS}
                        onClick={() => setComparisonVersionId("")}
                      >
                        <X className="h-3.5 w-3.5" /> Close
                      </button>
                    </div>
                    {versionDiff && versionDiff.added.length + versionDiff.removed.length > 0 ? (
                      <ul className="mt-3 space-y-2">
                        {versionDiff.added.map((item) => (
                          <li key={`added-${item}`} className="text-xs text-emerald-200">
                            Added: {item}
                          </li>
                        ))}
                        {versionDiff.removed.map((item) => (
                          <li key={`removed-${item}`} className="text-xs text-rose-200">
                            Removed: {item}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-3 text-xs text-slate-400">
                        No normalized differences were detected in requirements, assumptions, unclear wording, or open decisions.
                      </p>
                    )}
                    <p className="mt-3 text-[10px] text-slate-500">
                      Deterministic normalized text comparison only; reworded or semantically equivalent items may appear as changes.
                    </p>
                  </div>
                )}
                <button type="button" className="mt-5 inline-flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/[0.07] px-3 py-2 text-xs text-rose-200 hover:bg-rose-500/15" onClick={clearSavedData}>
                  <Trash2 className="h-4 w-4" /> Delete all locally stored project data
                </button>
              </div>
            </div>
          )}

          {activeSection === "exports" && (
            <div className={PANEL_CLASS}>
              <h3 className="text-lg font-semibold text-white">Export center</h3>
              <p className="mt-1 text-xs text-slate-400">
                Exports use the currently selected project version and accepted baseline.
              </p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {Object.entries(DEFAULT_EXPORT_OPTIONS).map(([key]) => (
                  <label key={key} className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#080d18] px-3 py-2 text-xs text-slate-300">
                    <input
                      type="checkbox"
                      checked={exportOptions[key as keyof ExportOptions]}
                      onChange={(event) =>
                        setExportOptions((current) => ({
                          ...current,
                          [key]: event.target.checked,
                        }))
                      }
                      className="accent-violet-500"
                    />
                    {key.replace(/([A-Z])/g, " $1").replace(/^./, (letter) => letter.toUpperCase())}
                  </label>
                ))}
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" className={PRIMARY_BUTTON_CLASS} onClick={copyExport}>
                  <FileCheck2 className="h-4 w-4" /> Copy selected Markdown
                </button>
                <button type="button" className={BUTTON_CLASS} onClick={downloadMarkdown}><Download className="h-4 w-4" /> Download Markdown</button>
                <button type="button" className={BUTTON_CLASS} onClick={printExport}>
                  <Download className="h-4 w-4" /> Print / Save as PDF
                </button>
              </div>
              <label className="mt-5 block text-xs font-semibold text-slate-300">
                Markdown export preview
                <textarea readOnly value={createExport()} rows={18} className={`${INPUT_CLASS} mt-2 font-mono text-[11px]`} />
              </label>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

