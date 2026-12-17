"use client";

import React, { useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Edit3,
  FileWarning,
  HelpCircle,
  Layers,
  ListChecks,
  Quote,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Square,
  CheckSquare,
} from "lucide-react";
import {
  BriefSectionKey,
  formatCompleteBriefAsMarkdown,
  formatSectionAsMarkdown,
} from "@/lib/brief-formatter";
import {
  PriorityLevel,
  ProjectType,
  VerificationSource,
  VerifiedProjectBrief,
} from "@/lib/schemas";
import { getProjectTypeChecklist } from "@/lib/project-type";

interface BriefResultsProps {
  brief: VerifiedProjectBrief;
  meta: {
    model: string;
    analyzedAt: string;
    projectType: ProjectType;
  };
  originalRequest: string;
  supplementalSources?: VerificationSource[];
  isRegenerating: boolean;
  onUpdateBrief: (updated: VerifiedProjectBrief) => void;
  onRegenerate: () => void;
  onApplyAnswer?: (questionId: string, answer: string, resolve: boolean) => boolean;
}

const SECTION_TABS: {
  key: BriefSectionKey;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  {
    key: "confirmed",
    label: "Confirmed Requirements",
    shortLabel: "Confirmed",
    icon: ShieldCheck,
  },
  {
    key: "unclear",
    label: "Unclear Wording",
    shortLabel: "Unclear",
    icon: FileWarning,
  },
  {
    key: "missing",
    label: "Missing Information",
    shortLabel: "Missing Info",
    icon: AlertTriangle,
  },
  {
    key: "deliverables",
    label: "Deliverables Checklist",
    shortLabel: "Deliverables",
    icon: ClipboardCheck,
  },
  {
    key: "questions",
    label: "Questions for Client",
    shortLabel: "Questions",
    icon: HelpCircle,
  },
];

