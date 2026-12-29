#!/usr/bin/env python3
"""Generate crisp, photocopy-safe monochrome inline SVG maps for UPSC Geography PYQs.

Uses real India state/outline GeoJSON (src/lib/india-geojson.json) and Natural Earth
world country polygons (/tmp/world_countries.geojson) to render zoomed regional maps
with rivers, peaks, lakes, passes, seas, corridors, and highlighted states/countries.
Output: maps/geo_svg_maps.json keyed by question ID.
"""

import html
import json
import math
from pathlib import Path
from typing import Dict, List, Optional, Tuple

REPO_DIR = Path(__file__).resolve().parent.parent
INDIA_GEO = REPO_DIR.parent.parent / "src" / "lib" / "india-geojson.json"
WORLD_GEO = Path("/tmp/world_countries.geojson")
OUT_JSON = REPO_DIR / "maps" / "geo_svg_maps.json"

W, H = 260.0, 146.0
PAD = 6.0


def load_geometries():
    ind_raw = json.load(open(INDIA_GEO, encoding="utf-8"))
    india_feats = ind_raw["india"]["features"]
    world_feats = json.load(open(WORLD_GEO, encoding="utf-8"))["features"]
    return india_feats, world_feats


def make_projector(bbox: Tuple[float, float, float, float]):
    lon0, lat0, lon1, lat1 = bbox
    lat_mid = 0.5 * (lat0 + lat1)
    cos_m = max(0.25, math.cos(math.radians(lat_mid)))
    span_x = (lon1 - lon0) * cos_m
    span_y = lat1 - lat0
    avail_w = W - 2 * PAD
    avail_h = H - 2 * PAD
    scale = min(avail_w / max(span_x, 1e-6), avail_h / max(span_y, 1e-6))
    used_w = span_x * scale
    used_h = span_y * scale
    ox = (W - used_w) / 2.0
    oy = (H - used_h) / 2.0

    def proj(lon: float, lat: float) -> Tuple[float, float]:
        x = ox + (lon - lon0) * cos_m * scale
        y = oy + (lat1 - lat) * scale
        return x, y

    return proj


def ring_to_path(ring: List[List[float]], proj, min_step: float = 0.8) -> str:
    pts: List[Tuple[float, float]] = []
    for lon, lat in ring:
        x, y = proj(lon, lat)
        if not pts or abs(x - pts[-1][0]) >= min_step or abs(y - pts[-1][1]) >= min_step:
            pts.append((x, y))
    if len(pts) < 3:
        return ""
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    if max(xs) < -20 or min(xs) > W + 20 or max(ys) < -20 or min(ys) > H + 20:
        return ""
    if (max(xs) - min(xs)) < 1.2 and (max(ys) - min(ys)) < 1.2:
        return ""
    cmds = [f"M{pts[0][0]:.1f},{pts[0][1]:.1f}"]
    for x, y in pts[1:]:
        cmds.append(f"L{x:.1f},{y:.1f}")
    cmds.append("Z")
    return "".join(cmds)


def geom_to_path(geom: dict, proj) -> str:
    gtype = geom.get("type")
    coords = geom.get("coordinates") or []
    parts = []
    if gtype == "Polygon":
        for ring in coords:
            p = ring_to_path(ring, proj)
            if p:
                parts.append(p)
    elif gtype == "MultiPolygon":
        for poly in coords:
            for ring in poly:
                p = ring_to_path(ring, proj)
                if p:
                    parts.append(p)
    return "".join(parts)


