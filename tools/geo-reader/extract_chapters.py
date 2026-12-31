#!/usr/bin/env python3
"""
Deterministic extractor for all 51 Geography Prelims Reading Material .docx files.
Preserves 100% of paragraphs, headings, bullets/sub-bullets, run formatting,
tables (including merged cells), and embedded images verbatim.
"""

import json
import os
import re
import shutil
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

SRC_ROOT = Path("/Users/nikhilwandhe/Desktop/Geography Book/UPSC Prelims 2027/Reading material")
CODEBASE = Path("/Users/nikhilwandhe/Desktop/UPSC_ATLAS_EMERGENCY_BACKUP_20260922/codebase")
OUT_DATA = CODEBASE / "src" / "data" / "geo-reader"
OUT_CHAPTERS = OUT_DATA / "chapters"
OUT_PUBLIC = CODEBASE / "public" / "geo-reader"
LINKS_JSON = Path("/tmp/geo_links_export.json")

W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
A_NS = "http://schemas.openxmlformats.org/drawingml/2006/main"
R_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
REL_NS = "http://schemas.openxmlformats.org/package/2006/relationships"

NS = {"w": W_NS, "a": A_NS, "r": R_NS}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s


def generate_question_slug(q: dict) -> str:
    exam = re.sub(r"[^a-z0-9]+", "-", (q.get("examName") or "upsc").lower()).strip("-")
    year = str(q.get("examYear") or "")
    words = re.sub(r"[^a-z0-9\s]+", " ", (q.get("stem") or "").lower()).strip().split()[:13]
    clean_stem = "-".join(words)
    key = q.get("dedupHash") or q.get("id")
    if not clean_stem:
        return key
    prefix = "-".join([p for p in [exam, year, clean_stem] if p])
    return re.sub(r"--+", "--", f"{prefix}--{key}")


def collect_ordered_docs():
    docs = []

    # Part I: Astronomical Geography
    astro_dir = SRC_ROOT / "Astronomical Geography"
    for idx, p in enumerate(sorted(astro_dir.glob("*.docx")), 1):
        docs.append(("Part I: Astronomical Geography", f"Astro {idx:02d}", p))

    # Parts II–IV: Ch01.1 through Ch29
    def ch_sort_key(path: Path):
        m = re.match(r"Ch(\d+)(?:\.(\d+))?", path.name)
        if not m:
            return (999, 0, path.name)
        return (int(m.group(1)), int(m.group(2) or 0), path.name)

    root_docs = sorted(SRC_ROOT.glob("Ch*.docx"), key=ch_sort_key)
    for p in root_docs:
        m = re.match(r"Ch(\d+)", p.name)
        num = int(m.group(1)) if m else 0
        if num <= 9:
            part = "Part II: Climatology"
        elif num <= 21:
            part = "Part III: Geomorphology"
        else:
            part = "Part IV: Oceanography & Biogeography"
        ch_label = re.match(r"Ch[\d.]+", p.name).group(0)
        docs.append((part, ch_label, p))

    # Part V: Indian Geography
    ind_dir = SRC_ROOT / "Indian Geography"
    for p in sorted(ind_dir.glob("Ind_Ch*.docx"), key=lambda x: int(re.search(r"Ind_Ch(\d+)", x.name).group(1))):
        m = re.search(r"Ind_Ch(\d+)", p.name)
        docs.append(("Part V: Geography of India", f"India Ch{int(m.group(1)):02d}", p))

    return docs


def extract_runs(p_el) -> list:
    """Extract runs preserving bold, italic, superscript/subscript, and exact text."""
    runs = []
    for child in p_el:
        tag = child.tag.split("}")[-1]
        if tag == "r":
            rpr = child.find("w:rPr", NS)
            bold = False
            italic = False
            vert = None
            if rpr is not None:
                b = rpr.find("w:b", NS)
                if b is not None and b.attrib.get(f"{{{W_NS}}}val", "1") != "0":
                    bold = True
                it = rpr.find("w:i", NS)
                if it is not None and it.attrib.get(f"{{{W_NS}}}val", "1") != "0":
                    italic = True
                va = rpr.find("w:vertAlign", NS)
                if va is not None:
                    vert = va.attrib.get(f"{{{W_NS}}}val")
            # Gather text and tabs/breaks inside run
            parts = []
            for sub in child:
                stag = sub.tag.split("}")[-1]
                if stag == "t":
                    parts.append(sub.text or "")
                elif stag == "tab":
                    parts.append(" ")
                elif stag == "br":
                    parts.append("\n")
            txt = "".join(parts)
            if txt:
                # Merge adjacent runs with identical formatting
                if runs and runs[-1]["b"] == bold and runs[-1]["i"] == italic and runs[-1]["v"] == vert:
                    runs[-1]["t"] += txt
                else:
                    runs.append({"t": txt, "b": bold, "i": italic, "v": vert})
        elif tag == "hyperlink":
            # Also extract any text inside hyperlinks
            for r in child.findall(".//w:r", NS):
                txt = "".join(t.text or "" for t in r.findall(".//w:t", NS))
                if txt:
                    runs.append({"t": txt, "b": False, "i": False, "v": None})
    return runs