function PriorityBadge({ priority }: { priority: PriorityLevel }) {
  const styles: Record<PriorityLevel, string> = {
    high: "border-rose-500/30 bg-rose-500/15 text-rose-300",
    medium: "border-amber-500/30 bg-amber-500/15 text-amber-300",
    low: "border-slate-500/30 bg-slate-500/15 text-slate-300",
  };

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-wide uppercase ${styles[priority]}`}
    >
      {priority}
    </span>
  );
}

function CopyButton({
  label,
  copied,
  onClick,
  variant = "secondary",
}: {
  label: string;
  copied: boolean;
  onClick: () => void;
  variant?: "primary" | "secondary";
}) {
  const baseClass =
    variant === "primary"
      ? "bg-gradient-to-r from-violet-600 to-blue-600 text-white hover:from-violet-500 hover:to-blue-500 shadow-md shadow-violet-600/20"
      : "border border-white/10 bg-white/[0.04] text-slate-200 hover:bg-white/[0.08] hover:text-white";

  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500 ${baseClass}`}
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-300" />
          <span>Copied!</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function BriefResults({
  brief,
  meta,
  originalRequest,
  supplementalSources = [],
  isRegenerating,
  onUpdateBrief,
  onRegenerate,
  onApplyAnswer,
}: BriefResultsProps) {
  const [activeTab, setActiveTab] = useState<BriefSectionKey>("confirmed");
  const [viewMode, setViewMode] = useState<"tabs" | "all">("tabs");
  const [copiedTarget, setCopiedTarget] = useState<string | null>(null);
  const [editingHeader, setEditingHeader] = useState(false);
  const [editedIds, setEditedIds] = useState<Set<string>>(new Set());
  const [selectedEvidence, setSelectedEvidence] = useState<string | null>(null);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string,string>>({});

  const markEdited = (id: string) =>
    setEditedIds((current) => new Set(current).add(id));

  const renderSourceText = (sourceText: string) => {
    if (!selectedEvidence) return sourceText;
    const index = sourceText.toLowerCase().indexOf(selectedEvidence.toLowerCase());
    if (index < 0) return sourceText;
    return (
      <>
        {sourceText.slice(0, index)}
        <mark className="rounded bg-amber-300/30 px-0.5 text-amber-100 ring-1 ring-amber-300/50">
          {sourceText.slice(index, index + selectedEvidence.length)}
        </mark>
        {sourceText.slice(index + selectedEvidence.length)}
      </>
    );
  };

  const handleCopy = async (text: string, targetKey: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTarget(targetKey);
      setTimeout(() => {
        setCopiedTarget((current) => (current === targetKey ? null : current));
      }, 2000);
    } catch {
      // Fallback if clipboard permissions are restricted
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopiedTarget(targetKey);
      setTimeout(() => {
        setCopiedTarget((current) => (current === targetKey ? null : current));
      }, 2000);
    }
  };

  const completedDeliverablesCount = brief.deliverables.filter(
    (d) => d.completed
  ).length;
  const totalDeliverablesCount = brief.deliverables.length;

  const getTabBadge = (key: BriefSectionKey): string => {
    switch (key) {
      case "confirmed":
        return `${brief.confirmedRequirements.length}`;
      case "unclear":
        return `${brief.unclearWording.length}`;
      case "missing":
        return `${brief.missingInformation.length}`;
      case "deliverables":
        return `${completedDeliverablesCount}/${totalDeliverablesCount}`;
      case "questions":
        return `${brief.clientQuestions.length}`;
    }
  };

  const toggleDeliverable = (id: string) => {
    onUpdateBrief({
      ...brief,
      deliverables: brief.deliverables.map((item) =>
        item.id === id ? { ...item, completed: !item.completed } : item
      ),
    });
  };

  const updateRequirementText = (id: string, requirement: string) => {
    markEdited(id);
    onUpdateBrief({
      ...brief,
      confirmedRequirements: brief.confirmedRequirements.map((item) =>
        item.id === id
          ? {
              ...item,
              userSuggestedWording:
                requirement === item.requirement ? undefined : requirement,
            }
          : item
      ),
    });
  };

  const updateUnclearClarification = (
    id: string,
    clarificationNeeded: string
  ) => {
    markEdited(id);
    onUpdateBrief({
      ...brief,
      unclearWording: brief.unclearWording.map((item) =>
        item.id === id
          ? {
              ...item,
              userSuggestedClarification:
                clarificationNeeded === item.clarificationNeeded
                  ? undefined
                  : clarificationNeeded,
            }
          : item
      ),
    });
  };

  const updateMissingDecision = (id: string, suggestedDecision: string) => {
    markEdited(id);
    onUpdateBrief({
      ...brief,
      missingInformation: brief.missingInformation.map((item) =>
        item.id === id
          ? {
              ...item,
              userSuggestedDecision:
                suggestedDecision === item.suggestedDecision
                  ? undefined
                  : suggestedDecision,
            }
          : item
      ),
    });
  };

  const updateDeliverableField = (
    id: string,
    field: "title" | "description",
    value: string
  ) => {
    markEdited(id);
    onUpdateBrief({
      ...brief,
      deliverables: brief.deliverables.map((item) =>
        item.id === id
          ? item.source === "explicit_request"
            ? {
                ...item,
                [field === "title"
                  ? "userSuggestedTitle"
                  : "userSuggestedDescription"]:
                  value === item[field] ? undefined : value,
              }
            : { ...item, [field]: value }
          : item
      ),
    });
  };

  const updateQuestionText = (id: string, question: string) => {
    markEdited(id);
    onUpdateBrief({
      ...brief,
      clientQuestions: brief.clientQuestions.map((item) =>
        item.id === id
          ? {
              ...item,
              userSuggestedQuestion:
                question === item.question ? undefined : question,
            }
          : item
      ),
    });
  };

  const shouldShowSection = (section: BriefSectionKey) =>
    viewMode === "all" || activeTab === section;

  const formattedTime = new Date(meta.analyzedAt).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <section
      aria-label="Generated Project Brief"
      className="animate-fade-up mt-10 space-y-6"
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(260px,0.75fr)_minmax(0,1.5fr)] lg:items-start">
        <aside className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-5 lg:sticky lg:top-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">Original client request</h3>
            <span className="text-[10px] uppercase tracking-wider text-slate-500">Source</span>
          </div>
          <p className="whitespace-pre-wrap text-xs leading-6 text-slate-300">{renderSourceText(originalRequest)}</p>
          {supplementalSources.length > 0 && (
            <div className="mt-4 space-y-3 border-t border-white/[0.07] pt-4">
              <h4 className="text-xs font-semibold text-slate-200">Client clarification sources</h4>
              {supplementalSources.map((source) => (
                <div key={source.id} className="rounded-lg border border-emerald-500/15 bg-emerald-500/[0.04] p-3">
                  <p className="mb-1 text-[10px] font-medium text-emerald-200">{source.label}</p>
                  <p className="whitespace-pre-wrap text-xs leading-5 text-slate-300">{renderSourceText(source.text)}</p>
                </div>
              ))}
            </div>
          )}
          {selectedEvidence && (
            <button type="button" onClick={() => setSelectedEvidence(null)} className="mt-3 text-xs text-violet-300 hover:text-white">
              Clear highlight
            </button>
          )}
          <p className="mt-3 border-t border-white/[0.07] pt-3 text-[10px] text-slate-500">
            Select a source quote in the brief to highlight it here.
          </p>
          <div className="mt-4 border-t border-white/[0.07] pt-4">
            <h4 className="text-xs font-semibold text-slate-200">{meta.projectType} scoping checklist</h4>
            <p className="mt-1 text-[10px] text-slate-500">Review these decision areas with the client; they are not assumed features.</p>
            <ul className="mt-2 space-y-1.5">
              {getProjectTypeChecklist(meta.projectType, originalRequest).map((slot) => (
                <li key={slot} className="flex items-start gap-2 text-[11px] text-slate-300">
                  <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400" />
                  {slot}
                </li>
              ))}
            </ul>
          </div>
        </aside>
        <div className="min-w-0 space-y-6">
      {/* Project Brief Overview & Actions */}
      <div className="rounded-2xl border border-white/[0.1] bg-gradient-to-b from-[#0f172a]/95 to-[#0b1120]/95 p-6 shadow-2xl shadow-black/40">
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.08] pb-5 lg:flex-row lg:items-start">
          <div className="flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-xs font-medium text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" />
                Verified Project Brief
              </span>
              <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 font-mono text-[11px] text-slate-400">
                {meta.model} · {formattedTime}
              </span>
            </div>

            {editingHeader ? (
              <div className="mt-3 space-y-3 rounded-xl border border-violet-500/30 bg-[#080d19] p-4">
                <div>
                  <label
                    htmlFor="brief-title-input"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Project Title
                  </label>
                  <input
                    id="brief-title-input"
                    type="text"
                    value={brief.projectTitle}
                    onChange={(e) =>
                      onUpdateBrief({ ...brief, projectTitle: e.target.value })
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#0d1424] px-3 py-2 text-base font-semibold text-white focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label
                    htmlFor="brief-summary-input"
                    className="mb-1 block text-xs font-medium text-slate-400"
                  >
                    Project Summary
                  </label>
                  <textarea
                    id="brief-summary-input"
                    rows={3}
                    value={brief.projectSummary}
                    onChange={(e) =>
                      onUpdateBrief({ ...brief, projectSummary: e.target.value })
                    }
                    className="w-full rounded-lg border border-white/10 bg-[#0d1424] px-3 py-2 text-sm text-slate-200 focus:border-violet-500 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => setEditingHeader(false)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-500"
                >
                  <Check className="h-3.5 w-3.5" />
                  Done Editing
                </button>
              </div>
            ) : (
              <div>
                <div className="flex items-start gap-2.5">
                  <h2 className="text-xl font-semibold tracking-tight text-white sm:text-2xl">
                    {brief.projectTitle}
                  </h2>
                  <button
                    type="button"
                    onClick={() => setEditingHeader(true)}
                    className="mt-1 inline-flex cursor-pointer items-center gap-1 rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white"
                    title="Edit brief title and summary"
                  >
                    <Edit3 className="h-3 w-3" />
                    Edit
                  </button>
                </div>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
                  {brief.projectSummary}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <CopyButton
              label="Copy Complete Brief"
              copied={copiedTarget === "complete"}
              variant="primary"
              onClick={() =>
                handleCopy(formatCompleteBriefAsMarkdown(brief), "complete")
              }
            />
            <button
              type="button"
              onClick={onRegenerate}
              disabled={isRegenerating}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${isRegenerating ? "animate-spin" : ""}`}
              />
              {isRegenerating ? "Regenerating..." : "Regenerate Brief"}
            </button>
          </div>
        </div>

        {/* Deterministic Verification Summary */}
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-400">
              Verified Requirements
            </p>
            <p className="mt-0.5 text-lg font-semibold text-emerald-400">
              {brief.confirmedRequirements.length}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-400">
              Flagged Assumptions
            </p>
            <p
              className={`mt-0.5 text-lg font-semibold ${
                brief.flaggedAssumptions.length > 0
                  ? "text-amber-400"
                  : "text-slate-300"
              }`}
            >
              {brief.flaggedAssumptions.length}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-400">
              Missing Decisions
            </p>
            <p className="mt-0.5 text-lg font-semibold text-violet-400">
              {brief.missingInformation.length}
            </p>
          </div>
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-2.5">
            <p className="text-[11px] font-medium text-slate-400">
              Deliverables Done
            </p>
            <p className="mt-0.5 text-lg font-semibold text-blue-400">
              {completedDeliverablesCount} / {totalDeliverablesCount}
            </p>
          </div>
        </div>

        {brief.verification.warnings.length > 0 && (
          <div className="mt-4 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] p-3.5">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div className="space-y-1 text-xs text-amber-200/90">
                <p className="font-semibold text-amber-300">
                  Deterministic Verification Notes
                </p>
                <ul className="list-disc space-y-0.5 pl-4">
                  {brief.verification.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Section Tabs + View Mode Toggle */}
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div
          role="tablist"
          aria-label="Project Brief Sections"
          className="flex flex-wrap gap-2"
        >
          {SECTION_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = viewMode === "tabs" && activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setViewMode("tabs");
                  setActiveTab(tab.key);
                }}
                className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-medium transition-all sm:text-sm ${
                  isActive
                    ? "border-violet-500/50 bg-gradient-to-r from-violet-600/25 to-blue-600/25 text-white shadow-sm shadow-violet-500/15"
                    : "border-white/[0.08] bg-[#0d1322] text-slate-300 hover:border-white/20 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 text-violet-400" />
                <span className="hidden md:inline">{tab.label}</span>
                <span className="md:hidden">{tab.shortLabel}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    isActive
                      ? "bg-violet-500/30 text-violet-100"
                      : "bg-white/[0.06] text-slate-400"
                  }`}
                >
                  {getTabBadge(tab.key)}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() =>
            setViewMode((prev) => (prev === "tabs" ? "all" : "tabs"))
          }
          className="inline-flex w-fit cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#0d1322] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-white/20 hover:text-white"
        >
          <Layers className="h-3.5 w-3.5 text-blue-400" />
          {viewMode === "tabs" ? "Show All Sections" : "Tabbed View"}
        </button>
      </div>

      {/* 1. Confirmed Requirements */}
      {shouldShowSection("confirmed") && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                Confirmed Requirements
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Requirements trace to the original request or an explicitly confirmed client answer. Edit wording without changing the verified source.
              </p>
            </div>
            <CopyButton
              label="Copy Section"
              copied={copiedTarget === "confirmed"}
              onClick={() =>
                handleCopy(
                  formatSectionAsMarkdown(brief, "confirmed"),
                  "confirmed"
                )
              }
            />
          </div>

          {brief.confirmedRequirements.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
              No quote-verified requirements could be confirmed directly from
              this request. Check Flagged Assumptions below or Unclear Wording.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {brief.confirmedRequirements.map((req) => (
                <div
                  key={req.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0a101d] p-4 transition-colors hover:border-emerald-500/25"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-md border border-blue-500/25 bg-blue-500/10 px-2.5 py-0.5 text-[11px] font-medium text-blue-300">
                      {req.category}
                    </span>
                    {req.evidenceSource === "client_clarification" && (
                      <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">Added by you · Client clarification</span>
                    )}
                    {req.userSuggestedWording !== undefined ? (
                      <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                        Your wording suggestion · not source-verified
                      </span>
                    ) : editedIds.has(req.id) ? (
                      <span className="rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">
                        Added by you
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                      <CheckCircle2 className="h-3 w-3" />
                      {req.evidenceSource === "client_clarification" ? "Client answer" : "Original wording"} quote verified ({req.matchStatus})
                    </span>
                  </div>

                  <textarea
                    aria-label={`Suggest wording for requirement ${req.id}`}
                    rows={2}
                    value={req.userSuggestedWording ?? req.requirement}
                    onChange={(e) =>
                      updateRequirementText(req.id, e.target.value)
                    }
                    className="mt-3 w-full resize-y rounded-lg border border-transparent bg-transparent px-1 py-1 text-sm font-medium text-white transition-colors hover:border-white/10 focus:border-violet-500/60 focus:bg-[#070b14] focus:px-2.5 focus:outline-none"
                  />
                  {req.userSuggestedWording !== undefined && (
                    <p className="mt-1 text-[11px] text-amber-200">
                      This is your proposed wording. The source-verified client requirement remains unchanged.
                    </p>
                  )}

                  <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-xs text-slate-300">
                    <Quote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violet-400" />
                    <button type="button" onClick={() => setSelectedEvidence(req.evidenceQuote)} className="text-left italic text-slate-300 underline decoration-dotted underline-offset-2 hover:text-white">
                      &ldquo;{req.evidenceQuote}&rdquo;
                    </button>
                  </div>
                  {req.clarificationQuestion && <p className="mt-2 text-xs text-violet-200">Resolved: {req.clarificationQuestion}</p>}
                  {req.scopeClarification && (
                    <p className="mt-2.5 rounded-lg border border-amber-500/20 bg-amber-500/[0.05] px-3 py-2 text-xs text-amber-200">
                      <span className="font-semibold">Scope detail to confirm: </span>
                      {req.scopeClarification}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}

          {brief.flaggedAssumptions.length > 0 && (
            <div className="mt-6 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-5">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                <div>
                  <h4 className="text-sm font-semibold text-amber-200">
                    Flagged Assumptions &amp; Unverified Claims (
                    {brief.flaggedAssumptions.length})
                  </h4>
                  <p className="mt-1 text-xs text-amber-200/80">
                    Our deterministic verifier caught these claims because a
                    matching quote could not be confirmed in the client&apos;s
                    text. Confirm them with the client before committing to scope.
                  </p>
                </div>
              </div>

              <div className="mt-4 space-y-3">
                {brief.flaggedAssumptions.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border border-amber-500/20 bg-[#0b101d]/90 p-3.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {item.category}
                      </span>
                      <span className="rounded-full border border-amber-500/30 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                        Unverified ({item.matchStatus})
                      </span>
                    </div>
                    <p className="mt-2 text-sm font-medium text-slate-100">
                      {item.claim}
                    </p>
                    <p className="mt-1 text-xs text-amber-300/90">
                      {item.reason}
                    </p>
                    {item.claimedQuote && (
                      <p className="mt-1.5 font-mono text-[11px] text-slate-400">
                        AI cited quote: &ldquo;{item.claimedQuote}&rdquo;
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 2. Unclear Wording */}
      {shouldShowSection("unclear") && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                <FileWarning className="h-5 w-5 text-amber-400" />
                Unclear Wording
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Subjective or ambiguous client phrases that can cause estimation
                disputes. Edit suggested clarifications inline.
              </p>
            </div>
            <CopyButton
              label="Copy Section"
              copied={copiedTarget === "unclear"}
              onClick={() =>
                handleCopy(formatSectionAsMarkdown(brief, "unclear"), "unclear")
              }
            />
          </div>

          {brief.unclearWording.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
              No ambiguous phrasing was flagged in this request.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {brief.unclearWording.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0a101d] p-4 transition-colors hover:border-amber-500/25"
                >
                  {item.userSuggestedClarification !== undefined ? (
                    <span className="mb-2 inline-flex rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                      Your clarification suggestion
                    </span>
                  ) : editedIds.has(item.id) ? (
                    <span className="mb-2 inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">
                      Added by you
                    </span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/25 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-200">
                      &ldquo;{item.phrase}&rdquo;
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        item.quoteVerified
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-slate-500/30 bg-slate-500/10 text-slate-400"
                      }`}
                    >
                      {item.quoteVerified
                        ? `Phrase Verified (${item.matchStatus})`
                        : "Phrase Paraphrased"}
                    </span>
                  </div>

                  <p className="mt-3 text-xs leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-200">
                      Why it&apos;s risky:{" "}
                    </span>
                    {item.issue}
                  </p>

                  <div className="mt-3">
                    <label
                      htmlFor={`clarify-${item.id}`}
                      className="mb-1 block text-[11px] font-semibold tracking-wide text-violet-300 uppercase"
                    >
                      Clarification Needed (Editable)
                    </label>
                    <textarea
                      id={`clarify-${item.id}`}
                      rows={2}
                      value={
                        item.userSuggestedClarification ??
                        item.clarificationNeeded
                      }
                      onChange={(e) =>
                        updateUnclearClarification(item.id, e.target.value)
                      }
                      className="w-full resize-y rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Missing Information */}
      {shouldShowSection("missing") && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                <AlertTriangle className="h-5 w-5 text-violet-400" />
                Missing Information &amp; Decisions
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Unstated project decisions surfaced by AI analysis and
                deterministic completeness checks.
              </p>
            </div>
            <CopyButton
              label="Copy Section"
              copied={copiedTarget === "missing"}
              onClick={() =>
                handleCopy(formatSectionAsMarkdown(brief, "missing"), "missing")
              }
            />
          </div>

          {brief.missingInformation.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
              All core project decisions were covered in the request.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {brief.missingInformation.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0a101d] p-4 transition-colors hover:border-violet-500/25"
                >
                  {item.userSuggestedDecision !== undefined ? (
                    <span className="mb-2 inline-flex rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                      Your decision suggestion
                    </span>
                  ) : editedIds.has(item.id) ? (
                    <span className="mb-2 inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">
                      Added by you
                    </span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <PriorityBadge priority={item.priority} />
                      <h4 className="text-sm font-semibold text-white">
                        {item.topic}
                      </h4>
                    </div>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                        item.source === "deterministic_check"
                          ? "border-violet-500/30 bg-violet-500/15 text-violet-300"
                          : "border-white/10 bg-white/[0.04] text-slate-400"
                      }`}
                    >
                      {item.source === "deterministic_check"
                        ? "Verification Check"
                        : "AI Detected"}
                    </span>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                    <span className="font-semibold text-slate-200">
                      Impact:{" "}
                    </span>
                    {item.whyItMatters}
                  </p>

                  <div className="mt-3">
                    <label
                      htmlFor={`decision-${item.id}`}
                      className="mb-1 block text-[11px] font-semibold tracking-wide text-blue-300 uppercase"
                    >
                      Suggested Decision (Editable)
                    </label>
                    <textarea
                      id={`decision-${item.id}`}
                      rows={2}
                      value={item.userSuggestedDecision ?? item.suggestedDecision}
                      onChange={(e) =>
                        updateMissingDecision(item.id, e.target.value)
                      }
                      className="w-full resize-y rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-xs text-slate-100 focus:border-violet-500 focus:outline-none"
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. Deliverables Checklist */}
      {shouldShowSection("deliverables") && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                <ListChecks className="h-5 w-5 text-blue-400" />
                Deliverables Checklist
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Explicitly requested items are separated from AI suggestions.
                Confirm suggested items with the client before including them
                in scope.
              </p>
            </div>
            <CopyButton
              label="Copy Section"
              copied={copiedTarget === "deliverables"}
              onClick={() =>
                handleCopy(
                  formatSectionAsMarkdown(brief, "deliverables"),
                  "deliverables"
                )
              }
            />
          </div>

          {totalDeliverablesCount > 0 && (
            <div className="mt-4 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-500 to-blue-500 transition-all duration-300"
                  style={{
                    width: `${Math.round(
                      (completedDeliverablesCount / totalDeliverablesCount) * 100
                    )}%`,
                  }}
                />
              </div>
              <span className="font-mono text-xs text-slate-300">
                {completedDeliverablesCount}/{totalDeliverablesCount} completed
              </span>
            </div>
          )}

          {brief.confirmedRequirements.some((item) => item.clarificationQuestion) && (
            <div className="mt-4 rounded-xl border border-emerald-500/25 p-3">
              <h4 className="text-sm font-semibold text-emerald-200">Clarified scope decisions</h4>
              <p className="text-xs text-slate-400">These decisions are confirmed, not completed development tasks.</p>
              {brief.confirmedRequirements.filter((item) => item.clarificationQuestion).map((item) =>
                <div key={item.id} className="mt-3 flex gap-2 text-sm text-slate-200"><CheckSquare className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300"/><div><p>{item.clarificationQuestion}</p><p className="text-xs text-slate-400">{item.requirement}</p></div></div>
              )}
            </div>
          )}
          {brief.deliverables.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
              No deliverables were generated for this request.
            </div>
          ) : (
            <div className="mt-5 space-y-3">
              {brief.deliverables.map((item) => (
                <div
                  key={item.id}
                  className={`rounded-xl border p-4 transition-all ${
                    item.completed
                      ? "border-emerald-500/30 bg-emerald-500/[0.05]"
                      : "border-white/[0.08] bg-[#0a101d] hover:border-blue-500/25"
                  }`}
                >
                  {item.source === "explicit_request" &&
                  (item.userSuggestedTitle !== undefined ||
                    item.userSuggestedDescription !== undefined) ? (
                    <span className="mb-2 inline-flex rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                      Your wording suggestion · not source-verified
                    </span>
                  ) : editedIds.has(item.id) ? (
                    <span className="mb-2 inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">
                      Added by you
                    </span>
                  ) : null}
                  <div className="flex items-start gap-3">
                    <button
                      type="button"
                      onClick={() => toggleDeliverable(item.id)}
                      aria-label={
                        item.completed
                          ? `Mark "${item.title}" incomplete`
                          : `Mark "${item.title}" complete`
                      }
                      aria-pressed={item.completed}
                      className="mt-1 cursor-pointer rounded text-slate-300 transition-colors hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
                    >
                      {item.completed ? (
                        <CheckSquare className="h-5 w-5 text-emerald-400" />
                      ) : (
                        <Square className="h-5 w-5 text-slate-400" />
                      )}
                    </button>

                    <div className="flex-1 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <input
                          type="text"
                          aria-label={`Edit deliverable title ${item.id}`}
                          value={item.userSuggestedTitle ?? item.title}
                          onChange={(e) =>
                            updateDeliverableField(
                              item.id,
                              "title",
                              e.target.value
                            )
                          }
                          className={`min-w-[200px] flex-1 rounded-md border border-transparent bg-transparent px-1 py-0.5 text-sm font-semibold focus:border-violet-500/60 focus:bg-[#070b14] focus:px-2 focus:outline-none ${
                            item.completed
                              ? "text-emerald-200 line-through decoration-emerald-400/60"
                              : "text-white"
                          }`}
                        />

                        <span
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                            item.source === "explicit_request"
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : "border-amber-500/30 bg-amber-500/10 text-amber-300"
                          }`}
                        >
                          {item.source === "explicit_request"
                            ? "Client-requested"
                            : "AI suggestion — confirm scope"}
                        </span>
                      </div>

                      <textarea
                        aria-label={`Edit deliverable description ${item.id}`}
                        rows={2}
                        value={item.userSuggestedDescription ?? item.description}
                        onChange={(e) =>
                          updateDeliverableField(
                            item.id,
                            "description",
                            e.target.value
                          )
                        }
                        className="w-full resize-y rounded-lg border border-white/[0.06] bg-[#070b14]/70 px-3 py-2 text-xs text-slate-300 focus:border-violet-500 focus:outline-none"
                      />

                      {item.source === "explicit_request" && item.evidenceQuote && (
                        <button type="button" onClick={() => setSelectedEvidence(item.evidenceQuote)} className="text-left text-[11px] italic text-slate-400 underline decoration-dotted underline-offset-2 hover:text-white">
                          Source: &ldquo;{item.evidenceQuote}&rdquo;
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. Questions for Client */}
      {shouldShowSection("questions") && (
        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1322]/95 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <h3 className="flex items-center gap-2 text-lg font-semibold text-white">
                <HelpCircle className="h-5 w-5 text-cyan-400" />
                Questions for Client
              </h3>
              <p className="mt-1 text-xs text-slate-400">
                Prioritized, actionable discovery questions ready to send to the
                client. Edit any question inline before copying.
              </p>
            </div>
            <CopyButton
              label="Copy Section"
              copied={copiedTarget === "questions"}
              onClick={() =>
                handleCopy(
                  formatSectionAsMarkdown(brief, "questions"),
                  "questions"
                )
              }
            />
          </div>

          {brief.clientQuestions.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-white/10 bg-white/[0.02] p-6 text-center text-sm text-slate-400">
              No open client questions. Review confirmed scope or export your brief.
            </div>
          ) : (
            <div className="mt-5 space-y-3.5">
              {brief.clientQuestions.map((item, idx) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/[0.08] bg-[#0a101d] p-4 transition-colors hover:border-cyan-500/25"
                >
                  {item.userSuggestedQuestion !== undefined ? (
                    <span className="mb-2 inline-flex rounded-full border border-amber-400/30 bg-amber-400/10 px-2 py-0.5 text-[10px] text-amber-200">
                      Your question suggestion
                    </span>
                  ) : editedIds.has(item.id) ? (
                    <span className="mb-2 inline-flex rounded-full border border-violet-400/30 bg-violet-400/10 px-2 py-0.5 text-[10px] text-violet-200">
                      Added by you
                    </span>
                  ) : null}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-400">
                        Q{idx + 1}
                      </span>
                      <PriorityBadge priority={item.priority} />
                      <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-slate-300">
                        {item.category}
                      </span>
                    </div>
                  </div>

                  <textarea
                    aria-label={`Edit question ${idx + 1}`}
                    rows={2}
                    value={item.userSuggestedQuestion ?? item.question}
                    onChange={(e) =>
                      updateQuestionText(item.id, e.target.value)
                    }
                    className="mt-3 w-full resize-y rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-sm font-medium text-white focus:border-violet-500 focus:outline-none"
                  />

                  <p className="mt-2 text-xs text-slate-400">
                    <span className="font-medium text-slate-300">
                      Why ask this:{" "}
                    </span>
                    {item.rationale}
                  </p>
                  {onApplyAnswer && (
                    <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                      <label className="text-xs font-medium text-slate-300" htmlFor={`answer-${item.id}`}>Client answer</label>
                      <textarea id={`answer-${item.id}`} rows={2} maxLength={2000} value={answerDrafts[item.id] ?? ""} onChange={(event) => setAnswerDrafts((old) => ({...old, [item.id]: event.target.value}))}
                        placeholder="Enter what the client actually confirmed…" className="w-full rounded-lg border border-white/10 bg-[#070b14] px-3 py-2 text-sm text-white"/>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" disabled={!answerDrafts[item.id]?.trim() || isRegenerating} className="rounded-lg bg-emerald-700 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40" onClick={() => {
                          if (onApplyAnswer(item.id, answerDrafts[item.id] ?? "", true)) setAnswerDrafts((old) => ({...old, [item.id]: ""}));
                        }}>Confirm answer &amp; update brief</button>
                        <button type="button" disabled={!answerDrafts[item.id]?.trim() || isRegenerating} className="rounded-lg border border-white/10 px-3 py-2 text-xs text-slate-200 disabled:opacity-40" onClick={() => {
                          if (onApplyAnswer(item.id, answerDrafts[item.id] ?? "", false)) setAnswerDrafts((old) => ({...old, [item.id]: ""}));
                        }}>Save for follow-up</button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
        </div>
      </div>
    </section>
  );
}