def render_svg_map(spec: dict, india_feats: list, world_feats: list) -> str:
    scope = spec.get("scope", "india")
    bbox = spec["bbox"]
    proj = make_projector(bbox)
    hi_set = {s.lower() for s in spec.get("highlight", [])}
    feats = india_feats if scope == "india" else world_feats
    name_key = "n" if scope == "india" else "name"

    bg_paths = []
    hi_paths = []
    for f in feats:
        nm = str((f.get("properties") or {}).get(name_key) or "").strip()
        d = geom_to_path(f.get("geometry") or {}, proj)
        if not d:
            continue
        if nm.lower() in hi_set:
            hi_paths.append(f'<path d="{d}" fill="#d4d4cf" stroke="#111111" stroke-width="0.75"/>')
        else:
            bg_paths.append(f'<path d="{d}" fill="#f1f1ed" stroke="#8a8a85" stroke-width="0.45"/>')

    line_els = []
    for ln in spec.get("lines", []):
        pts = [proj(lon, lat) for lon, lat in ln["coords"]]
        pstr = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
        dash = ' stroke-dasharray="3,2"' if ln.get("dashed") else ""
        sw = ln.get("width", 1.15)
        col = ln.get("color", "#111111")
        line_els.append(f'<polyline points="{pstr}" fill="none" stroke="{col}" stroke-width="{sw}"{dash} stroke-linecap="round" stroke-linejoin="round"/>')
        if ln.get("label"):
            lx, ly = proj(*ln.get("label_pos", ln["coords"][len(ln["coords"]) // 2]))
            anc = ln.get("anchor", "middle")
            line_els.append(
                f'<text x="{lx:.1f}" y="{ly:.1f}" text-anchor="{anc}" font-family="Helvetica,Arial,sans-serif" '
                f'font-size="6.2" font-weight="700" fill="#111111" stroke="#ffffff" stroke-width="2.2" paint-order="stroke">{html.escape(ln["label"])}</text>'
            )

    reg_els = []
    for rl in spec.get("region_labels", []):
        rx, ry = proj(rl["lon"], rl["lat"])
        reg_els.append(
            f'<text x="{rx:.1f}" y="{ry:.1f}" text-anchor="middle" font-family="Georgia,serif" '
            f'font-size="6.2" font-style="italic" fill="#444444" stroke="#ffffff" stroke-width="2" paint-order="stroke">{html.escape(rl["text"])}</text>'
        )

    pt_els = []
    for pt in spec.get("points", []):
        px, py = proj(pt["lon"], pt["lat"])
        kind = pt.get("kind", "dot")
        if kind == "peak":
            pt_els.append(f'<polygon points="{px:.1f},{py-3.2:.1f} {px-2.8:.1f},{py+2.0:.1f} {px+2.8:.1f},{py+2.0:.1f}" fill="#111111" stroke="#ffffff" stroke-width="0.6"/>')
        elif kind == "water":
            pt_els.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="2.4" fill="#ffffff" stroke="#111111" stroke-width="1.1"/>')
        elif kind == "star":
            pt_els.append(f'<rect x="{px-2.1:.1f}" y="{py-2.1:.1f}" width="4.2" height="4.2" transform="rotate(45 {px:.1f} {py:.1f})" fill="#111111" stroke="#ffffff" stroke-width="0.6"/>')
        else:
            pt_els.append(f'<circle cx="{px:.1f}" cy="{py:.1f}" r="2.2" fill="#111111" stroke="#ffffff" stroke-width="0.7"/>')
        if pt.get("label"):
            dx = pt.get("dx", 4.0)
            dy = pt.get("dy", 2.0)
            anc = pt.get("anchor", "start" if dx >= 0 else "end")
            pt_els.append(
                f'<text x="{px+dx:.1f}" y="{py+dy:.1f}" text-anchor="{anc}" font-family="Helvetica,Arial,sans-serif" '
                f'font-size="6.1" font-weight="600" fill="#111111" stroke="#ffffff" stroke-width="2.2" paint-order="stroke">{html.escape(pt["label"])}</text>'
            )

    cid = html.escape(spec["id"])
    svg = (
        f'<svg viewBox="0 0 {W:.0f} {H:.0f}" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;display:block;background:#ffffff;">'
        f'<defs><clipPath id="clip-{cid}"><rect x="0" y="0" width="{W:.0f}" height="{H:.0f}"/></clipPath></defs>'
        f'<g clip-path="url(#clip-{cid})">'
        + "".join(bg_paths)
        + "".join(hi_paths)
        + "".join(line_els)
        + "".join(reg_els)
        + "".join(pt_els)
        + "</g></svg>"
    )
    return svg


MAP_SPECS = [
    # --- INDIA MAPS ---
    {
        "id": "cmuzo3yhv000lclxrn4879fto",
        "title": "Indo-Gangetic Divide: Sutlej, Yamuna & Ghaggar",
        "scope": "india",
        "bbox": (71.0, 26.5, 81.5, 33.5),
        "highlight": ["Punjab", "Haryana"],
        "lines": [
            {"coords": [(79.0, 31.2), (76.8, 31.0), (75.5, 31.1), (74.5, 30.8), (72.5, 29.8)], "label": "Sutlej", "label_pos": (74.8, 31.4)},
            {"coords": [(78.4, 31.0), (77.6, 30.3), (77.2, 28.6), (78.0, 27.2)], "label": "Yamuna", "label_pos": (78.2, 28.8), "anchor": "start"},
            {"coords": [(77.1, 30.7), (76.2, 30.1), (74.8, 29.5), (73.0, 29.1)], "dashed": True, "label": "Ghaggar (Paleo)", "label_pos": (75.2, 29.2)},
        ],
        "points": [
            {"lon": 77.2, "lat": 28.6, "label": "Delhi", "dx": -4, "dy": 2, "anchor": "end"},
            {"lon": 76.7, "lat": 30.7, "label": "Ambala Divide", "kind": "star", "dx": 4, "dy": -2},
        ],
    },
    {
        "id": "cmuzo40jm001dclxrvxnyraom",
        "title": "Antecedent Trans-Himalayan Rivers",
        "scope": "india",
        "bbox": (72.0, 25.0, 96.5, 36.0),
        "lines": [
            {"coords": [(81.5, 31.2), (79.0, 31.8), (77.5, 34.1), (75.5, 35.4), (73.5, 34.0)], "label": "Indus", "label_pos": (76.2, 34.7)},
            {"coords": [(81.2, 30.9), (78.8, 31.7), (76.5, 31.0), (74.5, 30.8)], "label": "Sutlej", "label_pos": (76.0, 30.5)},
            {"coords": [(82.2, 30.4), (88.5, 29.3), (95.0, 29.6), (95.3, 28.1), (92.0, 26.2)], "label": "Brahmaputra", "label_pos": (89.5, 28.6)},
        ],
        "points": [
            {"lon": 81.4, "lat": 30.7, "label": "Mansarovar / Rakas", "kind": "water", "dx": 0, "dy": 9, "anchor": "middle"},
            {"lon": 95.1, "lat": 29.6, "label": "Namcha Barwa", "kind": "peak", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmuzo40rf001fclxrlt9izxcv",
        "title": "State Boundaries (UP Shares 8 States + 1 UT)",
        "scope": "india",
        "bbox": (68.0, 17.0, 96.5, 33.0),
        "highlight": ["Uttar Pradesh", "Assam", "Chhattisgarh"],
        "points": [
            {"lon": 80.9, "lat": 26.8, "label": "UP (8 States + Delhi)", "kind": "star", "dx": 0, "dy": -4, "anchor": "middle"},
            {"lon": 92.9, "lat": 26.2, "label": "Assam (7 States)", "dx": 0, "dy": -4, "anchor": "middle"},
            {"lon": 81.8, "lat": 21.3, "label": "Chhattisgarh (7 States)", "dx": 0, "dy": 8, "anchor": "middle"},
        ],
    },
    {
        "id": "cmuyg4m6t000b5c2gq9mq4gd9",
        "title": "Ganga Tributaries Downstream of Prayagraj (W → E)",
        "scope": "india",
        "bbox": (79.5, 24.0, 88.5, 29.5),
        "lines": [
            {"coords": [(80.2, 26.4), (81.8, 25.4), (83.0, 25.3), (85.1, 25.6), (87.8, 25.2)], "label": "Ganga", "label_pos": (84.0, 25.0), "width": 1.4},
            {"coords": [(80.1, 28.6), (81.0, 26.8), (83.1, 25.5)], "label": "1. Gomti", "label_pos": (81.3, 27.3)},
            {"coords": [(81.3, 28.5), (82.2, 26.8), (84.6, 25.7)], "label": "2. Ghaghara", "label_pos": (82.6, 27.6)},
            {"coords": [(83.9, 27.6), (84.4, 26.6), (85.2, 25.7)], "label": "3. Gandak", "label_pos": (84.7, 26.9)},
            {"coords": [(87.1, 26.8), (86.8, 26.0), (87.2, 25.4)], "label": "4. Kosi", "label_pos": (87.3, 26.2), "anchor": "start"},
        ],
        "points": [
            {"lon": 81.85, "lat": 25.43, "label": "Prayagraj", "dx": -4, "dy": 7, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyg4mgx000h5c2gsbm6xrl6",
        "title": "Major Waterfalls: Dhuandhar, Hundru & Gersoppa",
        "scope": "india",
        "bbox": (71.5, 11.5, 88.5, 25.5),
        "points": [
            {"lon": 79.81, "lat": 23.12, "label": "Dhuandhar (Narmada, Jabalpur)", "dx": -4, "dy": 8, "anchor": "end"},
            {"lon": 85.65, "lat": 23.45, "label": "Hundru (Subarnarekha, Chota Nagpur)", "dx": -4, "dy": -6, "anchor": "end"},
            {"lon": 74.81, "lat": 14.23, "label": "Gersoppa / Jog (Sharavati, W. Ghats)", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyfcku600dr143c36xaxrq3",
        "title": "Wular, Kanwar & Kolleru Lakes",
        "scope": "india",
        "bbox": (71.0, 13.0, 90.0, 36.0),
        "points": [
            {"lon": 74.56, "lat": 34.36, "label": "Wular Lake (Jhelum)", "kind": "water", "dx": 5, "dy": 2},
            {"lon": 86.15, "lat": 25.63, "label": "Kanwar Lake (Burhi Gandak)", "kind": "water", "dx": -4, "dy": -3, "anchor": "end"},
            {"lon": 81.20, "lat": 16.62, "label": "Kolleru (Godavari–Krishna Delta)", "kind": "water", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyfcl0o00dv143crtz7fymf",
        "title": "Amarkantak, Biligirirangan & Seshachalam Hills",
        "scope": "india",
        "bbox": (72.5, 9.5, 85.5, 25.0),
        "points": [
            {"lon": 81.75, "lat": 22.67, "label": "Amarkantak (Maikal Range)", "kind": "peak", "dx": 4, "dy": -2},
            {"lon": 77.14, "lat": 11.99, "label": "Biligirirangan (W.–E. Ghats link)", "kind": "peak", "dx": -4, "dy": 5, "anchor": "end"},
            {"lon": 79.35, "lat": 13.75, "label": "Seshachalam (E. Ghats)", "kind": "peak", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyfcl2o00dx143clnbthsvz",
        "title": "Gandikota Canyon on Pennar River",
        "scope": "india",
        "bbox": (74.0, 11.5, 82.5, 17.5),
        "highlight": ["Andhra Pradesh"],
        "lines": [
            {"coords": [(77.7, 13.4), (77.9, 14.5), (78.3, 14.8), (79.9, 14.5)], "label": "Pennar R.", "label_pos": (79.2, 14.1)},
        ],
        "points": [
            {"lon": 78.28, "lat": 14.81, "label": "Gandikota Gorge", "kind": "star", "dx": 4, "dy": -3},
        ],
    },
    {
        "id": "cmuyfcl4n00dz143ces8pvy9e",
        "title": "Namcha Barwa, Nanda Devi & Nokrek",
        "scope": "india",
        "bbox": (76.0, 22.5, 97.5, 33.5),
        "points": [
            {"lon": 79.97, "lat": 30.38, "label": "Nanda Devi (Garhwal–Kumaon)", "kind": "peak", "dx": 4, "dy": 2},
            {"lon": 90.32, "lat": 25.45, "label": "Nokrek (Garo Hills, Meghalaya)", "kind": "peak", "dx": -4, "dy": 7, "anchor": "end"},
            {"lon": 95.06, "lat": 29.63, "label": "Namcha Barwa (Arunachal)", "kind": "peak", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmv0ndisq000b14p4v5a3lgm6",
        "title": "Reservoirs: Gandhi Sagar, Indira Sagar, Ghataprabha & Maithon",
        "scope": "india",
        "bbox": (72.5, 13.5, 88.5, 26.5),
        "highlight": ["Madhya Pradesh", "Karnataka", "Jharkhand"],
        "points": [
            {"lon": 75.55, "lat": 24.70, "label": "Gandhi Sagar (MP)", "kind": "water", "dx": 4, "dy": -2},
            {"lon": 76.47, "lat": 22.28, "label": "Indira Sagar (MP)", "kind": "water", "dx": 4, "dy": 3},
            {"lon": 74.82, "lat": 16.25, "label": "Ghataprabha (Karnataka)", "kind": "water", "dx": 4, "dy": 2},
            {"lon": 86.82, "lat": 23.78, "label": "Maithon (Jharkhand)", "kind": "water", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcl6p00e1143cknx5z5a7",
        "title": "Indus System: Panjnad Confluence into Sutlej",
        "scope": "india",
        "bbox": (70.0, 28.5, 79.5, 35.5),
        "lines": [
            {"coords": [(78.5, 33.8), (76.5, 34.5), (74.5, 35.4), (72.2, 33.5), (70.5, 29.0)], "label": "Indus", "label_pos": (71.5, 31.8), "width": 1.4},
            {"coords": [(75.2, 33.6), (73.7, 32.9), (72.1, 31.2)], "label": "Jhelum", "label_pos": (72.7, 32.6), "anchor": "end"},
            {"coords": [(77.4, 32.6), (75.0, 32.9), (72.1, 31.2), (71.0, 29.4)], "label": "Chenab", "label_pos": (74.0, 31.8)},
            {"coords": [(76.7, 32.4), (74.5, 31.6), (71.9, 30.6)], "label": "Ravi", "label_pos": (74.3, 30.9)},
            {"coords": [(79.0, 31.5), (75.5, 31.1), (72.6, 29.8), (70.5, 29.0)], "label": "Sutlej", "label_pos": (76.2, 30.2)},
        ],
        "points": [
            {"lon": 70.5, "lat": 29.0, "label": "Mithankot", "kind": "star", "dx": 4, "dy": 3},
        ],
    },
    {
        "id": "cmuyfcldd00e5143cvsr240nq",
        "title": "Eastern Ghats vs Chota Nagpur Rivers",
        "scope": "india",
        "bbox": (81.0, 17.5, 88.0, 24.5),
        "highlight": ["Odisha"],
        "lines": [
            {"coords": [(85.2, 23.3), (86.8, 22.0), (87.4, 21.6)], "label": "Subarnarekha (Chota Nagpur)", "label_pos": (86.2, 23.1)},
            {"coords": [(84.9, 22.2), (85.6, 21.0), (87.0, 20.7)], "label": "Brahmani (Chota Nagpur)", "label_pos": (84.8, 21.4), "anchor": "end"},
            {"coords": [(83.3, 19.8), (83.6, 18.8), (83.9, 18.2)], "label": "Nagavali (E. Ghats)", "label_pos": (82.8, 19.1), "anchor": "end"},
            {"coords": [(83.5, 19.6), (84.0, 18.8), (84.2, 18.3)], "label": "Vamsadhara (E. Ghats)", "label_pos": (84.5, 18.8), "anchor": "start"},
        ],
    },
    {
        "id": "cmuyfcljg00eb143c8roh5gie",
        "title": "Pandharpur (Bhima), Hampi (Tungabhadra) & Tiruchirappalli (Cauvery)",
        "scope": "india",
        "bbox": (72.5, 9.5, 81.5, 19.5),
        "points": [
            {"lon": 75.32, "lat": 17.68, "label": "Pandharpur (Chandrabhaga / Bhima)", "dx": 4, "dy": 2},
            {"lon": 76.46, "lat": 15.33, "label": "Hampi (Tungabhadra)", "dx": 4, "dy": 2},
            {"lon": 78.70, "lat": 10.79, "label": "Tiruchirappalli (Cauvery)", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyfcm1c00ep143c6idwnp0l",
        "title": "Western Ghats (6 States) & Pulicat Lake (AP–TN)",
        "scope": "india",
        "bbox": (71.5, 8.0, 81.5, 22.0),
        "lines": [
            {"coords": [(73.5, 20.8), (73.8, 18.5), (74.2, 15.5), (75.5, 13.0), (76.6, 11.4), (77.4, 8.5)], "label": "Western Ghats (6 States)", "label_pos": (74.7, 15.8), "anchor": "start", "width": 1.6},
        ],
        "points": [
            {"lon": 80.17, "lat": 13.55, "label": "Pulicat Lake (AP–TN)", "kind": "water", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcm8600et143cj2sjgyv8",
        "title": "Teesta & Rangeet River System (Sikkim → Bay of Bengal)",
        "scope": "india",
        "bbox": (87.5, 24.5, 91.5, 28.5),
        "highlight": ["Sikkim"],
        "lines": [
            {"coords": [(88.7, 27.9), (88.5, 27.1), (88.5, 26.5), (89.6, 25.2)], "label": "Teesta", "label_pos": (88.9, 26.4), "anchor": "start"},
            {"coords": [(88.2, 27.5), (88.5, 27.1)], "label": "Rangeet", "label_pos": (87.9, 27.4), "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcmi000f3143crymmdyc6",
        "title": "Brahmaputra Tributaries: Dibang, Lohit & Kameng",
        "scope": "india",
        "bbox": (90.5, 25.5, 97.5, 29.5),
        "highlight": ["Arunachal Pradesh", "Assam"],
        "lines": [
            {"coords": [(95.3, 28.5), (94.0, 27.2), (92.8, 26.6), (91.5, 26.1)], "label": "Brahmaputra", "label_pos": (93.2, 26.2), "width": 1.4},
            {"coords": [(95.9, 28.8), (95.4, 27.8)], "label": "Dibang", "label_pos": (95.7, 28.5), "anchor": "start"},
            {"coords": [(97.0, 28.2), (95.4, 27.8)], "label": "Lohit", "label_pos": (96.5, 27.7), "anchor": "start"},
            {"coords": [(92.7, 27.7), (92.8, 26.6)], "label": "Kameng", "label_pos": (92.4, 27.4), "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcmoh00f7143cn25uhzie",
        "title": "Godavari Basin: Indravati & Pranahita",
        "scope": "india",
        "bbox": (74.0, 14.0, 84.5, 22.0),
        "lines": [
            {"coords": [(74.5, 19.8), (77.5, 19.0), (80.0, 18.7), (82.2, 16.7)], "label": "Godavari", "label_pos": (78.5, 18.4), "width": 1.4},
            {"coords": [(79.6, 20.8), (79.9, 19.6), (80.0, 18.7)], "label": "Pranahita", "label_pos": (79.3, 20.1), "anchor": "end"},
            {"coords": [(82.8, 19.6), (81.5, 19.1), (80.3, 18.7)], "label": "Indravati", "label_pos": (81.8, 19.6), "anchor": "start"},
        ],
    },
    {
        "id": "cmuyfcn1300fh143cjp40njfs",
        "title": "Hill Ranges: Cardamom, Kaimur, Mahadeo & Mikir",
        "scope": "india",
        "bbox": (72.0, 8.0, 95.5, 26.5),
        "points": [
            {"lon": 77.25, "lat": 9.85, "label": "Cardamom Hills (Malabar/W. Ghats)", "kind": "peak", "dx": 4, "dy": 2},
            {"lon": 82.80, "lat": 24.60, "label": "Kaimur Hills (E. Vindhyas)", "kind": "peak", "dx": 4, "dy": -2},
            {"lon": 78.40, "lat": 22.45, "label": "Mahadeo Hills (Central India)", "kind": "peak", "dx": -4, "dy": 4, "anchor": "end"},
            {"lon": 93.40, "lat": 26.20, "label": "Mikir Hills (NE India / Assam)", "kind": "peak", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcn3400fj143c92xe3sfy",
        "title": "Ten Degree Channel (Little Andaman – Car Nicobar)",
        "scope": "india",
        "bbox": (91.0, 6.5, 95.0, 14.0),
        "lines": [
            {"coords": [(91.4, 10.0), (94.6, 10.0)], "dashed": True, "label": "10° Channel", "label_pos": (93.6, 9.7), "anchor": "start"},
        ],
        "points": [
            {"lon": 92.55, "lat": 10.75, "label": "Little Andaman", "dx": -4, "dy": -2, "anchor": "end"},
            {"lon": 92.78, "lat": 9.15, "label": "Car Nicobar", "dx": -4, "dy": 4, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcnb200fr143cy6nc71n4",
        "title": "Narmada Rift Valley Between Vindhya & Satpura",
        "scope": "india",
        "bbox": (72.0, 20.5, 82.5, 24.5),
        "lines": [
            {"coords": [(74.5, 22.6), (78.0, 23.1), (81.5, 23.4)], "dashed": True, "label": "Vindhya Range", "label_pos": (77.5, 23.5)},
            {"coords": [(81.7, 22.7), (79.0, 23.0), (76.5, 22.2), (72.8, 21.7)], "label": "Narmada (West-flowing)", "label_pos": (76.6, 22.5), "width": 1.4},
            {"coords": [(74.2, 21.5), (77.5, 21.9), (80.5, 22.2)], "dashed": True, "label": "Satpura Range", "label_pos": (77.5, 21.3)},
        ],
    },
    # --- WORLD MAPS ---
    {
        "id": "cmuzo419g001nclxripgrjkkb",
        "title": "Strait of Hormuz & Persian Gulf States",
        "scope": "world",
        "bbox": (45.0, 21.5, 61.0, 31.5),
        "highlight": ["Bahrain", "Qatar"],
        "region_labels": [
            {"lon": 51.5, "lat": 26.8, "text": "Persian Gulf"},
            {"lon": 58.2, "lat": 24.6, "text": "Gulf of Oman"},
        ],
        "points": [
            {"lon": 56.3, "lat": 26.5, "label": "Strait of Hormuz", "kind": "star", "dx": 4, "dy": -3},
            {"lon": 50.55, "lat": 26.05, "label": "Bahrain", "dx": -4, "dy": -2, "anchor": "end"},
            {"lon": 51.2, "lat": 25.3, "label": "Qatar", "dx": -4, "dy": 5, "anchor": "end"},
        ],
    },
    {
        "id": "cmuzo41vt0025clxrjgee0se4",
        "title": "Lake Turkana (Kenya–Ethiopia Rift Valley)",
        "scope": "world",
        "bbox": (29.0, -3.5, 44.0, 10.5),
        "highlight": ["Kenya", "Ethiopia"],
        "points": [
            {"lon": 36.05, "lat": 3.55, "label": "Lake Turkana (Kenya)", "kind": "water", "dx": 5, "dy": 2},
        ],
    },
    {
        "id": "cmuygelzr001711cbkjbokb85",
        "title": "Andes Mountain Range (7 Countries)",
        "scope": "world",
        "bbox": (-83.0, -55.0, -52.0, 13.0),
        "highlight": ["Venezuela", "Colombia", "Ecuador", "Peru", "Bolivia", "Chile", "Argentina"],
        "lines": [
            {"coords": [(-70.5, 9.0), (-75.5, 4.5), (-78.5, -1.5), (-76.5, -10.0), (-68.5, -17.0), (-69.0, -28.0), (-71.0, -42.0), (-70.0, -53.0)], "label": "Andes", "label_pos": (-73.5, -12.0), "anchor": "end", "width": 1.6},
        ],
    },
    {
        "id": "cmuygem1u001911cbrdsoccwa",
        "title": "Equator vs Lake Tanganyika, Tonlé Sap & Patos Lagoon",
        "scope": "world",
        "bbox": (-75.0, -40.0, 115.0, 25.0),
        "lines": [
            {"coords": [(-75.0, 0.0), (115.0, 0.0)], "dashed": True, "label": "Equator (0°)", "label_pos": (0.0, -4.0)},
        ],
        "points": [
            {"lon": 29.5, "lat": -6.2, "label": "L. Tanganyika (6°S)", "kind": "water", "dx": 4, "dy": 3},
            {"lon": 104.0, "lat": 12.9, "label": "Tonlé Sap (13°N)", "kind": "water", "dx": -4, "dy": -3, "anchor": "end"},
            {"lon": -51.4, "lat": -31.1, "label": "Patos Lagoon (31°S)", "kind": "water", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuygeovv003f11cb7rnvbbj1",
        "title": "International North–South Transport Corridor (INSTC)",
        "scope": "world",
        "bbox": (30.0, 15.0, 80.0, 60.0),
        "highlight": ["India", "Iran", "Azerbaijan", "Russia"],
        "lines": [
            {"coords": [(72.8, 19.0), (56.3, 27.2), (51.4, 35.7), (49.9, 40.4), (48.0, 46.3), (37.6, 55.7)], "label": "INSTC", "label_pos": (53.5, 42.0), "width": 1.4},
        ],
        "points": [
            {"lon": 72.8, "lat": 19.0, "label": "Mumbai", "dx": -4, "dy": 3, "anchor": "end"},
            {"lon": 56.3, "lat": 27.2, "label": "Bandar Abbas", "dx": 4, "dy": 3},
            {"lon": 49.9, "lat": 40.4, "label": "Baku", "dx": -4, "dy": 0, "anchor": "end"},
            {"lon": 37.6, "lat": 55.7, "label": "Moscow", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuygeq61004f11cbzlmoomcb",
        "title": "Mallorca (Spain), Normandy (France) & Sardinia (Italy)",
        "scope": "world",
        "bbox": (-6.0, 37.0, 15.0, 51.5),
        "highlight": ["Spain", "France", "Italy"],
        "points": [
            {"lon": 2.95, "lat": 39.65, "label": "Mallorca (Spain)", "dx": 4, "dy": 3},
            {"lon": -0.5, "lat": 49.2, "label": "Normandy (France)", "dx": 4, "dy": 2},
            {"lon": 9.0, "lat": 40.1, "label": "Sardinia (Italy)", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyg4mef000f5c2gypmizmjf",
        "title": "North Sea Bordering Countries",
        "scope": "world",
        "bbox": (-6.0, 49.5, 22.0, 64.5),
        "highlight": ["Norway", "Germany", "United Kingdom", "Denmark", "Netherlands", "Belgium"],
        "region_labels": [
            {"lon": 3.0, "lat": 56.5, "text": "North Sea"},
        ],
        "points": [
            {"lon": 8.5, "lat": 60.5, "label": "Norway", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 10.0, "lat": 51.5, "label": "Germany", "dx": 0, "dy": 0, "anchor": "middle"},
        ],
    },
    {
        "id": "cmuyg4tze004v5c2grsbrf4g3",
        "title": "SUMED Pipeline (Red Sea → Mediterranean Sea)",
        "scope": "world",
        "bbox": (26.0, 26.5, 36.5, 33.0),
        "highlight": ["Egypt"],
        "lines": [
            {"coords": [(32.35, 29.6), (29.8, 31.1)], "label": "SUMED Pipeline", "label_pos": (30.8, 29.8), "width": 1.5},
        ],
        "points": [
            {"lon": 32.35, "lat": 29.6, "label": "Ain Sokhna (Red Sea)", "dx": 4, "dy": 3},
            {"lon": 29.8, "lat": 31.1, "label": "Sidi Kerir (Med.)", "dx": -4, "dy": -3, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyg4ued00515c2gba43rn44",
        "title": "Sahel Belt Across Africa",
        "scope": "world",
        "bbox": (-18.0, 5.0, 42.0, 25.0),
        "highlight": ["Mauritania", "Mali", "Burkina Faso", "Niger", "Chad", "Sudan"],
        "region_labels": [
            {"lon": 10.0, "lat": 15.0, "text": "SAHEL BELT"},
        ],
    },
    {
        "id": "cmuyfchin00b9143cngwvxy61",
        "title": "Congo Basin Countries",
        "scope": "world",
        "bbox": (6.0, -13.0, 32.0, 10.0),
        "highlight": ["Cameroon", "Democratic Republic of the Congo", "Republic of the Congo", "Central African Republic", "Gabon", "Equatorial Guinea"],
        "points": [
            {"lon": 12.5, "lat": 5.5, "label": "Cameroon", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 23.0, "lat": -3.0, "label": "DR Congo", "dx": 0, "dy": 0, "anchor": "middle"},
        ],
    },
    {
        "id": "cmuyfcq2200hp143c8q27rkfm",
        "title": "Countries Bordering Afghanistan",
        "scope": "world",
        "bbox": (46.0, 29.0, 79.0, 44.0),
        "highlight": ["Afghanistan", "Tajikistan", "Turkmenistan", "Uzbekistan"],
        "points": [
            {"lon": 66.0, "lat": 34.0, "label": "Afghanistan", "kind": "star", "dx": 0, "dy": 8, "anchor": "middle"},
            {"lon": 71.0, "lat": 38.5, "label": "Tajikistan", "dx": 0, "dy": -3, "anchor": "middle"},
            {"lon": 59.0, "lat": 39.2, "label": "Turkmenistan", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 64.0, "lat": 41.2, "label": "Uzbekistan", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 74.5, "lat": 41.5, "label": "Kyrgyzstan (No)", "dx": 0, "dy": -3, "anchor": "middle"},
        ],
    },
    {
        "id": "cmv0ndiae000114p4avfzg5tb",
        "title": "The Levant (Eastern Mediterranean Shore)",
        "scope": "world",
        "bbox": (31.0, 29.0, 42.5, 38.0),
        "highlight": ["Syria", "Lebanon", "Israel", "Jordan", "Palestine"],
        "region_labels": [
            {"lon": 33.2, "lat": 34.0, "text": "Mediterranean Sea"},
        ],
    },
    {
        "id": "cmv0ndjdr000p14p4h68lmhzx",
        "title": "Senkaku / Diaoyu Islands (East China Sea)",
        "scope": "world",
        "bbox": (118.0, 21.5, 132.0, 32.0),
        "highlight": ["Japan", "China", "Taiwan"],
        "region_labels": [
            {"lon": 124.5, "lat": 28.5, "text": "East China Sea"},
        ],
        "points": [
            {"lon": 123.47, "lat": 25.74, "label": "Senkaku Islands", "kind": "star", "dx": 4, "dy": -2},
        ],
    },
    {
        "id": "cmuyfcqan00hv143c65ur6qmj",
        "title": "Adriatic, Black, Caspian, Mediterranean & Red Seas",
        "scope": "world",
        "bbox": (5.0, 14.0, 56.0, 48.0),
        "highlight": ["Albania", "Croatia", "Morocco", "Syria"],
        "region_labels": [
            {"lon": 15.5, "lat": 43.0, "text": "Adriatic"},
            {"lon": 34.0, "lat": 43.2, "text": "Black Sea"},
            {"lon": 50.5, "lat": 41.5, "text": "Caspian"},
            {"lon": 18.0, "lat": 35.0, "text": "Mediterranean"},
            {"lon": 38.5, "lat": 21.0, "text": "Red Sea"},
        ],
    },
    {
        "id": "cmv0oa96w0007jwykq6cyioor",
        "title": "Aral Sea (Shrunk), Black Sea & Lake Baikal",
        "scope": "world",
        "bbox": (27.0, 38.0, 114.0, 58.0),
        "points": [
            {"lon": 59.6, "lat": 45.0, "label": "Aral Sea (Shrunk)", "kind": "water", "dx": 0, "dy": -5, "anchor": "middle"},
            {"lon": 34.0, "lat": 43.3, "label": "Black Sea", "kind": "water", "dx": 0, "dy": -5, "anchor": "middle"},
            {"lon": 107.8, "lat": 53.3, "label": "Lake Baikal", "kind": "water", "dx": -4, "dy": 4, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcqnd00i3143c41jajskl",
        "title": "Eastern Mediterranean: Lebanon & Syria vs Jordan & Iraq",
        "scope": "world",
        "bbox": (32.0, 29.0, 46.0, 38.0),
        "highlight": ["Lebanon", "Syria"],
        "region_labels": [
            {"lon": 33.5, "lat": 34.2, "text": "Med. Sea"},
        ],
        "points": [
            {"lon": 35.8, "lat": 33.9, "label": "Lebanon", "dx": -4, "dy": 2, "anchor": "end"},
            {"lon": 38.0, "lat": 35.0, "label": "Syria", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 36.8, "lat": 31.2, "label": "Jordan (Landlocked Med.)", "dx": 0, "dy": 0, "anchor": "middle"},
            {"lon": 43.0, "lat": 33.2, "label": "Iraq", "dx": 0, "dy": 0, "anchor": "middle"},
        ],
    },
    {
        "id": "cmuyfcqrd00i7143cnvnczfyj",
        "title": "Turkey: Between Black Sea & Mediterranean",
        "scope": "world",
        "bbox": (24.0, 33.0, 45.0, 45.5),
        "highlight": ["Turkey"],
        "region_labels": [
            {"lon": 34.5, "lat": 43.2, "text": "Black Sea"},
            {"lon": 31.5, "lat": 35.0, "text": "Mediterranean Sea"},
        ],
    },
    {
        "id": "cmuyfciqj00c9143c2k9u05we",
        "title": "Kra Isthmus Canal vs Strait of Malacca",
        "scope": "world",
        "bbox": (94.0, -2.0, 108.0, 14.0),
        "highlight": ["Thailand", "Malaysia"],
        "lines": [
            {"coords": [(98.5, 10.4), (99.4, 10.4)], "label": "Kra Isthmus", "label_pos": (99.6, 11.2), "anchor": "start", "width": 1.8},
            {"coords": [(99.5, 4.5), (103.8, 1.3)], "dashed": True, "label": "Malacca Strait", "label_pos": (100.5, 2.3), "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfci7o00bt143cv72t5815",
        "title": "Countries Along the Equator (Colombia, Kenya, Indonesia)",
        "scope": "world",
        "bbox": (-85.0, -15.0, 145.0, 15.0),
        "highlight": ["Colombia", "Kenya", "Indonesia"],
        "lines": [
            {"coords": [(-85.0, 0.0), (145.0, 0.0)], "dashed": True, "label": "Equator (0°)", "label_pos": (-20.0, -3.5)},
        ],
    },
    {
        "id": "cmuyfcqir00i1143cw25gbws5",
        "title": "Great Nicobar Closest to Sumatra (Indonesia)",
        "scope": "world",
        "bbox": (78.0, -9.0, 118.0, 12.0),
        "highlight": ["India", "Indonesia"],
        "lines": [
            {"coords": [(93.8, 7.0), (95.3, 5.5)], "label": "~150 km", "label_pos": (96.2, 6.8), "anchor": "start", "width": 1.4},
        ],
        "points": [
            {"lon": 93.8, "lat": 7.0, "label": "Great Nicobar", "kind": "star", "dx": -4, "dy": -3, "anchor": "end"},
            {"lon": 99.0, "lat": 2.0, "label": "Sumatra", "dx": 4, "dy": 2},
            {"lon": 80.7, "lat": 7.8, "label": "Sri Lanka", "dx": 4, "dy": -2},
            {"lon": 114.0, "lat": 0.5, "label": "Borneo", "dx": 0, "dy": -4, "anchor": "middle"},
            {"lon": 110.0, "lat": -7.3, "label": "Java", "dx": 0, "dy": -4, "anchor": "middle"},
        ],
    },
    {
        "id": "cmuyfcm3n00er143cx08iq7mp",
        "title": "Shortest 7-State Road Route: Kohima → Kottayam",
        "scope": "india",
        "bbox": (72.0, 8.0, 96.5, 29.0),
        "highlight": ["Nagaland", "Assam", "West Bengal", "Odisha", "Andhra Pradesh", "Tamil Nadu", "Kerala"],
        "lines": [
            {"coords": [(94.1, 25.7), (91.7, 26.1), (88.4, 26.7), (87.3, 22.3), (85.8, 20.3), (80.6, 16.5), (79.1, 12.9), (76.5, 9.6)], "label": "7 States", "label_pos": (84.0, 19.5), "width": 1.5},
        ],
        "points": [
            {"lon": 94.1, "lat": 25.67, "label": "1. Kohima (Nagaland)", "kind": "star", "dx": -4, "dy": -3, "anchor": "end"},
            {"lon": 76.52, "lat": 9.59, "label": "7. Kottayam (Kerala)", "kind": "star", "dx": 4, "dy": 2},
        ],
    },
    {
        "id": "cmuyfcmsn00fb143c5y9vguey",
        "title": "Easternmost (Arunachal Pradesh) & Westernmost (Gujarat) States",
        "scope": "india",
        "bbox": (67.0, 18.0, 98.0, 31.5),
        "highlight": ["Arunachal Pradesh", "Gujarat"],
        "points": [
            {"lon": 68.5, "lat": 23.7, "label": "Guhar Moti (Gujarat, 68°7'E)", "kind": "star", "dx": 4, "dy": 2},
            {"lon": 97.0, "lat": 28.2, "label": "Kibithu (Arunachal, 97°25'E)", "kind": "star", "dx": -4, "dy": 8, "anchor": "end"},
        ],
    },
    {
        "id": "cmuyfcpcb00h5143c07xd1rkr",
        "title": "Bhadrachalam, Chanderi, Kancheepuram & Karnal",
        "scope": "india",
        "bbox": (72.0, 10.5, 86.0, 31.5),
        "points": [
            {"lon": 76.99, "lat": 29.69, "label": "Karnal (Haryana)", "dx": 4, "dy": 2},
            {"lon": 78.14, "lat": 24.71, "label": "Chanderi (MP · Silk/Saree)", "dx": 4, "dy": 2},
            {"lon": 80.89, "lat": 17.67, "label": "Bhadrachalam (Telangana)", "dx": 4, "dy": 2},
            {"lon": 79.70, "lat": 12.83, "label": "Kancheepuram (TN · Silk/Saree)", "dx": 4, "dy": 2},
        ],
    },
]


def main():
    india_feats, world_feats = load_geometries()
    out = {}
    for spec in MAP_SPECS:
        svg = render_svg_map(spec, india_feats, world_feats)
        out[spec["id"]] = {"title": spec["title"], "svg": svg}
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    json.dump(out, open(OUT_JSON, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    print(f"Generated {len(out)} SVG maps -> {OUT_JSON} ({OUT_JSON.stat().st_size:,} bytes)")


if __name__ == "__main__":
    main()
