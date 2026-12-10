import React from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  HelpCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Logo } from "./Logo";

interface FeaturesAndHowItWorksProps {
  onGetStarted: () => void;
}

const FEATURES = [
  {
    icon: ShieldCheck,
    title: "Quote-Verified Requirements",
    description:
      "Every extracted requirement is checked deterministically against the client's original message. Unsupported AI guesses are automatically separated as assumptions.",
    accent: "text-emerald-400 bg-emerald-500/10 border-emerald-500/20",
  },
  {
    icon: FileSearch,
    title: "Ambiguity & Scope Risk Detection",
    description:
      "Highlights subjective phrases like 'modern', 'fast', or 'flexible' and translates them into concrete scoping clarifications before you quote a price.",
    accent: "text-amber-400 bg-amber-500/10 border-amber-500/20",
  },
  {
    icon: AlertTriangle,
    title: "Missing Decision Safeguards",
    description:
      "Combines AI analysis with deterministic rule checks to catch unmentioned timelines, budgets, user roles, hosting constraints, and design assets.",
    accent: "text-violet-400 bg-violet-500/10 border-violet-500/20",
  },
  {
    icon: ClipboardCheck,
    title: "Interactive Deliverables Checklist",
    description:
      "Turns messy prose into an actionable deliverables tracker you can edit, check off during kickoff, and export directly into your proposal.",
    accent: "text-blue-400 bg-blue-500/10 border-blue-500/20",
  },
  {
    icon: HelpCircle,
    title: "Prioritized Client Questions",
    description:
      "Generates deduplicated, high-signal discovery questions ranked by impact so your very first reply to the client looks sharp and senior.",
    accent: "text-cyan-400 bg-cyan-500/10 border-cyan-500/20",
  },
  {
    icon: CheckCircle2,
    title: "Editable & Export-Ready Markdown",
    description:
      "Refine any generated requirement, question, or deliverable inline and copy individual sections or the complete brief in one click.",
    accent: "text-indigo-400 bg-indigo-500/10 border-indigo-500/20",
  },
];

const STEPS = [
  {
    step: "01",
    title: "Paste the raw client message",
    description:
      "Drop in an email, Slack thread, Upwork brief, or voice-note transcript—no formatting needed.",
  },
  {
    step: "02",
    title: "AI extracts & verification audits",
    description:
      "Groq extracts structured brief items while our TypeScript verification layer verifies quotes, flags assumptions, and checks missing decisions.",
  },
  {
    step: "03",
    title: "Edit, check off, and send",
    description:
      "Review the 5 structured tabs, fine-tune wording inline, mark deliverables, and copy your brief or client questions immediately.",
  },
];

export function FeaturesAndHowItWorks({
  onGetStarted,
}: FeaturesAndHowItWorksProps) {
  return (
    <>
      <section
        id="features"
        className="mx-auto w-full max-w-6xl scroll-mt-20 px-4 py-16 sm:px-6 lg:px-8"
      >
        <div className="mb-10 max-w-2xl">
          <p className="text-xs font-semibold tracking-widest text-violet-400 uppercase">
            Features
          </p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Built to stop scope creep before project kickoff
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
            BriefReady pairs fast structured AI extraction with deterministic
            quote and decision verification so you never mistake an AI guess for
            a client commitment.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((feature) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.title}
                className="group rounded-2xl border border-white/[0.08] bg-[#0d1322]/90 p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-violet-500/30 hover:bg-[#11192d]"
              >
                <div
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${feature.accent}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-white">
                  {feature.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">
                  {feature.description}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      <section
        id="how-it-works"
        className="mx-auto w-full max-w-6xl scroll-mt-20 border-t border-white/[0.07] px-4 py-16 sm:px-6 lg:px-8"
      >
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold tracking-widest text-blue-400 uppercase">
              How it works
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
              From messy client email to verified brief in seconds
            </h2>
          </div>
          <button
            type="button"
            onClick={onGetStarted}
            className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-xl border border-violet-500/30 bg-violet-500/10 px-4 py-2.5 text-sm font-medium text-violet-200 transition-colors hover:bg-violet-500/20 hover:text-white"
          >
            <Sparkles className="h-4 w-4 text-violet-400" />
            Try it with a request
            <ArrowUpRight className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {STEPS.map((item) => (
            <div
              key={item.step}
              className="relative rounded-2xl border border-white/[0.08] bg-gradient-to-b from-[#0e1526] to-[#0a101d] p-6"
            >
              <span className="font-mono text-xs font-semibold tracking-wider text-violet-400">
                STEP {item.step}
              </span>
              <h3 className="mt-2 text-base font-semibold text-white">
                {item.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-400">
                {item.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="mt-auto border-t border-white/[0.08] bg-[#050811]">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-4 px-4 py-8 sm:flex-row sm:items-center sm:px-6 lg:px-8">
          <Logo />
          <p className="text-xs text-slate-500">
            BriefReady — Structured AI project briefs with deterministic quote
            verification. No login required.
          </p>
        </div>
      </footer>
    </>
  );
}
