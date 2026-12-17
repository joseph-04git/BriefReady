# BriefReady — Round 3

**Turn ambiguous client requests into clear, actionable project briefs.**

BriefReady is an AI-powered requirements analysis and project scoping workspace for freelancers, developers, and agencies. It combines AI extraction with source-grounded verification to distinguish what a client actually requested from assumptions, unclear wording, and decisions that still need discussion.

| Project | Details |
| --- | --- |
| Hackathon | TryHackingMe — We Code Coders, Round 3 |
| Team | Pixel Paraside |
| Team leader | K J Joseph |
| Source code | [GitHub repository](https://github.com/joseph-04git/BriefReady) |
| Application | [BriefReady on Vercel](https://brief-ready-snowy.vercel.app) |
| Round 3 implementation commit | [`c9b1fad`](https://github.com/joseph-04git/BriefReady/commit/c9b1fad) |

The Round 3 implementation has been pushed; final live-provider and public-deployment validation are still to be recorded. **No login or demo credentials are required.**

## Quick start for users and judges

1. Open the application and paste a client request, choose a built-in example, or import a document.
2. Select **Generate Project Brief**.
3. Review confirmed requirements, source evidence, flagged assumptions, unclear wording, missing decisions, and deliverables.
4. Confirm actual client answers to resolve questions and update the brief.
5. Explore the workspace for project readiness, dependency suggestions, scope changes, acceptance criteria, and saved versions.
6. Copy the brief, download Markdown, or use **Print / Save as PDF** from the Export center.

### Example request

> Build an Android hospital appointment application. Patients should register, search for doctors, book appointments and receive reminders. Doctors should manage their availability. The budget is ₹80,000 and the deadline is 45 days. Payment and the notification delivery method are not decided yet.

The application should distinguish the stated requirements and constraints from undecided payment and notification choices. Dependencies and acceptance criteria are suggestions to review with the client, not new approved scope.

## Features

| Area | Implemented capabilities |
| --- | --- |
| Input | Paste or import TXT, Markdown, DOCX, and selectable-text PDF; example requests; supported-browser voice input |
| Analysis | Structured Groq analysis, project-type classification, requirement extraction, ambiguity and assumption detection |
| Evidence verification | Original-source highlighting, atomic requirement ledger, quote and fact checks, contradiction detection, project constraints |
| Contextual scoping | Domain-aware questions and decision checklists for websites, web apps, mobile apps, AI/ML, IoT/hardware, and general projects |
| Client clarification | Prioritized questions, confirmed answers, immediate scope updates, linked decision completion, answer history and provenance |
| Readiness | Explainable heuristic score with outstanding decisions and next steps |
| Scope Guardian | Compare incremental requests or complete revised briefs against the approved baseline; review, accept, reject, or discuss suggested scope changes |
| Dependency map | Verified functional requirements, suggested prerequisite relationships, standalone nodes, zoom, pan, reset, source details, and text fallback |
| Acceptance criteria | Suggested testable criteria, editable text, and explicit approval/rejection |
| Project management | Local project history, named versions and restoration, editable brief sections, interactive deliverable checklist |
| Output | Complete or selected Markdown copy/download and browser print-to-PDF |
| Reliability | Input validation, bounded provider attempts, sanitized errors, recovery from invalid provider JSON, responsive layouts and local persistence |

## Three improvements committed in Round 2

### 1. Semantic verification engine

Checks source quotations, numbers, dates, units and negation; performs conservative typo recovery; retains contradictions for review instead of treating unsupported claims as confirmed requirements. Explicit user-provided clarifications retain their own provenance.

### 2. Contextual scoping templates

Applies project-type-specific decision rules and deduplicates related questions. A labelled suite of 30 authored requests detects 63 of 63 expected decision gaps. This is controlled-fixture recall, not a measurement of overall live-model accuracy.

### 3. Live clarification synchronization

Confirmed client answers immediately update the brief, remove the linked resolved decision and question, update the checklist, and appear in exports without another model call. Uncertain answers remain open. Local persistence retains the confirmed answers after refresh.

### Product polish and reliability fixes

- Recovered source context across coordinated requirements and line breaks.
- Corrected clinician scheduling classification and currency/deadline extraction.
- Deduplicated payment, notification-channel and app-store decisions.
- Fixed the dependency-map empty state and expanded rules beyond commerce. The hospital scenario now shows five verified nodes and three suggested connections in the local browser replay.
- Removed the forced Turbopack worker-thread strategy, synchronized the lockfile, and migrated Vitest configuration to ESM.

## Technical architecture

```mermaid
flowchart TD
    U[User browser] --> W[Next.js / React workspace]
    W --> A["POST /api/analyze"]
    A --> V[Zod validation and request safeguards]
    V --> G[Groq model]
    G --> E[Deterministic evidence verification and scoping]
    E --> W
    W --> R["POST /api/review — optional advisory review"]
    R --> GR[Groq advisory response]
    GR --> F[Review schema and source-evidence filtering]
    F --> W
    W --> S[Validated localStorage]
    W --> X[Markdown and browser PDF export]
    I[Browser document extraction] --> W
```

The browser handles document extraction, workspace state, interactive editing, client clarification, and exports. The server-side routes handle Groq requests and validation. The API key is never included in the client bundle. Client-confirmed answers are applied locally without another AI call.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | Next.js 16.5.1 App Router, React 19, TypeScript, Tailwind CSS 4 |
| Backend | Next.js server-side route handlers |
| AI | Groq SDK; default model `openai/gpt-oss-120b` (configurable) |
| Validation | Zod and deterministic TypeScript rules |
| Document parsing | mammoth and pdfjs-dist |
| Storage | Browser localStorage (no cloud database) |
| Testing | Vitest, Playwright/Chromium, ESLint, TypeScript |
| Deployment | Vercel |

## Run locally

### Prerequisites

- Git
- Node.js 24
- npm
- A Groq API key for live analysis and advisory review

### 1. Clone and install

```bash
git clone https://github.com/joseph-04git/BriefReady.git
cd BriefReady
npm ci
```

Run all commands from the project root containing `package.json` and `package-lock.json`.

### 2. Set environment variables

Create `.env.local` from the sample file.

Windows PowerShell:

```powershell
Copy-Item .env.example .env.local
```

macOS/Linux:

```bash
cp .env.example .env.local
```

Open `.env.local` and configure:

```env
GROQ_API_KEY=your_groq_api_key
GROQ_MODEL=openai/gpt-oss-120b
```

Get an API key from [Groq Console](https://console.groq.com/keys). `GROQ_API_KEY` is required for real AI analysis; `GROQ_MODEL` is optional. Never commit `.env.local` or expose its key with a `NEXT_PUBLIC_` prefix.

### 3. Start the application

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

To run the production build locally:

```bash
npm run build
npm run start
```

## Testing and quality checks

Recorded Round 3 local candidate results (17 December 2026):

| Check | Result |
| --- | --- |
| Vitest | 135/135 tests passed across 10 test files |
| Labelled benchmark | 63/63 expected decision gaps found across 30 authored requests |
| Fact consistency | 30/30 deliberately altered facts rejected in the fixture suite |
| TypeScript | Passed |
| ESLint | Passed |
| Production build | Passed |
| npm audit | 0 vulnerabilities reported at check time |
| Production browser smoke | Passed with local mock Groq service |

The browser smoke suite covers invalid requests, JSON-error recovery, confirmed-answer synchronization, refresh persistence, clipboard and Markdown download, TXT import, mobile viewport, and dependency-map interactions. These checks use a real browser and production Next.js routes but a local mock AI provider. They do not establish live-model accuracy, universal security, or human usability outcomes.

### Reproduce the checks

```bash
npm ci
npm test
npx tsc --noEmit --incremental false
npm run lint
npm audit
npm run build
npx playwright install chromium
npm run test:browser
```

The browser automation starts its own production app and local mock provider; no real API key is required for the suite. For a compatible existing Chromium installation, set the `PLAYWRIGHT_CHROMIUM_EXECUTABLE` environment variable.

Final deployment checks and five independent developer sessions remain to be recorded, including the target of completing the main clarification-and-copy journey in under two minutes per participant.

## Project structure

```text
BriefReady/
├── public/                    Static public assets
├── src/
│   ├── app/
│   │   ├── api/analyze/        Analysis endpoint
│   │   ├── api/review/         Advisory review endpoint
│   │   └── page.tsx            Application entry
│   ├── components/            Input, result and project workspace
│   └── lib/
│       ├── verification.ts    Evidence and scoping rules
│       ├── project-domain.ts  Ledger, readiness, scope and dependencies
│       ├── workspace-state.ts  Local persistence and clarification state
│       ├── groq-analyzer.ts    Server-side AI integration
│       ├── review-analyzer.ts  Evidence-filtered advisory review
│       ├── document-import.ts  Client-side document extraction
│       ├── schemas.ts         Zod schemas
│       └── __tests__/          Automated regression tests
├── tests/                     Browser smoke test and labelled fixtures
├── docs/                      Product report, testing, submission checklist
├── .env.example               Environment setup template (no secrets)
├── package.json
└── README.md
```

## Deployment and privacy

Import the existing repository into Vercel, set `GROQ_API_KEY` as a server-side production environment variable and optionally set `GROQ_MODEL`. Deploy the `main` branch and verify both analysis and optional review from an incognito browser. If the project is already linked, use the existing Vercel project and URL.

- Requests are schema-validated and bounded; provider calls have bounded attempts and sanitized errors. Per-process limits are not distributed abuse protection.
- Source text is sent to the configured AI provider for analysis or review. Avoid confidential material without authorization.
- Documents are parsed locally; imports are limited to 5 MB, 12,000 extracted characters, and 100 PDF pages. Scanned PDFs requiring OCR are not supported.
- Projects and versions are stored on the current browser/device. Clearing browser data can remove them. Export important work; cloud sync and backup are not implemented.
- Verification, readiness, dependency relationships and acceptance criteria are heuristic/advisory. The user should confirm project commitments with the client.

## Product roadmap

| Phase | Planned development |
| --- | --- |
| Immediate | Live-provider and deployed-browser verification; record developer sessions; resolve observed issues |
| Short term | Independent benchmark labels, precision evaluation, wider mobile and accessibility testing |
| Medium term | Optional authenticated cloud workspaces, collaboration, secure storage, distributed abuse controls and monitoring |
| Long term | Multilingual evaluation, OCR, workflow integrations and richer acceptance criteria |

These are future improvements, not claims of existing functionality.

## Documentation

- [Round 3 product report source](docs/ROUND3-REPORT.md)
- [Testing details and reproduction](docs/TESTING.md)
- [User testing record](docs/USER-TESTING.csv)
- [Submission checklist](docs/SUBMISSION-CHECKLIST.md)

Built by **Team Pixel Paraside** for the We Code Coders hackathon.
