window.Pricing = {
  countPagesFromRange(pageRange, totalPages) {
    if (!pageRange || !pageRange.trim() || pageRange.trim().toLowerCase() === "all") {
      return Math.max(1, totalPages);
    }
    const selected = new Set();
    for (const rawPart of pageRange.split(",")) {
      const part = rawPart.trim();
      if (!part) continue;
      if (part.includes("-")) {
        const [a, b] = part.split("-", 2);
        const start = Math.max(1, parseInt(a, 10));
        const end = Math.min(totalPages, parseInt(b, 10));
        if (!Number.isNaN(start) && !Number.isNaN(end) && start <= end) {
          for (let p = start; p <= end; p++) selected.add(p);
        }
      } else {
        const p = parseInt(part, 10);
        if (!Number.isNaN(p) && p >= 1 && p <= totalPages) selected.add(p);
      }
    }
    return selected.size > 0 ? selected.size : Math.max(1, totalPages);
  },

  calculateFilePrice(fileItem, rates) {
    const opts = fileItem.options;
    const rawPages = Math.max(1, Number(fileItem.pageCount) || 1);
    const effectivePages = this.countPagesFromRange(opts.page_range, rawPages);
    const pps = Math.max(1, Number(opts.pages_per_sheet) || 1);
    const sheetFaces = Math.ceil(effectivePages / pps);

    const copies = Math.max(1, Number(opts.copies) || 1);
    const isColor = opts.color === "color";
    const isDouble = opts.sides === "double";

    const perPage = isColor
      ? Number(isDouble ? rates.color_double ?? 10 : rates.color_single ?? 10)
      : Number(isDouble ? rates.bw_double ?? 1.5 : rates.bw_single ?? 2);

    const paperMult = opts.paper === "A3" ? Number(rates.a3_multiplier ?? 2) : 1;
    let total = sheetFaces * copies * perPage * paperMult;

    if (opts.binding) total += Number(rates.binding ?? 30) * copies;
    if (opts.stapling) total += Number(rates.stapling ?? 5) * copies;

    return Math.round(total * 100) / 100;
  },
};
