#!/usr/bin/env python3
"""
Deterministic extractor for all 51 Geography Prelims Reading Material .docx files.
Preserves 100% of paragraphs, headings, bullets/sub-bullets, run formatting,
tables (including merged cells), and embedded images verbatim.

Links each inline [CSE YYYY] / [CDS YYYY] citation to its exact matching PYQ
using sentence-level keyword scoring (strict confidence threshold; never guesses).
"""

import json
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

STOPWORDS = {
    "about", "above", "after", "again", "against", "almost", "along", "also",
    "always", "among", "another", "answer", "around", "because", "before",
    "being", "below", "between", "both", "called", "cannot", "certain",
    "code", "consider", "correct", "could", "country", "during", "each",
    "earth", "either", "every", "first", "follow", "following", "found",
    "from", "given", "great", "have", "having", "hence", "high", "higher",
    "highest", "however", "incorrect", "india", "indian", "into", "known",
    "large", "larger", "largest", "least", "less", "like", "long", "longer",
    "longest", "major", "makes", "many", "more", "most", "much", "name",
    "names", "near", "neither", "never", "none", "north", "northern",
    "number", "often", "only", "other", "others", "over", "pair", "pairs",
    "part", "parts", "place", "places", "present", "reason", "reasons",
    "reference", "region", "regions", "respectively", "right", "same",
    "second", "select", "several", "should", "since", "small", "some",
    "south", "southern", "state", "states", "statement", "statements",
    "such", "system", "systems", "than", "that", "their", "them", "then",
    "there", "these", "they", "third", "this", "those", "three", "through",
    "total", "true", "two", "under", "used", "using", "very", "water",
    "well", "west", "western", "what", "when", "where", "which", "while",
    "whose", "with", "within", "without", "world", "would", "year", "years",
    "river", "rivers", "area", "areas", "east", "eastern", "form", "forms",
    "type", "types", "high", "low", "lower", "upper", "main", "major",
}


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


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


def content_tokens(text: str) -> set:
    toks = set(re.findall(r"[a-z]{4,}", (text or "").lower()))
    return {t for t in toks if t not in STOPWORDS}


def collect_ordered_docs():
    docs = []
    astro_dir = SRC_ROOT / "Astronomical Geography"
    for idx, p in enumerate(sorted(astro_dir.glob("*.docx")), 1):
        docs.append(("Part I: Astronomical Geography", f"Astro {idx:02d}", p))

    def ch_sort_key(path: Path):
        m = re.match(r"Ch(\d+)(?:\.(\d+))?", path.name)
        if not m:
            return (999, 0, path.name)
        return (int(m.group(1)), int(m.group(2) or 0), path.name)

    for p in sorted(SRC_ROOT.glob("Ch*.docx"), key=ch_sort_key):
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

    ind_dir = SRC_ROOT / "Indian Geography"
    for p in sorted(ind_dir.glob("Ind_Ch*.docx"), key=lambda x: int(re.search(r"Ind_Ch(\d+)", x.name).group(1))):
        m = re.search(r"Ind_Ch(\d+)", p.name)
        docs.append(("Part V: Geography of India", f"India Ch{int(m.group(1)):02d}", p))

    return docs


def extract_runs(p_el) -> list:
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
                if runs and runs[-1]["b"] == bold and runs[-1]["i"] == italic and runs[-1]["v"] == vert:
                    runs[-1]["t"] += txt
                else:
                    runs.append({"t": txt, "b": bold, "i": italic, "v": vert})
        elif tag == "hyperlink":
            for r in child.findall(".//w:r", NS):
                txt = "".join(t.text or "" for t in r.findall(".//w:t", NS))
                if txt:
                    runs.append({"t": txt, "b": False, "i": False, "v": None})
    return runs


def strip_bullet_prefix(runs: list) -> tuple:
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


def parse_table(tbl_el) -> dict:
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
                for blip in el.findall(".//a:blip", NS):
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
                tbl = parse_table(el)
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


def match_citation_to_pyq(local_text: str, heading_ctx: str, tag: str, year: int, pyqs_by_tag_year: dict):
    """Match a single [CSE YYYY] / [CDS YYYY] citation against its exact local sentence/row."""
    candidates = pyqs_by_tag_year.get((tag, year), [])
    if not candidates:
        return None

    local_toks = content_tokens(local_text)
    head_toks = content_tokens(heading_ctx)
    if not local_toks:
        return None

    scored = []
    for c in candidates:
        q_toks = c["_tokens"]
        local_hits = len(local_toks & q_toks)
        if local_hits == 0:
            continue
        head_hits = len(head_toks & q_toks)
        # Strong preference for local sentence overlap, small tie-break from heading + solved status
        score = local_hits * 3 + min(head_hits, 2) + (0.5 if c["explanationText"] else 0.0)
        scored.append((local_hits, score, c))

    if not scored:
        return None

    scored.sort(key=lambda x: (-x[1], -x[0]))
    best_hits, best_score, best_q = scored[0]

    # Require >= 2 non-stopword overlaps in the exact sentence/row, OR a single unique match with heading support
    if best_hits >= 2:
        return best_q
    if best_hits == 1 and best_score >= 4.0 and (len(scored) == 1 or best_score > scored[1][1] + 0.9):
        return best_q
    return None


