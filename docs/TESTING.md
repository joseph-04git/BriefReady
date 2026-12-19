# Test record — 17 December 2026

Release candidate: local Linux, Node v24.24.0, npm 11.21.3. Earlier Windows baseline reported 82/82 tests. Final candidate checks:

| Check | Result |
|---|---|
| npm ci | Installed from updated package lock |
| npm test | 135 passed, 10 test files |
| npx tsc --noEmit --incremental false | Pass |
| npm run lint | Pass |
| npm audit | 0 reported vulnerabilities at check time |
| npm run build | Pass — static homepage and dynamic analyze/review routes |
| npm run test:browser | Pass — production Next.js, Chromium, local mock Groq HTTP |

The synthetic fixture is tests/fixtures/round3-labelled-requests.json. Its 30 authored cases verify 30 supported claims against 30 deliberately mutated facts and check duplicate confirmed/unclear evidence. Expected decision-gap recall: 63/63 (100%, target >=90%). This is deterministic evaluation on a controlled suite; it is not a live AI benchmark, independent external label review or proof of general accuracy.

Browser smoke cases: malformed JSON (400), short input (400), oversized payload (413), empty input, provider-native invalid-JSON error retry, clarification answer/no extra AI call, linked question removal and provenance, checklist, real clipboard, refresh persistence, downloadable Markdown, text file import, 390px mobile no horizontal overflow, no uncaught page errors. Additional Vitest regressions cover changed dates/numbers/negation/units, typo recovery, contradictions, duplicate and uncertain answers, bounded input, concurrency and error parsing.

## Reproduce
From the project root, run npm ci, npm test, npx tsc --noEmit, npm run lint, npm audit, npm run build, npx playwright install chromium, npm run test:browser. If using an existing Chromium installation, set PLAYWRIGHT_CHROMIUM_EXECUTABLE to its path. The smoke runner sets a mock key and local provider URL itself.

## Pending real-world checks
1. Configure a valid server-only Groq key, run locally and test a request with a real model. Deploy and repeat on the public URL using an incognito browser.
2. Verify analyze/review, error messages, exports and import on the actual deployed configuration. Test a bad input and refresh/repeat action.
3. Five distinct developers should use the deployed site unaided. Each should paste a client request, generate, answer the relevant questions, review scope/provenance and copy the complete brief. Time from paste to copy; verify each answered question is removed. Record actual outcomes and issues in USER-TESTING.csv. Target <120 seconds each; do not count an automated test as a participant.
4. Fix issues and retest. Update the report with actual public link, commit and human test results.


## Live test issue triage (17 December 2026)
The team provided a recording of the hospital appointment Android app test. Four visible defects were reproduced: coordinated requirements marked as assumptions because line-wrapped source context was lost, clinician availability categorized as non-functional, a false currency match in a word ending in “rs,” and duplicate payment/notification/app-store questions.

Seven new Vitest regressions cover these issues, including different-actor/action/number rejection, relative deadline extraction, distinct delivery-channel/timing decisions, and live answer synchronization of the canonical gap. The production-browser smoke runner also replays the hospital scenario through the real analyze route with a local mock provider. It confirms the five requirements, corrected categories, exact budget/deadline and single questions for each decision. The original 124 tests remain passing (131 total). Source recovery remains heuristic; no claim of live-model accuracy is made.

**Retest:** start the updated project, open the original hospital request and generate a new brief. Existing saved briefs preserve earlier analysis and are not silently rewritten. Confirm payment using a fictional client answer such as “Use Razorpay,” verify removal of the linked question/gap, refresh, and export. The corrected candidate must still be validated against the real configured provider before deployment.

## Dependency map correction (17 December 2026)
The second recording showed no dependency suggestions because the old graph only rendered when a small set of rules matched. Four additional Vitest regressions verify the five-node/three-edge hospital scenario, standalone nodes, exclusion of assumptions and constraints, and duplicate/cycle prevention. Chromium replay against the mock provider verifies visible standalone nodes, three hospital edges and five nodes, node selection, zoom/pan/reset, 390px mobile no overflow and persistence after refresh. TypeScript, lint and production build also passed. Dependency suggestions are heuristic; registration is independent until the client confirms mandatory authentication. No live model calls were made in the replay.

## Clarification validation correction (19 December 2026)
A team live test with "can you give me portfolio website within 2 days" exposed a genuine validation defect: vague responses (e.g., "yes", "no", "visual style", an amount without currency, or a copied technology-choice list) could be confirmed and inflate readiness. The exported ledger also mislabeled delivery constraints and missed the relative deadline.

The corrected release candidate adds contextual, deterministic checks before confirmation; incomplete responses can be saved for follow-up, but remain unresolved and cannot become supplemental verification evidence. Only explicitly confirmed answers are sent for optional AI reanalysis. Unlinked open client questions also contribute to readiness. The ledger separates technical decisions and project constraints from functional capabilities. Duration-based handover deadlines and currency-qualified budgets are extracted; added requirements receive suggested acceptance criteria, and generic criteria explicitly request further detail.

**Regression results:** 167/167 Vitest tests in 11 files (135 previous + 32 new), TypeScript, ESLint and production build passed locally. Production browser smoke passed with local mock Groq and Chromium, including incomplete-answer rejection, preservation of the open decision, valid-answer confirmation, refresh, export, mobile layout, and the hospital dependency-map replay. These tests do not establish live AI performance or independent user-testing outcomes. No dependencies changed.

**Limitations:** Validation and readiness are conservative heuristics, not full semantic understanding. Even a single yes/no to a binary question must be restated as an explicit decision so the exported evidence is meaningful. Existing saved briefs are not retroactively rewritten; generate a fresh brief to retest the corrected flow. Client-specific terminology, complicated budget ranges and qualified multi-part answers still require human review.
