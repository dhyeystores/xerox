import math


def count_pages_from_range(page_range: str, total_pages: int) -> int:
    if not page_range or not page_range.strip() or page_range.strip().lower() == "all":
        return max(1, total_pages)

    selected = set()
    for part in page_range.split(","):
        part = part.strip()
        if not part:
            continue
        if "-" in part:
            bounds = part.split("-", 1)
            try:
                start = max(1, int(bounds[0].strip()))
                end = min(total_pages, int(bounds[1].strip()))
                if start <= end:
                    selected.update(range(start, end + 1))
            except ValueError:
                continue
        else:
            try:
                p = int(part)
                if 1 <= p <= total_pages:
                    selected.add(p)
            except ValueError:
                continue
    return len(selected) if selected else max(1, total_pages)


def calculate_file_price(file_item: dict, rates: dict) -> float:
    options = file_item.get("options", {})
    raw_pages = max(1, int(file_item.get("page_count") or 1))
    effective_pages = count_pages_from_range(options.get("page_range", "all"), raw_pages)
    pages_per_sheet = max(1, int(options.get("pages_per_sheet") or 1))
    sheet_faces = math.ceil(effective_pages / pages_per_sheet)

    copies = max(1, int(options.get("copies") or 1))
    color = options.get("color", "bw")
    sides = options.get("sides", "single")
    paper = options.get("paper", "A4")

    if color == "color":
        per_page = float(
            rates.get("color_double", 10) if sides == "double" else rates.get("color_single", 10)
        )
    else:
        per_page = float(
            rates.get("bw_double", 1.5) if sides == "double" else rates.get("bw_single", 2)
        )

    paper_mult = float(rates.get("a3_multiplier", 2)) if paper == "A3" else 1.0
    print_cost = sheet_faces * copies * per_page * paper_mult

    addon_cost = 0.0
    if options.get("binding"):
        addon_cost += float(rates.get("binding", 30)) * copies
    if options.get("stapling"):
        addon_cost += float(rates.get("stapling", 5)) * copies

    return round(print_cost + addon_cost, 2)
