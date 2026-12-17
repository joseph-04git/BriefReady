# BriefReady

**Turn vague ideas into crystal-clear project briefs.**

BriefReady is a Next.js App Router application that helps freelancers, agencies, and developers transform unstructured client project requests into verified, actionable project briefs. It pairs fast server-side AI extraction via the **Groq API** with a **deterministic TypeScript verification layer** to reduce unsupported AI claims in confirmed scope. Verification is heuristic, not a guarantee of correctness.

## Key Features

- **Quote-Verified Confirmed Requirements**: Extracted requirements are checked deterministically against the user's original request. Claims without matching verbatim/normalized quotes or with speculative wording are separated into **Flagged Assumptions**. A confirmed intent can remain confirmed while its missing measurable target is called out for clarification; vague-only claims remain in **Unclear Wording**.
- **Vague-Term Detection**: Combines an explicit lexicon (e.g., *"modern"*, *"soon"*, *"fast"*, *"user-friendly"*) with model-detected ambiguity. Vague-only claims are not treated as actionable confirmed requirements.
- **Project Types & Scoping Checklists**: Website, web application, mobile application, AI/ML, IoT/hardware, and general projects use tailored checklists. Strong domain signals select a primary type while the original request remains available to extraction. Smart-home and agriculture hardware get distinct IoT scoping prompts.
- **Missing Information & Decisions**: Combines AI analysis with project-specific deterministic checks for web, mobile attendance, AI/ML, IoT/hardware, and general events. Questions are deduplicated and filtered when the client has already supplied the requested decision.
- **Source-to-Brief Split View**: Select an original-source evidence quote to highlight it beside the brief.
- **Interactive Deliverables Checklist**: Track deliverable readiness with interactive checkboxes and inline editing. Explicitly requested deliverables are distinguished from AI suggestions, which are marked for scope confirmation.
- **Provenance-Preserving Edits**: User wording changes are stored separately from client-verified requirements and deliverables, labeled as unverified suggestions, and preserved across reanalysis.
- **Inline Editing Provenance**: Edited items receive an **Added by you** marker.
- **Prioritized Client Questions**: Deduplicated, actionable discovery questions sorted by priority (`high`, `medium`, `low`).
- **One-Click Markdown Export**: Copy individual sections or the complete brief (including edits and checklist progress).
- **Project Workspace**: Browse atomic verification, readiness, clarification history, scope changes, suggested dependencies, acceptance criteria, version history, and selectable exports in a responsive workspace.
- **Local Project History**: Projects, saved versions, client answers, and approved scope baselines are Zod-validated and stored in this browser's `localStorage`; they are not synchronized to a server.
- **Document Import**: Read TXT, Markdown, DOCX, and text-based PDF files in the browser. Files are limited to 5 MB, extracted text to 12,000 characters, and PDFs to 100 pages. Scanned PDFs requiring OCR are not supported.
- **Voice Input**: Uses the browser's Speech Recognition API when available; support and microphone permission depend on the browser and device.
- **Evidence-Filtered Semantic Review**: Optional Groq review suggestions are schema-validated. Findings without exact source quotes and dependencies referring to unknown requirement IDs are filtered; suggestions never alter confirmed scope.
- **No Login Required**: Ready to use immediately and suitable for serverless deployment on Vercel.

## Tech Stack

- **Framework**: Next.js 16 (App Router) + React 19 + TypeScript
- **Styling**: Tailwind CSS v4
- **AI Backend**: Official `groq-sdk` inside a server-only Route Handler (`/api/analyze`)
- **Document Import**: `mammoth` for DOCX and `pdfjs-dist` for PDF text extraction; parsing happens in the browser.
- **Validation & Verification**: Zod + deterministic TypeScript verification (`src/lib/verification.ts`)
- **Testing**: Vitest (`src/lib/__tests__/verification.test.ts`, `src/lib/__tests__/project-type.test.ts`)

## Round 3 improvements

1. **Semantic evidence checks** — numbers, units, dates, negation, conservative typo recovery, and contradiction detection. Unsupported claims are kept outside confirmed scope.
2. **Contextual scoping** — stronger domain-aware questions and linked missing-decision prompts, with a 30-request labelled regression fixture.
3. **Live clarification sync** — answer a question, explicitly confirm what the client said, and update confirmed scope, question ranking, decision checklist, history and Markdown without another model call. Uncertain answers remain open. Client answers are marked **Added by you · Client clarification**.

## Getting Started

### 1. Install dependencies

Use Node.js 24 LTS and npm. Open a terminal in the folder containing this README and package.json.

```bash
npm ci
```

### 2. Configure environment variables

Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

On Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