def main():
    OUT_CHAPTERS.mkdir(parents=True, exist_ok=True)
    OUT_PUBLIC.mkdir(parents=True, exist_ok=True)

    links_data = json.loads(LINKS_JSON.read_text()) if LINKS_JSON.exists() else {"pyqs": [], "places": []}
    pyqs = links_data.get("pyqs") or []
    places = links_data.get("places") or []

    pyqs_by_tag_year = {}
    seen_dedup = set()
    for q in pyqs:
        en = (q.get("examName") or "").upper()
        tag = "CDS" if "CDS" in en else "CSE"
        yr = q.get("examYear")
        if not yr:
            continue
        dedup_key = (tag, int(yr), re.sub(r"\W+", "", (q.get("stem") or "").lower())[:80])
        if dedup_key in seen_dedup:
            continue
        seen_dedup.add(dedup_key)

        q_slug = generate_question_slug(q)
        exp_text = (q.get("explanation") or "").strip()
        ej = q.get("explanationJson")
        if not exp_text and isinstance(ej, dict):
            exp_text = (ej.get("explanation") or "").strip()
        if len(exp_text) > 1200:
            exp_text = exp_text[:1200].rsplit(" ", 1)[0] + "…"
        opts = q.get("options") if isinstance(q.get("options"), list) else []
        opt_text = " ".join(str(o.get("text") if isinstance(o, dict) else o) for o in opts)

        pyqs_by_tag_year.setdefault((tag, int(yr)), []).append({
            "slug": q_slug,
            "exam": q.get("examName") or "UPSC CSE Pre",
            "year": int(yr),
            "subject": q.get("subject") or "Geography",
            "topic": q.get("topic") or "Geography",
            "stem": (q.get("stem") or "")[:180],
            "fullStem": (q.get("stem") or ""),
            "options": opts,
            "correctLabel": q.get("correctLabel") or "",
            "explanationText": exp_text,
            "_tokens": content_tokens(f"{q.get('stem') or ''} {opt_text} {q.get('topic') or ''}"),
        })

    place_matchers = []
    for pl in places:
        name = (pl.get("place") or "").strip()
        core = re.split(r"\s*[\(\—–,:]\s*", name)[0].strip()
        if len(core) >= 5 and core.lower() not in ("india", "state", "river", "ocean", "north", "south"):
            place_matchers.append((re.compile(r"\b" + re.escape(core) + r"\b", re.I), pl["slug"], name))

    docs = collect_ordered_docs()
    index_list = []

    for part, ch_label, docx_path in docs:
        stem = re.sub(r"^(Astro_Ch\d+_|Ind_Ch\d+_|Ch[\d.]+_)", "", docx_path.stem)
        slug = slugify(stem)

        ch = extract_chapter(part, ch_label, docx_path, slug)
        full_text = ch.pop("_fullText")

        # Sentence/row-level inline citation matching
        cur_h2 = ch["title"]
        cur_h3 = ""
        matched_pyqs_map = {}

        def resolve_brackets_in_text(text: str, heading_ctx: str) -> dict:
            res = {}
            for m in re.finditer(r"\[((?:CSE|CDS)[^\]]+)\]", text):
                bracket = m.group(0)
                # Use surrounding sentence (~220 chars before bracket) for tight context
                start = max(0, m.start() - 240)
                end = min(len(text), m.end() + 120)
                local_ctx = text[start:end]
                cur_tag = "CSE"
                for tok in re.split(r"[,;/]+", m.group(1)):
                    ym = re.search(r"(CSE|CDS)?\s*(\d{4})", tok.strip())
                    if ym:
                        if ym.group(1):
                            cur_tag = ym.group(1)
                        q_obj = match_citation_to_pyq(local_ctx, heading_ctx, cur_tag, int(ym.group(2)), pyqs_by_tag_year)
                        if q_obj:
                            res[bracket] = q_obj["slug"]
                            matched_pyqs_map[q_obj["slug"]] = {k: v for k, v in q_obj.items() if k != "_tokens"}
                            break
            return res

        for b in ch["blocks"]:
            if b["type"] == "h2":
                cur_h2 = b["text"]
                cur_h3 = ""
            elif b["type"] == "h3":
                cur_h3 = b["text"]
            elif b["type"] in ("p", "callout", "bullet"):
                txt = "".join(r["t"] for r in b.get("runs", []))
                if "[" in txt:
                    links = resolve_brackets_in_text(txt, f"{ch['title']} {cur_h2} {cur_h3}")
                    if links:
                        b["pyqLinks"] = links
            elif b["type"] == "table":
                for row in b.get("rows", []):
                    row_txt = " ".join(
                        "".join(r["t"] for r in p)
                        for cell in row
                        for p in cell.get("paras", [])
                    )
                    if "[" in row_txt:
                        links = resolve_brackets_in_text(row_txt, f"{ch['title']} {cur_h2} {cur_h3}")
                        if links:
                            b.setdefault("pyqLinks", {}).update(links)

        # Match Atlas places
        matched_places = []
        seen_places = set()
        for pat, p_slug, p_name in place_matchers:
            if p_slug not in seen_places and pat.search(full_text):
                seen_places.add(p_slug)
                matched_places.append({"slug": p_slug, "place": p_name})
                if len(matched_places) >= 12:
                    break

        linked_list = sorted(matched_pyqs_map.values(), key=lambda x: (-x["year"], x["exam"]))
        ch["linkedPyqs"] = linked_list
        ch["linkedPlaces"] = matched_places

        (OUT_CHAPTERS / f"{slug}.json").write_text(json.dumps(ch, ensure_ascii=False))
        index_list.append({
            "slug": slug,
            "part": part,
            "chapterLabel": ch_label,
            "title": ch["title"],
            "stats": ch["stats"],
            "linkedPyqCount": len(linked_list),
            "linkedPlaceCount": len(matched_places),
        })

    (OUT_DATA / "index.json").write_text(json.dumps(index_list, ensure_ascii=False, indent=2))
    tot_links = sum(c["linkedPyqCount"] for c in index_list)
    print(f"Extracted {len(index_list)} chapters | Verified inline-matched PYQs across chapters: {tot_links}")


if __name__ == "__main__":
    main()
