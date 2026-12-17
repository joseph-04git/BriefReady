import { MAX_REQUEST_LENGTH } from "./schemas";

export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;
const MAX_PDF_PAGES = 100;

const SUPPORTED_EXTENSIONS = new Set(["txt", "md", "pdf", "docx"]);

export function validateImportFile(
  file: Pick<File, "name" | "size">
): string | null {
  const extension = file.name.split(".").pop()?.toLowerCase() ?? "";
  if (!SUPPORTED_EXTENSIONS.has(extension)) {
    return "Choose a TXT, Markdown, PDF, or DOCX file.";
  }
  if (file.size === 0) return "The selected file is empty.";
  if (file.size > MAX_IMPORT_FILE_BYTES) {
    return "Files must be 5 MB or smaller.";
  }
  return null;
}

export function validateImportedText(text: string): string | null {
  if (!text.trim()) return "No readable text was found in the selected document.";
  if (text.length > MAX_REQUEST_LENGTH) {
    return `Extracted text exceeds the ${MAX_REQUEST_LENGTH.toLocaleString()}-character request limit.`;
  }
  return null;
}

export async function extractDocumentText(file: File): Promise<string> {
  const fileError = validateImportFile(file);
  if (fileError) throw new Error(fileError);

  const extension = file.name.split(".").pop()?.toLowerCase();
  let text: string;

  if (extension === "txt" || extension === "md") {
    text = await file.text();
  } else if (extension === "docx") {
    const mammoth = await import("mammoth");
    const result = await mammoth.extractRawText({
      arrayBuffer: await file.arrayBuffer(),
    });
    text = result.value;
    if (result.messages.some((message) => message.type === "error")) {
      throw new Error("The DOCX document could not be read completely.");
    }
  } else if (extension === "pdf") {
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url
    ).toString();

    const loadingTask = pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
    });

    try {
      const document = await loadingTask.promise;
      if (document.numPages > MAX_PDF_PAGES) {
        throw new Error(`PDFs must contain ${MAX_PDF_PAGES} pages or fewer.`);
      }

      const pages: string[] = [];
      for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        pages.push(
          content.items
            .flatMap((item) =>
              "str" in item && typeof item.str === "string" ? [item.str] : []
            )
            .join(" ")
        );
      }
      text = pages.join("\n").trim();
      if (!text) {
        throw new Error(
          "No selectable text was found. Scanned PDFs require OCR, which is not supported."
        );
      }
    } finally {
      await loadingTask.destroy();
    }
  } else {
    throw new Error("Choose a TXT, Markdown, PDF, or DOCX file.");
  }

  const textError = validateImportedText(text);
  if (textError) throw new Error(textError);
  return text;
}