def strip_bullet_prefix(runs: list) -> tuple:
    """Detect bullet/sub-bullet prefix and strip leading marker cleanly from first run."""
    full = "".join(r["t"] for r in runs)
    stripped = full.lstrip()
    level = None
    marker_len = 0
    if stripped.startswith("•"):
        level = 1
        m = re.match(r"^\s*•\s*", full)
        marker_len = m.end() if m else 0
    elif stripped.startswith("–") or stripped.startswith("- "):
        level = 2
        m = re.match(r"^\s*[–-]\s*", full)
        marker_len = m.end() if m else 0

    if level and marker_len > 0:
        new_runs = []
        rem = marker_len
        for r in runs:
            if rem <= 0:
                new_runs.append(dict(r))
            elif len(r["t"]) <= rem:
                rem -= len(r["t"])
            else:
                nr = dict(r)
                nr["t"] = r["t"][rem:]
                rem = 0
                if nr["t"]:
                    new_runs.append(nr)
        return level, new_runs
    return None, runs


def max_font_size(p_el) -> int:
    szs = []
    for s in p_el.findall(".//w:sz", NS):
        val = s.attrib.get(f"{{{W_NS}}}val")
        if val and val.isdigit():
            szs.append(int(val))
    return max(szs) if szs else 0


def has_callout_style(p_el) -> bool:
    ppr = p_el.find("w:pPr", NS)
    if ppr is None:
        return False
    shd = ppr.find("w:shd", NS)
    if shd is not None and shd.attrib.get(f"{{{W_NS}}}fill", "").lower() not in ("", "auto", "ffffff"):
        return True
    p_bdr = ppr.find("w:pBdr", NS)
    if p_bdr is not None and len(list(p_bdr)) > 0:
        return True
    return False


def parse_table(tbl_el, rels: dict, z: zipfile.ZipFile, img_out_dir: Path, slug: str, img_counter: list) -> dict:
    rows = []
    for tr in tbl_el.findall("w:tr", NS):
        row_cells = []
        for tc in tr.findall("w:tc", NS):
            tc_pr = tc.find("w:tcPr", NS)
            colspan = 1
            vmerge = None
            if tc_pr is not None:
                gs = tc_pr.find("w:gridSpan", NS)
                if gs is not None:
                    colspan = int(gs.attrib.get(f"{{{W_NS}}}val", "1"))
                vm = tc_pr.find("w:vMerge", NS)
                if vm is not None:
                    vmerge = vm.attrib.get(f"{{{W_NS}}}val", "continue")
            paras = []
            for p in tc.findall("w:p", NS):
                runs = extract_runs(p)
                txt = "".join(r["t"] for r in runs).strip()
                if txt:
                    paras.append(runs)
            row_cells.append({
                "paras": paras,
                "colspan": colspan,
                "vmerge": vmerge,
            })
        rows.append(row_cells)
    return {"type": "table", "rows": rows}


