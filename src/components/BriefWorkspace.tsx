"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Eraser,
  FileUp,
  Loader2,
  Mic,
  MicOff,
  ShieldCheck,
  Sparkles,
  Wand2,
} from "lucide-react";
import { EXAMPLE_CLIENT_REQUESTS } from "@/lib/examples";
import {
  AnalyzeApiError,
  AnalyzeApiSuccess,
  ClientClarification,
  MAX_REQUEST_LENGTH,
  MIN_REQUEST_LENGTH,
  ProjectType,
} from "@/lib/schemas";
import { extractDocumentText } from "@/lib/document-import";
import { ProjectWorkspace } from "./ProjectWorkspace";
import { FeaturesAndHowItWorks } from "./FeaturesAndHowItWorks";
import { Navbar } from "./Navbar";

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface SpeechRecognitionWindow extends Window {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

export function BriefWorkspace() {
  const [projectRequest, setProjectRequest] = useState("");
  const [analyzedSource, setAnalyzedSource] = useState("");
  const [projectType, setProjectType] = useState<ProjectType>("General Project");
  const [selectedPresetIndex, setSelectedPresetIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [errorDetails, setErrorDetails] = useState<string[]>([]);
  const [result, setResult] = useState<AnalyzeApiSuccess | null>(null);

  const generationBusy = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const workspaceRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(
    () => () => {
      recognitionRef.current?.abort?.();
    },
    []
  );

  const scrollToWorkspace = () => {
    workspaceRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    setTimeout(() => {
      textareaRef.current?.focus();
    }, 350);
  };

  const handleInsertExample = (presetIndex?: number) => {
    const indexToUse =
      typeof presetIndex === "number" ? presetIndex : selectedPresetIndex;
    const preset = EXAMPLE_CLIENT_REQUESTS[indexToUse];
    if (!preset) return;

    setProjectRequest(preset.text);
    setErrorMessage(null);
    setErrorCode(null);
    setErrorDetails([]);
    setSelectedPresetIndex((indexToUse + 1) % EXAMPLE_CLIENT_REQUESTS.length);
    textareaRef.current?.focus();
  };

  const handleClear = () => {
    setProjectRequest("");
    setErrorMessage(null);
    setErrorCode(null);
    setErrorDetails([]);
    textareaRef.current?.focus();
  };

  const handleDocumentImport = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setIsImporting(true);
    setErrorMessage(null);
    setErrorCode(null);
    setErrorDetails([]);
    try {
      const importedText = await extractDocumentText(file);
      setProjectRequest(importedText);
      textareaRef.current?.focus();
    } catch (error) {
      setErrorMessage(
        error instanceof Error ? error.message : "Could not read the selected document."
      );
      setErrorCode("DOCUMENT_IMPORT_ERROR");
    } finally {
      setIsImporting(false);
    }
  };

  const startVoiceRecording = () => {
    const speechWindow = window as SpeechRecognitionWindow;
    const Recognition =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!Recognition) {
      setErrorMessage("Voice input is not supported in this browser.");
      setErrorCode("VOICE_UNSUPPORTED");
      return;
    }

    const recognition = new Recognition();
    recognitionRef.current = recognition;
    recognition.onresult = (event) => {
      const transcript = Array.from(event.results)
        .slice(event.resultIndex)
        .filter((result) => result.isFinal)
        .map((result) => result[0].transcript.trim())
        .filter(Boolean)
        .join(" ");
      if (!transcript) return;
      setProjectRequest((current) =>
        `${current}${current.trim() ? " " : ""}${transcript}`.slice(
          0,
          MAX_REQUEST_LENGTH
        )
      );
    };
    recognition.onerror = (event) => {
      setErrorMessage(
        event.error === "not-allowed"
          ? "Microphone permission was denied. Allow microphone access and try again."
          : `Voice recognition failed (${event.error}).`
      );
      setErrorCode("VOICE_RECOGNITION_ERROR");
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setIsRecording(false);
    };

    try {
      recognition.start();
      setErrorMessage(null);
      setErrorCode(null);
      setErrorDetails([]);
      setIsRecording(true);
    } catch {
      recognitionRef.current = null;
      setErrorMessage("Unable to start microphone. Check browser permissions and try again.");
      setErrorCode("VOICE_START_ERROR");
    }
  };

  const stopVoiceRecording = () => recognitionRef.current?.stop();

  const handleGenerate = async () => {
    if (generationBusy.current) return;
    const trimmed = projectRequest.trim();
    if (trimmed.length < MIN_REQUEST_LENGTH) {
      setErrorMessage(
        `Please enter at least ${MIN_REQUEST_LENGTH} characters describing the client request before generating.`
      );
      setErrorCode("CLIENT_VALIDATION");
      setErrorDetails([]);
      textareaRef.current?.focus();
      return;
    }

    if (trimmed.length > MAX_REQUEST_LENGTH) {
      setErrorMessage(
        `Project request exceeds the ${MAX_REQUEST_LENGTH.toLocaleString()}-character limit.`
      );
      setErrorCode("CLIENT_VALIDATION");
      setErrorDetails([]);
      return;
    }

    generationBusy.current = true;
    setIsLoading(true);
    setErrorMessage(null);
    setErrorCode(null);
    setErrorDetails([]);

    try {
      const response = await fetch("/api/analyze", {
        method: "POST",
        signal: AbortSignal.timeout(58_000),
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ projectRequest: trimmed, projectType }),
      });

      const payload = (await response.json()) as
        | AnalyzeApiSuccess
        | AnalyzeApiError;

      if (!response.ok || !("brief" in payload)) {
        const apiErr = payload as AnalyzeApiError;
        setErrorMessage(
          apiErr.error || "Unable to analyze the project request."
        );
        setErrorCode(apiErr.code || "API_ERROR");
        setErrorDetails(apiErr.details ?? []);
        return;
      }

      setResult(payload);
      setAnalyzedSource(trimmed);
    } catch (error) {
      setErrorMessage(error instanceof Error && error.name === "TimeoutError" ? "Analysis timed out. Your request is unchanged; try again." : "Network error while contacting the BriefReady API. Check your connection and try again.");
      setErrorCode("NETWORK_ERROR");
      setErrorDetails([]);
    } finally {
      generationBusy.current = false;
      setIsLoading(false);
    }
  };

  const handleReanalyze = async (
    originalRequest: string,
    selectedProjectType: ProjectType,
    clarifications: ClientClarification[]
  ): Promise<AnalyzeApiSuccess> => {
    const response = await fetch("/api/analyze", {
      method: "POST",
      signal: AbortSignal.timeout(58_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        projectRequest: originalRequest,
        projectType: selectedProjectType,
        clarifications,
      }),
    });
    const payload = (await response.json()) as
      | AnalyzeApiSuccess
      | AnalyzeApiError;
    if (!response.ok || !("brief" in payload)) {
      const apiError = payload as AnalyzeApiError;
      throw new Error(apiError.error || "Unable to reanalyze the project brief.");
    }
    return payload;
  };

  const charCount = projectRequest.length;
  const trimmedCount = projectRequest.trim().length;
  const isTooShort = trimmedCount > 0 && trimmedCount < MIN_REQUEST_LENGTH;
  const isTooLong = trimmedCount > MAX_REQUEST_LENGTH;

  return (
    <div id="top" className="relative flex min-h-screen flex-col bg-[#070b14]">
      {/* Subtle Ambient Background Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 -z-0 h-[520px] bg-[radial-gradient(ellipse_75%_50%_at_50%_-10%,rgba(139,92,246,0.22),rgba(59,130,246,0.10)_50%,transparent_80%)]"
      />

      <Navbar onGetStarted={scrollToWorkspace} />

      <main className="relative z-10 flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-12 pb-8 text-center sm:px-6 sm:pt-16 lg:px-8">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-500/30 bg-violet-500/10 px-3.5 py-1 text-xs font-medium text-violet-200">
            <ShieldCheck className="h-3.5 w-3.5 text-violet-400" />
            AI Brief Extraction · Deterministic Quote Verification
          </div>

          <h1 className="mx-auto mt-5 max-w-3xl text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.12]">
            Turn vague ideas into{" "}
            <span className="bg-gradient-to-r from-violet-400 via-indigo-300 to-blue-400 bg-clip-text text-transparent">
              crystal-clear project briefs.
            </span>
          </h1>

          <p className="mx-auto mt-4 max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Paste a messy client email, chat message, or rough idea. BriefReady
            extracts quote-backed requirements, highlights unclear wording,
            detects missing decisions, builds a deliverables checklist, and
            prepares prioritized questions for your client.
          </p>
        </section>

        {/* Main Workspace */}
        <section
          ref={workspaceRef}
          id="workspace"
          className="mx-auto max-w-6xl scroll-mt-20 px-4 pb-10 sm:px-6 lg:px-8"
        >
          <div className="overflow-hidden rounded-2xl border border-white/[0.1] bg-[#0d1322]/95 shadow-2xl shadow-black/50">
            {/* Subtle top accent bar */}
            <div className="h-1 w-full bg-gradient-to-r from-violet-600 via-indigo-500 to-blue-500" />

            <div className="p-5 sm:p-7">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <label
                    htmlFor="project-request-input"
                    className="text-sm font-semibold text-white sm:text-base"
                  >
                    Client Project Request
                  </label>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Paste the client&apos;s raw message exactly as received so
                    our verifier can check every supporting quote. No account required. Your text is sent to the server AI for analysis.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleInsertExample()}
                    disabled={isLoading}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-violet-500/35 bg-violet-500/15 px-3 py-1.5 text-xs font-medium text-violet-200 transition-colors hover:bg-violet-500/25 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-violet-300" />
                    Try sample request
                  </button>

                  {projectRequest.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClear}
                      disabled={isLoading}
                      className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/[0.08] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Eraser className="h-3.5 w-3.5" />
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {/* Quick preset pills */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-slate-500">
                  Sample presets:
                </span>
                {EXAMPLE_CLIENT_REQUESTS.map((preset, idx) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isLoading}
                    onClick={() => handleInsertExample(idx)}
                    className="cursor-pointer rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] text-slate-300 transition-colors hover:border-violet-500/40 hover:bg-violet-500/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>

              <div className="mt-5 grid gap-2 sm:max-w-sm">
                <label htmlFor="project-type" className="text-xs font-semibold text-slate-300">Project type</label>
                <select id="project-type" value={projectType} onChange={(e) => setProjectType(e.target.value as ProjectType)} disabled={isLoading} className="w-full rounded-lg border border-white/10 bg-[#070b14] px-3 py-2.5 text-sm text-slate-100 focus:border-violet-500 focus:outline-none">
                  <option>Website</option>
                  <option>Web application</option>
                  <option>Mobile application</option>
                  <option>AI/ML Project</option>
                  <option>IoT/Hardware</option>
                  <option>General Project</option>
                </select>
                <p className="text-[11px] text-slate-500">Clear project-domain signals are detected automatically; checklist prompts do not add features to the client&apos;s request.</p>
              </div>

              <div className="mt-4">
                <textarea
                  ref={textareaRef}
                  id="project-request-input"
                  rows={7}
                  value={projectRequest}
                  onChange={(e) => {
                    setProjectRequest(e.target.value);
                    if (errorMessage) {
                      setErrorMessage(null);
                      setErrorCode(null);
                      setErrorDetails([]);
                    }
                  }}
                  placeholder="Example: Hey! We need a clean, fast portal for our studio where clients can book sessions, pay online, and coaches can manage schedules. Ideally it integrates with our email list and launches before next quarter..."
                  className="w-full resize-y rounded-xl border border-white/[0.1] bg-[#070b14] px-4 py-3.5 text-sm leading-relaxed text-slate-100 placeholder:text-slate-500 focus:border-violet-500 focus:ring-2 focus:ring-violet-500/20 focus:outline-none"
                />
              </div>

              <div className="mt-3 flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span
                    className={`font-mono ${
                      isTooLong
                        ? "text-rose-400"
                        : isTooShort
                          ? "text-amber-400"
                          : "text-slate-400"
                    }`}
                  >
                    {charCount.toLocaleString()} /{" "}
                    {MAX_REQUEST_LENGTH.toLocaleString()} chars
                  </span>
                  {isTooShort && (
                    <span className="text-amber-400">
                      Minimum {MIN_REQUEST_LENGTH} characters required
                    </span>
                  )}
                  {!isTooShort && !isTooLong && (
                    <span className="text-slate-500">
                      Processed securely on server · No login required
                    </span>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isLoading || trimmedCount === 0}
                  className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-blue-600 px-5 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-600/25 transition-all hover:from-violet-500 hover:to-blue-500 hover:shadow-violet-500/35 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Project Brief...
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Generate Project Brief
                    </>
                  )}
                </button>
              </div>

              {/* Error State (never fakes results) */}
              {errorMessage && (
                <div
                  role="alert"
                  className="mt-5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-4 text-sm text-rose-200"
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-400" />
                    <div className="space-y-1.5">
                      <p className="font-semibold text-rose-100">
                        {errorMessage}
                      </p>
                      {errorCode === "MISSING_API_KEY" && (
                        <p className="text-xs text-rose-200/85">
                          Create a{" "}
                          <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono">
                            .env.local
                          </code>{" "}
                          file in the project root with{" "}
                          <code className="rounded bg-black/30 px-1.5 py-0.5 font-mono">
                            GROQ_API_KEY=gsk_...
                          </code>{" "}
                          and restart the server.
                        </p>
                      )}
                      {errorDetails.length > 0 && (
                        <ul className="list-disc space-y-0.5 pl-4 text-xs text-rose-200/80">
                          {errorDetails.map((detail, index) => (
                            <li key={index}>{detail}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Loading Skeleton */}
          {isLoading && (
            <div
              aria-live="polite"
              className="mt-8 rounded-2xl border border-violet-500/20 bg-[#0d1322]/90 p-6"
            >
              <div className="flex items-center gap-3">
                <Loader2 className="h-5 w-5 animate-spin text-violet-400" />
                <div>
                  <p className="text-sm font-semibold text-white">
                    Analyzing request &amp; verifying quotes...
                  </p>
                  <p className="text-xs text-slate-400">
                    Extracting requirements with Groq, validating schema, and
                    checking every quote against your input.
                  </p>
                </div>
              </div>
              <div className="mt-5 grid gap-3 sm:grid-cols-4">
                {[1, 2, 3, 4].map((idx) => (
                  <div
                    key={idx}
                    className="h-14 animate-pulse rounded-xl bg-white/[0.04]"
                  />
                ))}
              </div>
              <div className="mt-4 space-y-3">
                <div className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
                <div className="h-20 animate-pulse rounded-xl bg-white/[0.04]" />
              </div>
            </div>
          )}

          <div className="my-4 flex flex-wrap items-center gap-3 text-sm text-slate-200">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.pdf,.docx,text/plain,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
              onChange={handleDocumentImport}
              className="sr-only"
              aria-label="Import a TXT, Markdown, PDF, or DOCX document"
            />
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-xs hover:bg-white/[0.05] disabled:opacity-50"
              onClick={() => fileInputRef.current?.click()}
              disabled={isImporting || isLoading}
            >
              {isImporting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <FileUp className="h-4 w-4" />
              )}
              {isImporting ? "Extracting document…" : "Import TXT / MD / PDF / DOCX"}
            </button>
            <button
              type="button"
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-xs hover:bg-white/[0.05] disabled:opacity-50"
              onClick={isRecording ? stopVoiceRecording : startVoiceRecording}
              disabled={isLoading || isImporting}
            >
              {isRecording ? (
                <MicOff className="h-4 w-4 text-rose-300" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
              {isRecording ? "Stop voice input" : "Start voice input"}
            </button>
            <span aria-live="polite" className="text-xs text-slate-500">
              Files up to 5 MB; scanned PDF OCR is unsupported.
              {isRecording ? " Listening…" : ""}
            </span>
          </div>
          <ProjectWorkspace
            initialResult={result && !isLoading ? result : null}
            initialSource={analyzedSource}
            onReanalyze={handleReanalyze}
          />
        </section>

        <FeaturesAndHowItWorks onGetStarted={scrollToWorkspace} />
      </main>
    </div>
  );
}
