import { VerifiedProjectBrief } from "./schemas";

export type BriefSectionKey =
  | "confirmed"
  | "unclear"
  | "missing"
  | "deliverables"
  | "questions";

/**
 * Formats a single section of the project brief as clean Markdown
 * for one-click copying (preserving any user edits or checklist state).
 */
export function formatSectionAsMarkdown(
  brief: VerifiedProjectBrief,
  section: BriefSectionKey
): string {
  switch (section) {
    case "confirmed": {
      const lines = ["## Confirmed Requirements"];
      if (brief.confirmedRequirements.length === 0) {
        lines.push("- No quote-verified confirmed requirements found.");
      } else {
        for (const req of brief.confirmedRequirements) {
          lines.push(`- **[${req.category}]** ${req.requirement}`);
          lines.push(`  - Evidence: "${req.evidenceQuote}"`);
          if (req.evidenceSource === "client_clarification") {
            lines.push(`  - Added by you · Client clarification${req.clarificationQuestion ? ": " + req.clarificationQuestion : ""}`);
          }
          if (req.userSuggestedWording !== undefined) {
            lines.push(
              `  - User-suggested wording (not source-verified): ${req.userSuggestedWording}`
            );
          }
          if (req.scopeClarification) {
            lines.push(`  - Scope detail to confirm: ${req.scopeClarification}`);
          }
        }
      }

      if (brief.flaggedAssumptions.length > 0) {
        lines.push("");
        lines.push("### Flagged Assumptions & Unverified Claims");
        for (const item of brief.flaggedAssumptions) {
          lines.push(`- **[${item.category}]** ${item.claim}`);
          lines.push(`  - Verification Note: ${item.reason}`);
          if (item.claimedQuote) {
            lines.push(`  - Unverified Quote: "${item.claimedQuote}"`);
          }
        }
      }
      return lines.join("\n");
    }

    case "unclear": {
      const lines = ["## Unclear Wording"];
      if (brief.unclearWording.length === 0) {
        lines.push("- No ambiguous wording detected.");
      } else {
        for (const item of brief.unclearWording) {
          lines.push(`- **"${item.phrase}"**`);
          lines.push(`  - Issue: ${item.issue}`);
          lines.push(`  - Clarification Needed: ${item.clarificationNeeded}`);
          if (item.userSuggestedClarification !== undefined) {
            lines.push(
              `  - User-suggested clarification: ${item.userSuggestedClarification}`
            );
          }
        }
      }
      return lines.join("\n");
    }

    case "missing": {
      const lines = ["## Missing Information & Decisions"];
      if (brief.missingInformation.length === 0) {
        lines.push("- No missing project decisions detected.");
      } else {
        for (const item of brief.missingInformation) {
          lines.push(`- **[${item.priority.toUpperCase()}] ${item.topic}**`);
          lines.push(`  - Why It Matters: ${item.whyItMatters}`);
          lines.push(`  - Suggested Decision: ${item.suggestedDecision}`);
          if (item.userSuggestedDecision !== undefined) {
            lines.push(
              `  - User-suggested decision: ${item.userSuggestedDecision}`
            );
          }
        }
      }
      return lines.join("\n");
    }

    case "deliverables": {
      const lines = ["## Deliverables Checklist"];
      if (brief.deliverables.length === 0) {
        lines.push("- No deliverables listed.");
      } else {
        for (const item of brief.deliverables) {
          const box = item.completed ? "[x]" : "[ ]";
          const sourceLabel =
            item.source === "explicit_request"
              ? "Client-requested"
              : "AI suggestion — confirm scope";
          lines.push(
            `- ${box} **${item.title}** (${sourceLabel}) — ${item.description}`
          );
          if (
            item.userSuggestedTitle !== undefined ||
            item.userSuggestedDescription !== undefined
          ) {
            lines.push(
              `  - User-suggested wording (not source-verified): ${item.userSuggestedTitle ?? item.title} — ${item.userSuggestedDescription ?? item.description}`
            );
          }
          if (item.source === "explicit_request" && item.evidenceQuote) {
            lines.push(
              `  - Source (verified): "${item.evidenceQuote}"`
            );
          }
        }
      }
      const decisions = brief.confirmedRequirements.filter((item) => item.clarificationQuestion);
      if (decisions.length) {
        lines.push("", "### Clarified scope decisions (not completed implementation)");
        for (const item of decisions) lines.push(`- [x] ${item.clarificationQuestion} — ${item.requirement} (Added by you)`);
      }
      return lines.join("\n");
    }

    case "questions": {
      const lines = ["## Questions for Client"];
      if (brief.clientQuestions.length === 0) {
        lines.push("- No follow-up questions generated.");
      } else {
        brief.clientQuestions.forEach((item, index) => {
          lines.push(
            `${index + 1}. **[${item.priority.toUpperCase()} | ${item.category}]** ${item.question}`
          );
          lines.push(`   - Rationale: ${item.rationale}`);
          if (item.userSuggestedQuestion !== undefined) {
            lines.push(`   - User-suggested question: ${item.userSuggestedQuestion}`);
          }
        });
      }
      return lines.join("\n");
    }
  }
}

/**
 * Formats the complete project brief (summary + all 5 verified sections)
 * into clean Markdown for clipboard export.
 */
export function formatCompleteBriefAsMarkdown(brief: VerifiedProjectBrief): string {
  const sections: BriefSectionKey[] = [
    "confirmed",
    "unclear",
    "missing",
    "deliverables",
    "questions",
  ];

  const header = [
    `# ${brief.projectTitle}`,
    "",
    brief.projectSummary,
    "",
    `> Verification: ${brief.confirmedRequirements.length} quote-verified requirements, ${brief.flaggedAssumptions.length} flagged assumptions, ${brief.missingInformation.length} missing decisions.`,
  ].join("\n");

  const body = sections
    .map((section) => formatSectionAsMarkdown(brief, section))
    .join("\n\n");

  return `${header}\n\n${body}`;
}