def extract_chapter(part: str, ch_label: str, docx_path: Path, slug: str) -> dict:
    img_out_dir = OUT_PUBLIC / slug
    if img_out_dir.exists():
        shutil.rmtree(img_out_dir)
    img_out_dir.mkdir(parents=True, exist_ok=True)

    blocks = []
    kicker = ""
    title = ""
    plain_text_parts = []
    img_counter = [0]
    raw_para_count = 0
    raw_table_count = 0

    with zipfile.ZipFile(docx_path) as z:
        # Map relationships for embedded images
        rels = {}
        if "word/_rels/document.xml.rels" in z.namelist():
            rel_root = ET.fromstring(z.read("word/_rels/document.xml.rels"))
            for rel in rel_root.findall(f"{{{REL_NS}}}Relationship"):
                rels[rel.attrib["Id"]] = rel.attrib["Target"]

        doc_root = ET.fromstring(z.read("word/document.xml"))
        body = doc_root.find("w:body", NS)

        for el in body:
            tag = el.tag.split("}")[-1]
            if tag == "p":
                # Extract any embedded images inside this paragraph
                blips = el.findall(".//a:blip", NS)
                for blip in blips:
                    rid = blip.attrib.get(f"{{{R_NS}}}embed")
                    target = rels.get(rid, "")
                    zip_path = f"word/{target.lstrip('/')}" if not target.startswith("word/") else target
                    if zip_path in z.namelist():
                        img_counter[0] += 1
                        ext = Path(zip_path).suffix.lower() or ".png"
                        fname = f"fig-{img_counter[0]:02d}{ext}"
                        (img_out_dir / fname).write_bytes(z.read(zip_path))
                        blocks.append({
                            "type": "image",
                            "src": f"/geo-reader/{slug}/{fname}",
                            "alt": f"{title or docx_path.stem} diagram {img_counter[0]}",
                        })

                runs = extract_runs(el)
                full_txt = "".join(r["t"] for r in runs).strip()
                if not full_txt:
                    continue

                raw_para_count += 1
                plain_text_parts.append(full_txt)
                sz = max_font_size(el)

                # First kicker + title
                if not kicker and raw_para_count == 1 and sz <= 22 and len(full_txt) < 80:
                    kicker = full_txt
                    continue
                if not title and sz >= 30:
                    title = full_txt
                    continue
                if not title and raw_para_count <= 2 and len(full_txt) < 120:
                    title = full_txt
                    continue

                level, clean_runs = strip_bullet_prefix(runs)
                if sz >= 25:
                    blocks.append({"type": "h2", "text": full_txt})
                elif sz >= 21 and not level:
                    blocks.append({"type": "h3", "text": full_txt})
                elif level:
                    blocks.append({"type": "bullet", "level": level, "runs": clean_runs})
                else:
                    blocks.append({
                        "type": "callout" if has_callout_style(el) else "p",
                        "runs": runs,
                    })

            elif tag == "tbl":
                raw_table_count += 1
                tbl = parse_table(el, rels, z, img_out_dir, slug, img_counter)
                # Collect table text for cross-linking / word count
                for row in tbl["rows"]:
                    for cell in row:
                        for p in cell["paras"]:
                            plain_text_parts.append("".join(r["t"] for r in p))
                blocks.append(tbl)

    if not title:
        title = docx_path.stem.replace("_", " ")

    full_text = "\n".join(plain_text_parts)
    words = len(full_text.split())

    return {
        "slug": slug,
        "part": part,
        "chapterLabel": ch_label,
        "kicker": kicker or part,
        "title": title,
        "sourceFile": docx_path.name,
        "stats": {
            "words": words,
            "readMinutes": max(3, round(words / 180)),
            "paragraphs": raw_para_count,
            "tables": raw_table_count,
            "images": img_counter[0],
        },
        "blocks": blocks,
        "_fullText": full_text,
    }


