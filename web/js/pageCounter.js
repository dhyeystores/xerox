window.PageCounter = {
  async countPages(file, ext) {
    if (ext === "jpg" || ext === "jpeg" || ext === "png") {
      return { pageCount: 1, source: "exact", pagesKnown: true };
    }

    if (ext === "pdf") {
      if (!window.pdfjsLib) {
        throw new Error("PDF engine failed to load. Please refresh the page.");
      }
      const buffer = await file.arrayBuffer();
      try {
        const loadingTask = window.pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        const pdf = await loadingTask.promise;
        return { pageCount: pdf.numPages, source: "exact", pagesKnown: true };
      } catch (err) {
        if (err && err.name === "PasswordException") {
          throw new Error(
            "This PDF is password-protected. Please remove the password and upload an unlocked file."
          );
        }
        throw new Error("Could not read this PDF file. It may be corrupted.");
      }
    }

    if ((ext === "docx" || ext === "pptx" || ext === "xlsx") && window.fflate) {
      try {
        const buffer = await file.arrayBuffer();
        const entries = window.fflate.unzipSync(new Uint8Array(buffer), {
          filter: (f) => f.name === "docProps/app.xml",
        });
        const appXmlBytes = entries["docProps/app.xml"];
        if (appXmlBytes) {
          const xml = new TextDecoder().decode(appXmlBytes);
          const match = xml.match(/<(?:Pages|Slides)>(\d+)<\/(?:Pages|Slides)>/i);
          if (match) {
            const count = parseInt(match[1], 10);
            if (count > 0) {
              return { pageCount: count, source: "metadata", pagesKnown: true };
            }
          }
        }
      } catch {
        // Fall back to manual if zip/metadata is missing or unreadable
      }
    }

    return { pageCount: 1, source: "manual", pagesKnown: false };
  },
};
