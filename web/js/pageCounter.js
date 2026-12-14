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

    // Phase 1 fallback for Office / txt: manual page count (Phase 2 adds docProps/app.xml parsing)
    return { pageCount: 1, source: "manual", pagesKnown: false };
  },
};