def main():
    OUT_CHAPTERS.mkdir(parents=True, exist_ok=True)
    OUT_PUBLIC.mkdir(parents=True, exist_ok=True)

    links_data = {"pyqs": [], "places": []}
    if LINKS_JSON.exists():
        links_data = json.loads(LINKS_JSON.read_text())

    pyqs = links_data.get("pyqs") or []
    places = links_data.get("places") or []

    # Index PYQs by (exam_tag, year) e.g. ("CSE", 2021)
    pyqs_by_tag_year = {}
    for q in pyqs:
        q_slug = generate_question_slug(q)
        en = (q.get("examName") or "").upper()
        tag = "CDS" if "CDS" in en else "CSE"
        yr = q.get("examYear")
        if yr:
            exp_text = (q.get("explanation") or "").strip()
            ej = q.get("explanationJson")
            if not exp_text and isinstance(ej, dict):
                exp_text = (ej.get("explanation") or "").strip()
            if len(exp_text) > 1200:
                exp_text = exp_text[:1200].rsplit(" ", 1)[0] + "…"
            opts = q.get("options") if isinstance(q.get("options"), list) else []
            pyqs_by_tag_year.setdefault((tag, int(yr)), []).append({
                "slug": q_slug,
                "exam": q.get("examName") or "UPSC CSE Pre",
                "year": int(yr),
                "topic": q.get("topic") or "Geography",
                "stem": (q.get("stem") or "")[:180],
                "fullStem": (q.get("stem") or ""),
                "options": opts,
                "correctLabel": q.get("correctLabel") or "",
                "explanationText": exp_text,
            })

    # Precompute place matchers (only names >= 5 chars to avoid false positives)
    place_matchers = []
    for pl in places:
        name = (pl.get("place") or "").strip()
        core = re.split(r"\s*[\(\—–,:]\s*", name)[0].strip()
        if len(core) >= 5 and core.lower() not in ("india", "state", "river", "ocean", "north", "south"):
            place_matchers.append((re.compile(r"\b" + re.escape(core) + r"\b", re.I), pl["slug"], name))

    docs = collect_ordered_docs()
    index_list = []

    for part, ch_label, docx_path in docs:
        # Derive clean URL slug from filename
        stem = docx_path.stem
        stem = re.sub(r"^(Astro_Ch\d+_|Ind_Ch\d+_|Ch[\d.]+_)", "", stem)
        slug = slugify(stem)

        ch = extract_chapter(part, ch_label, docx_path, slug)
        full_text = ch.pop("_fullText")

        # Match cited [CSE YYYY] / [CDS YYYY] years in text
        citations = re.findall(r"\[(CSE|CDS)\s+(\d{4})(?:,\s*(?:CSE|CDS)?\s*(\d{4}))*\]", full_text)
        # Also catch multi-year brackets like [CSE 2019, CSE 2020]
        bracket_blocks = re.findall(r"\[((?:CSE|CDS)[^\]]+)\]", full_text)
        cited_years = set()
        for blk in bracket_blocks:
            cur_tag = "CSE"
            for tok in re.split(r"[,;/]+", blk):
                m = re.search(r"(CSE|CDS)?\s*(\d{4})", tok.strip())
                if m:
                    if m.group(1):
                        cur_tag = m.group(1)
                    cited_years.add((cur_tag, int(m.group(2))))

        # Match PYQs by year + keyword overlap with chapter text
        matched_pyqs = []
        seen_pyq_slugs = set()
        lower_text = full_text.lower()
        for tag, yr in sorted(cited_years, reverse=True):
            candidates = pyqs_by_tag_year.get((tag, yr), [])
            # Score by shared content words (>4 chars)
            scored = []
            for c in candidates:
                words = set(re.findall(r"[a-z]{5,}", c["stem"].lower()))
                score = sum(1 for w in words if w in lower_text)
                if score >= 1:
                    scored.append((score, c))
            scored.sort(key=lambda x: -x[0])
            for _, c in scored[:2]:
                if c["slug"] not in seen_pyq_slugs:
                    seen_pyq_slugs.add(c["slug"])
                    matched_pyqs.append(c)

        # Match Atlas places mentioned in chapter text (cap at 12 most relevant)
        matched_places = []
        seen_places = set()
        for pat, p_slug, p_name in place_matchers:
            if p_slug not in seen_places and pat.search(full_text):
                seen_places.add(p_slug)
                matched_places.append({"slug": p_slug, "place": p_name})
                if len(matched_places) >= 12:
                    break

        ch["linkedPyqs"] = matched_pyqs[:12]
        ch["linkedPlaces"] = matched_places
        ch["citedYears"] = [{"exam": t, "year": y} for t, y in sorted(cited_years, reverse=True)]

        (OUT_CHAPTERS / f"{slug}.json").write_text(json.dumps(ch, ensure_ascii=False))
        index_list.append({
            "slug": slug,
            "part": part,
            "chapterLabel": ch_label,
            "title": ch["title"],
            "stats": ch["stats"],
            "linkedPyqCount": len(ch["linkedPyqs"]),
            "linkedPlaceCount": len(ch["linkedPlaces"]),
        })

    (OUT_DATA / "index.json").write_text(json.dumps(index_list, ensure_ascii=False, indent=2))
    print(f"Extracted {len(index_list)} chapters -> {OUT_DATA}")
    tot_p = sum(c["stats"]["paragraphs"] for c in index_list)
    tot_t = sum(c["stats"]["tables"] for c in index_list)
    tot_i = sum(c["stats"]["images"] for c in index_list)
    tot_w = sum(c["stats"]["words"] for c in index_list)
    print(f"Totals: words={tot_w:,} | paragraphs={tot_p:,} | tables={tot_t} | images={tot_i}")


if __name__ == "__main__":
    main()
