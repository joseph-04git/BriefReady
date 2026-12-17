import { describe, expect, it } from "vitest";
import {
  extractDocumentText,
  MAX_IMPORT_FILE_BYTES,
  validateImportedText,
  validateImportFile,
} from "../document-import";
import { MAX_REQUEST_LENGTH } from "../schemas";

describe("document import validation", () => {
  it("accepts supported document formats and rejects unsupported or oversized files", () => {
    expect(validateImportFile({ name: "brief.PDF", size: 100 })).toBeNull();
    expect(validateImportFile({ name: "brief.docx", size: 100 })).toBeNull();
    expect(validateImportFile({ name: "brief.exe", size: 100 })).toContain(
      "TXT, Markdown, PDF, or DOCX"
    );
    expect(
      validateImportFile({
        name: "brief.txt",
        size: MAX_IMPORT_FILE_BYTES + 1,
      })
    ).toContain("5 MB");
  });

  it("rejects empty and over-limit extracted text", () => {
    expect(validateImportedText(" \n ")).toContain("No readable text");
    expect(validateImportedText("x".repeat(MAX_REQUEST_LENGTH + 1))).toContain(
      "character request limit"
    );
    expect(validateImportedText("Valid source text")).toBeNull();
  });

  it("extracts plain text and rejects a corrupt DOCX instead of returning empty content", async () => {
    const textFile = new File(
      ["Client request text."],
      "request.txt",
      { type: "text/plain" }
    );
    await expect(extractDocumentText(textFile)).resolves.toBe(
      "Client request text."
    );

    const corruptDocx = new File(["not a zip archive"], "corrupt.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractDocumentText(corruptDocx)).rejects.toThrow();
  });
});