Edit `.env.local` and add your Groq API key from [console.groq.com/keys](https://console.groq.com/keys):

```env
GROQ_API_KEY=gsk_your_actual_groq_api_key_here
GROQ_MODEL=openai/gpt-oss-120b
```

- `GROQ_API_KEY` **(Required)**: Server-side only. Never prefix it with `NEXT_PUBLIC_`.
- `GROQ_MODEL` **(Optional)**: Defaults to `openai/gpt-oss-120b`. You can override it with another model ID supported by your Groq account.

### 3. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server |
| `npm run build` | Build production bundle |
| `npm run start` | Run production server |
| `npm run lint` | Run ESLint checks |
| `npm test` | Run Vitest verification & validation tests |
| `npx tsc --noEmit` | Type-check the project |
| `npm audit` | Check current dependency advisories |
| `npm run test:browser` | Test core journeys against a local mock Groq service (build first) |

## Project Structure

- `src/app/page.tsx` — Homepage entry point
- `src/app/api/analyze/route.ts` — Server-side `POST /api/analyze` Route Handler
- `src/app/api/review/route.ts` — Validated, evidence-filtered `POST /api/review` Route Handler
- `src/lib/schemas.ts` — Zod request/response schemas and TypeScript domain types
- `src/lib/verification.ts` — Deterministic quote verification, vague-term lexicon, assumption separation, missing-decision checks, and question normalization
- `src/lib/groq-analyzer.ts` — Server-side Groq SDK integration and error mapping
- `src/lib/project-domain.ts` — Atomic requirement ledger, evidence status, readiness, scope comparison, dependencies, and acceptance criteria
- `src/lib/workspace-state.ts` — Zod-validated browser-persisted project, clarification, version, and approved-baseline state
- `src/lib/document-import.ts` — Browser-side TXT/Markdown/DOCX/PDF extraction and import limits
- `src/lib/review-analyzer.ts` — Strict semantic-review request/response validation and source-quote filtering
- `src/lib/brief-formatter.ts` — Markdown export helpers for complete briefs and individual sections
- `src/components/BriefWorkspace.tsx` — Hero, input workspace, example presets, loading/error states
- `src/components/ProjectWorkspace.tsx` — Responsive project workspace and review/export workflows
- `src/components/BriefResults.tsx` — 5-section results UI with tabs/all-sections toggle, inline editing, interactive checklist, and copy actions

## Import and Storage Notes

- Document extraction is local to the browser. Only the request text is sent to the server when you generate or reanalyze a brief.
- PDF files must contain selectable text. OCR is not provided.
- Workspace projects and versions remain on the current browser/device. Clearing browser site data can remove them; there is no cloud backup or cross-device sync.
- Voice recognition is supplied by the browser and may require a secure context, microphone permission, and network access depending on browser implementation.
- Semantic review output is advisory. Findings must cite an exact source substring, and the server filters unsupported quotes and unknown requirement references. The live Groq API was not used as part of automated tests.

## Deploying on Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Import the repository into [Vercel](https://vercel.com/new).
3. In **Project Settings → Environment Variables**, add:
   - `GROQ_API_KEY` = your Groq API key
   - `GROQ_MODEL` = `openai/gpt-oss-120b` (optional)
4. Deploy. AI analysis and semantic-review calls execute in the `/api/analyze` and `/api/review` server-side Route Handlers.

## Round 3 checks and handoff

```bash
npm ci
npm test
npx tsc --noEmit
npm run lint
npm audit
npm run build
npx playwright install chromium
npm run test:browser
```

The browser smoke test starts the production application and a local fake Groq provider; no real key is needed. If necessary set PLAYWRIGHT_CHROMIUM_EXECUTABLE to a compatible Chromium executable. See [testing notes](docs/TESTING.md), [product report source](docs/ROUND3-REPORT.md), and [submission checklist](docs/SUBMISSION-CHECKLIST.md).

Before submission, configure the real Groq key on the deployment and verify the public link in an incognito window. Never commit the key. The project has no account/login wall, so no demo credentials are necessary. Run five real-developer usability sessions using docs/USER-TESTING.csv, record the actual results, and update the product report. Do not report mocked API tests as live provider or human testing.

**Security and limitations:** API requests are validated and bounded, with per-process rate/concurrency safeguards, provider timeouts, and sanitized errors. These controls are not distributed abuse prevention. Client-request text is sent to the configured AI provider; avoid confidential material without permission. No server-side user database, access control, or cloud backup is provided.

### Live-test fixes

The 17 December hospital-app validation revealed four issues that were corrected without changing product direction: coordinated source quotation recovery, functional scheduling classification, stricter currency extraction (and explicit relative deadlines), and deduplication of payment, notification and app-store decisions. The added regression suite retains 131 passing tests across 10 files; the production-browser mock-provider replay also passes. Regenerate any brief created by the earlier version to see the corrected analysis. Existing project history is preserved. Real-provider revalidation and deployment remain pending.

### Dependency map correction (17 December 2026)

The second hospital-app recording showed the map was hidden whenever the shopping-oriented rules returned no edges. The dependency map now includes every verified functional requirement, even when no connection is inferred, and suggests hospital appointment, attendance, sensor monitoring and model-training relationships alongside existing commerce rules. Connections are heuristic suggestions rather than client-approved facts. A topological layout keeps arrows pointing from prerequisites to dependents, with zoom/pan, scrolling, node evidence and text fallback. The recorded hospital scenario now shows five nodes and three suggested edges in the mock-provider browser replay. Registration remains a standalone node because booking authentication was not specified. Four new regressions bring the suite to 135 passing tests. Real-provider and deployment retests remain pending.
