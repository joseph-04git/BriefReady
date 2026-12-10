# BriefReady

**Turn vague ideas into crystal-clear project briefs.**

BriefReady is a Next.js App Router application that helps freelancers, agencies, and developers transform unstructured client project requests into verified, actionable project briefs. It pairs fast server-side AI extraction via the **Groq API** with a **deterministic TypeScript verification layer** so AI guesses are never silently presented as confirmed client requirements.

## Key Features

- **Quote-Verified Confirmed Requirements**: Every extracted requirement is checked deterministically against the user's original request. Claims without matching verbatim/normalized quotes or with speculative wording are separated into **Flagged Assumptions**. A confirmed intent can remain confirmed while its missing measurable target is called out for clarification; vague-only claims remain in **Unclear Wording**.
- **Vague-Term Detection**: Combines an explicit lexicon (e.g., *"modern"*, *"soon"*, *"fast"*, *"user-friendly"*) with model-detected ambiguity. Vague-only claims are not treated as actionable confirmed requirements.
- **Project Types & Scoping Checklists**: Website, web application, mobile application, AI/ML, IoT/hardware, and general projects use tailored checklists. Strong domain signals select a primary type while the original request remains available to extraction. Smart-home and agriculture hardware get distinct IoT scoping prompts.
- **Missing Information & Decisions**: Combines AI analysis with project-specific deterministic checks for web, mobile attendance, AI/ML, IoT/hardware, and general events. Questions are deduplicated and filtered when the client has already supplied the requested decision.
- **Source-to-Brief Split View**: Select an evidence quote to highlight its exact source text beside the brief.
- **Interactive Deliverables Checklist**: Track deliverable readiness with interactive checkboxes and inline editing. Explicitly requested deliverables are distinguished from AI suggestions, which are marked for scope confirmation.
- **Inline Editing Provenance**: Edited items receive an **Added by you** marker.
- **Prioritized Client Questions**: Deduplicated, actionable discovery questions sorted by priority (`high`, `medium`, `low`).
- **One-Click Markdown Export**: Copy individual sections or the complete brief (including edits and checklist progress).
- **No Login Required**: Ready to use immediately and suitable for serverless deployment on Vercel.

## Tech Stack

- **Framework**: Next.js 16 (App Router) + React 19 + TypeScript
- **Styling**: Tailwind CSS v4
- **AI Backend**: Official `groq-sdk` inside a server-only Route Handler (`/api/analyze`)
- **Validation & Verification**: Zod + deterministic TypeScript verification (`src/lib/verification.ts`)
- **Testing**: Vitest (`src/lib/__tests__/verification.test.ts`, `src/lib/__tests__/project-type.test.ts`)

## Getting Started

### 1. Install dependencies

```bash
npm install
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

## Project Structure

- `src/app/page.tsx` — Homepage entry point
- `src/app/api/analyze/route.ts` — Server-side `POST /api/analyze` Route Handler
- `src/lib/schemas.ts` — Zod request/response schemas and TypeScript domain types
- `src/lib/verification.ts` — Deterministic quote verification, vague-term lexicon, assumption separation, missing-decision checks, and question normalization
- `src/lib/groq-analyzer.ts` — Server-side Groq SDK integration and error mapping
- `src/lib/brief-formatter.ts` — Markdown export helpers for complete briefs and individual sections
- `src/components/BriefWorkspace.tsx` — Hero, input workspace, example presets, loading/error states
- `src/components/BriefResults.tsx` — 5-section results UI with tabs/all-sections toggle, inline editing, interactive checklist, and copy actions

## Deploying on Vercel

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Import the repository into [Vercel](https://vercel.com/new).
3. In **Project Settings → Environment Variables**, add:
   - `GROQ_API_KEY` = your Groq API key
   - `GROQ_MODEL` = `openai/gpt-oss-120b` (optional)
4. Deploy. All AI calls execute securely inside the `/api/analyze` serverless Route Handler.
