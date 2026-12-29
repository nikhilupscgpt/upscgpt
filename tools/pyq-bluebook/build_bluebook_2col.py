#!/usr/bin/env python3
"""Build a compact 2-COLUMN, continuous-flow, copy-center-optimized PDF of
UPSC CSE Prelims Indian Economy PYQs (2011–2026) with detailed solutions.

- Classic Indian print compendium style (monochrome, photocopy-safe, zero AI slop).
- Two balanced columns per page; each next question immediately follows the previous.
- Key Terms appear in a framed box WITH each question, BEFORE the solution.
- Excludes: Current Affairs (inNews), Similar PYQ, DB ref tags, taxonomy tags,
  "Detailed solution below", reelData, and visualSuggestion.
- Output: UPSC_Economy_PYQ_Solutions_2011-2026_2Col.pdf (leaves 1-col version intact).
"""

import argparse
import html
import io
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import fitz  # PyMuPDF
import segno

REPO_DIR = Path(__file__).resolve().parent
DEFAULT_SRC_JSON = Path("/Users/nikhilwandhe/Desktop/UPSC_CSE_PYQ_Export/upsc_cse_prelims_pyqs_all.json")
DEFAULT_WORK_DIR = REPO_DIR / "out" / "_build"
DEFAULT_PREVIEW_DIR = REPO_DIR / "out" / "_previews"
DEFAULT_RELATED_MAPS = {
    "Economy": REPO_DIR / "maps" / "economy_related_pyqs.json",
    "Indian Polity": REPO_DIR / "maps" / "polity_related_pyqs.json",
    "Environment": REPO_DIR / "maps" / "env_related_pyqs.json",
    "Geography": REPO_DIR / "maps" / "geo_related_pyqs.json",
    "Agriculture": REPO_DIR / "maps" / "agri_related_pyqs.json",
    "Modern History": REPO_DIR / "maps" / "modern_related_pyqs.json",
}
DEFAULT_SVG_MAPS = {
    "Geography": REPO_DIR / "maps" / "geo_svg_maps.json",
}

TOPIC_OVERRIDES = {
    "cmuyfcism00cb143cazdl6sst": "Soils & Natural Vegetation",
    "cmuyfchc500b3143c9lqreklv": "Universe & Solar System",
    "cmuyfcqir00i1143cw25gbws5": "Indian Physiography & Drainage",
    "cmuyfcm3n00er143cx08iq7mp": "Indian Physiography & Drainage",
    "cmuyfcmsn00fb143c5y9vguey": "Indian Physiography & Drainage",
    "cmuyfcpa700h3143c4151uekp": "Agriculture & Resources",
    "cmuyfcpcb00h5143c07xd1rkr": "Indian Physiography & Drainage",
    "cmuyfckm400dj143c8zayntol": "Climatology",
}

SUBJECT_TOPIC_GROUPS = {
    "Indian Polity": [
        ("Political Theory & Preamble", ["Political Theory & Concepts", "Preamble"]),
        ("Historical Background, Constituent Assembly & Schedules", ["Historical Background", "Constituent Assembly", "Schedules of the Constitution"]),
        ("Citizenship", ["Citizenship"]),
        ("Fundamental Rights", ["Fundamental Rights"]),
        ("Directive Principles & Fundamental Duties", ["Directive Principles of State Policy", "Fundamental Duties"]),
        ("Constitutional Amendments & Federal Structure", ["Constitutional Amendments", "Federal System", "Centre-State Relations", "Inter-State Relations"]),
        ("Local Self-Government & Scheduled Areas", ["Panchayati Raj", "Scheduled & Tribal Areas"]),
        ("Union Executive", ["President", "Prime Minister & Council of Ministers", "Union Executive & Ministries", "Attorney General & Solicitor General"]),
        ("State Executive & Emergency Provisions", ["Governor", "Emergency Provisions"]),
        ("Parliament & State Legislature", ["Parliamentary System", "Parliament", "Parliamentary Committees", "Budget & Financial Procedure", "State Legislature"]),
        ("Judiciary & Judicial Review", ["Supreme Court", "High Courts", "Subordinate Courts", "Judicial Review & Landmark Judgements"]),
        ("Constitutional Bodies", ["Comptroller and Auditor General", "Finance Commission", "National Commissions (SC/ST/BC/Women/Minorities)"]),
        ("Statutory & Non-Constitutional Bodies", ["Statutory & Non-Constitutional Bodies"]),
        ("Elections, Political Parties & National Symbols", ["Elections & Representation", "Elections & Political Parties", "National Symbols & Awards"]),
        ("Miscellaneous Governance & Polity", ["Miscellaneous"]),
        ("International Organisations & Relations", ["International Organisations & Relations", "International Organisations & Groupings", "Country Profiles"]),
    ],
    "Modern History": [
        ("Advent of Europeans & British Expansion", ["Advent of Europeans & British Expansion"]),
        ("Revolt of 1857, Tribal & Peasant Movements", ["Revolt of 1857, Tribal & Peasant Movements"]),
        ("Socio-Religious Reform Movements", ["Socio-Religious Reform Movements"]),
        ("Early Nationalism & Congress (1885-1919)", ["Early Nationalism & Congress (1885-1919)"]),
        ("Gandhian Era & Mass Movements (1915-1947)", ["Gandhian Era & Mass Movements (1915-1947)"]),
        ("Constitutional & Administrative Developments", ["Constitutional & Administrative Developments"]),
        ("Personalities, Press & Culture", ["Personalities, Press & Culture"]),
        ("Miscellaneous", ["Miscellaneous"]),
    ],
}
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

A4_W, A4_H = 595.28, 841.89

SUBJECT_DEFAULTS = {
    "Economy": ("Indian Economy", "Volume I", "econ"),
    "Indian Polity": ("Indian Polity", "Volume II", "polity"),
    "Environment": ("Environment & Ecology", "Volume III", "env"),
    "Geography": ("Geography", "Volume IV", "geo"),
    "Agriculture": ("Agriculture", "Volume V", "agri"),
    "Modern History": ("Modern History", "Volume VI", "modern"),
    "Science & Technology": ("Science & Technology", "Volume VII", "sci"),
    "Art & Culture": ("Art & Culture", "Volume VIII", "art"),
    "Ancient History": ("Ancient History", "Volume IX", "ancient"),
    "Medieval History": ("Medieval History", "Volume X", "medieval"),
}


def make_qr_svg(url: str, size_mm: float = 12.0, dark: str = "#102442") -> str:
    qr = segno.make(url, error="m")
    buf = io.BytesIO()
    qr.save(buf, kind="svg", xmldecl=False, dark=dark, light="#ffffff", border=1, scale=3)
    svg = buf.getvalue().decode("utf-8")
    svg = re.sub(r'\s+class="[^"]*"', "", svg, count=1)
    svg = re.sub(
        r"<svg\b",
        f'<svg style="width:{size_mm}mm;height:{size_mm}mm;display:block;"',
        svg,
        count=1,
    )
    return svg

CSS = r"""
@page {
  size: A4;
  margin: 12mm 8.5mm 11.5mm 8.5mm;
}

* { box-sizing: border-box; }

body {
  font-family: Georgia, "Times New Roman", Times, serif;
  font-size: 7.9pt;
  line-height: 1.35;
  color: #111111;
  margin: 0;
  padding: 0;
  background: #ffffff;
  text-rendering: optimizeLegibility;
}

/* --- Cover Page (PYQ Blue Book Theme, print- & copy-center safe) --- */
@page cover_page {
  size: A4;
  margin: 0;
}
.cover-sheet {
  page: cover_page;
  width: 210mm;
  height: 296.5mm;
  position: relative;
  background: #ffffff;
  color: #102442;
  display: flex;
  overflow: hidden;
  break-after: page;
  page-break-after: always;
}
.bb-spine {
  width: 14mm;
  background: #14325c;
  color: #e8eef7;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  position: relative;
}
.bb-spine::after {
  content: "";
  position: absolute;
  top: 0;
  bottom: 0;
  right: 0;
  width: 1.5pt;
  background: #c8a24a;
}
.bb-spine-txt {
  writing-mode: vertical-rl;
  transform: rotate(180deg);
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.2pt;
  font-weight: 600;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  white-space: nowrap;
}
.bb-main {
  flex: 1;
  padding: 18mm 18mm 15mm 18mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  border-top: 4pt solid #14325c;
  border-bottom: 4pt solid #14325c;
}
.bb-inner {
  flex: 1;
  border: 0.9pt solid #14325c;
  padding: 14mm 13mm 12mm 13mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
}
.bb-inner::before {
  content: "";
  position: absolute;
  inset: 3.5pt;
  border: 0.45pt solid #8fa3be;
  pointer-events: none;
}
.bb-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1.6pt solid #14325c;
  padding-bottom: 5mm;
}
.bb-series-wrap {
  display: flex;
  flex-direction: column;
  gap: 2pt;
}
.bb-brand {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 10.5pt;
  font-weight: 800;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: #14325c;
}
.bb-exam {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.4pt;
  font-weight: 500;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #4a5d78;
}
.bb-year-badge {
  background: #14325c;
  color: #ffffff;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 9.5pt;
  font-weight: 700;
  letter-spacing: 0.1em;
  padding: 5pt 10pt;
}
.bb-hero {
  margin: 11mm 0 7mm 0;
  text-align: center;
}
.bb-kicker {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.2pt;
  font-weight: 700;
  letter-spacing: 0.22em;
  text-transform: uppercase;
  color: #8f6f26;
  margin-bottom: 5mm;
}
.bb-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 48pt;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.015em;
  color: #0e2444;
  margin: 0 0 6mm 0;
}
.bb-subtitle {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 14pt;
  font-style: italic;
  color: #364b68;
  margin: 0;
}
.bb-ornament {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8pt;
  margin: 10mm auto 0 auto;
  width: 62%;
}
.bb-orn-line {
  flex: 1;
  height: 0.9pt;
  background: #14325c;
}
.bb-orn-diamond {
  width: 6pt;
  height: 6pt;
  background: #14325c;
  transform: rotate(45deg);
}
.bb-features-band {
  margin: 6mm 0 4mm 0;
}
.bb-feat-hdr {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.6pt;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #14325c;
  text-align: center;
  margin-bottom: 6mm;
}
.bb-feat-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6mm 8mm;
}
.bb-feat-card {
  border-top: 1.8pt solid #14325c;
  background: #f5f7fa;
  padding: 5.5mm 5mm 5mm 5mm;
}
.bb-feat-num {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7pt;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #8f6f26;
  margin-bottom: 2.5pt;
}
.bb-feat-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 10.6pt;
  font-weight: 700;
  color: #0e2444;
  line-height: 1.24;
  margin-bottom: 2.5pt;
}
.bb-feat-desc {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.5pt;
  line-height: 1.38;
  color: #3d506b;
}
.bb-stats-bar {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  border-top: 1.2pt solid #14325c;
  border-bottom: 1.2pt solid #14325c;
  padding: 4.5mm 0;
  margin-top: 8mm;
  text-align: center;
}
.bb-stat-val {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 19pt;
  font-weight: 700;
  color: #0e2444;
  line-height: 1.05;
}
.bb-stat-lbl {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.9pt;
  font-weight: 600;
  letter-spacing: 0.15em;
  text-transform: uppercase;
  color: #4a5d78;
  margin-top: 2pt;
}
.bb-stat-mid {
  border-left: 0.6pt solid #9db0c9;
  border-right: 0.6pt solid #9db0c9;
}
.bb-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-top: 4mm;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #14325c;
}
.bb-brand-pill {
  display: inline-flex;
  align-items: center;
  gap: 0;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 11.5pt;
  font-weight: 800;
  letter-spacing: -0.02em;
  color: #0e2444;
  margin-bottom: 2pt;
}
.bb-brand-pill .gpt { color: #14325c; }
.bb-brand-pill .star { color: #8f6f26; font-size: 10pt; margin-left: 2pt; }
.bb-brand-pill .url {
  font-size: 7pt;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
  color: #4a5d78;
  margin-left: 6pt;
  padding-left: 6pt;
  border-left: 0.7pt solid #9db0c9;
}
/* --- Full-Bleed Deep Blue Outer Cover (Page 1) --- */
.blue-cover {
  page: cover_page;
  width: 210mm;
  height: 296.5mm;
  background: #f6f5f0;
  color: #ffffff;
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  break-after: page;
  page-break-after: always;
}
.blue-cover-upper {
  flex: 0 0 198mm;
  background: linear-gradient(160deg, #13449c 0%, #0d3680 65%, #0a2b66 100%);
  padding: 18mm 20mm 16mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  overflow: hidden;
  border-bottom: 2.8pt solid #d4a843;
}
.blue-motif {
  position: absolute;
  right: 14mm;
  bottom: 0;
  width: 76mm;
  height: 132mm;
  pointer-events: none;
  z-index: 1;
}
.blue-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 0.7pt solid rgba(255, 255, 255, 0.28);
  padding-bottom: 5mm;
  position: relative;
  z-index: 2;
}
.blue-logo-sc {
  font-family: "Poppins", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 18pt;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: #ffffff;
  line-height: 1;
}
.blue-logo-sc .gpt { font-weight: 800; color: #ffffff; }
.blue-logo-sc .star {
  color: #ffffff;
  font-size: 13pt;
  margin-left: 2pt;
  vertical-align: 1pt;
}
.blue-series {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.6pt;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: rgba(255, 255, 255, 0.88);
  margin-top: 4pt;
}
.blue-badge {
  border: 0.9pt solid rgba(212, 168, 67, 0.75);
  background: rgba(255, 255, 255, 0.05);
  color: #ffffff;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 9.8pt;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  padding: 6pt 14pt;
  text-align: center;
  line-height: 1.35;
}
.blue-hero {
  text-align: left;
  margin: auto 0;
  padding-bottom: 6mm;
  position: relative;
  z-index: 2;
}
.blue-kicker {
  display: inline-block;
  background: #f6f5f0;
  color: #0e3a87;
  border-left: 4pt solid #d4a843;
  padding: 5pt 13pt;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 16.5pt;
  font-weight: 800;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  margin-bottom: 7mm;
}
.blue-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 52pt;
  font-weight: 700;
  line-height: 1.05;
  letter-spacing: -0.015em;
  color: #ffffff;
  margin: 0 0 6mm 0;
}
.blue-sub {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 14pt;
  font-style: italic;
  color: rgba(255, 255, 255, 0.9);
  margin: 0;
}
.blue-cover-lower {
  flex: 1;
  background: #f6f5f0;
  color: #102442;
  padding: 12mm 20mm 14mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.blue-feat-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 3.1mm;
}
.blue-feat-list li {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 10.2pt;
  font-weight: 500;
  letter-spacing: 0.015em;
  line-height: 1.35;
  color: #102442;
  display: flex;
  align-items: center;
  gap: 8pt;
}
.blue-feat-list li::before {
  content: "";
  width: 3.6pt;
  height: 3.6pt;
  background: #103f91;
  display: inline-block;
  flex-shrink: 0;
}
.blue-footer {
  border-top: 0.8pt solid rgba(212, 168, 67, 0.6);
  padding-top: 4.5mm;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.2pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #102442;
}
.bw-cover {
  page: cover_page;
  width: 210mm;
  height: 296.5mm;
  background: #ffffff;
  color: #111111;
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  break-after: page;
  page-break-after: always;
}
.bw-cover-upper {
  flex: 0 0 198mm;
  background: #ffffff;
  color: #111111;
  padding: 18mm 20mm 16mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  overflow: hidden;
  border-bottom: 2.2pt solid #111111;
}
.bw-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 0.7pt solid #cccccc;
  padding-bottom: 5mm;
  position: relative;
  z-index: 2;
}
.bw-logo-sc {
  font-family: "Poppins", "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 18pt;
  font-weight: 500;
  letter-spacing: -0.01em;
  color: #111111;
  line-height: 1;
}
.bw-logo-sc .gpt { font-weight: 800; color: #111111; }
.bw-logo-sc .star {
  color: #111111;
  font-size: 13pt;
  margin-left: 2pt;
  vertical-align: 1pt;
}
.bw-series {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.6pt;
  font-weight: 600;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: #444444;
  margin-top: 4pt;
}
.bw-badge {
  border: 0.9pt solid #111111;
  background: #ffffff;
  color: #111111;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 9.8pt;
  font-weight: 700;
  letter-spacing: 0.11em;
  text-transform: uppercase;
  padding: 6pt 14pt;
  text-align: center;
  line-height: 1.35;
}
.bw-kicker {
  display: inline-block;
  background: #ffffff;
  color: #111111;
  border: 1.4pt solid #111111;
  border-left: 5.5pt solid #111111;
  padding: 5pt 14pt;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 16.5pt;
  font-weight: 800;
  letter-spacing: 0.09em;
  text-transform: uppercase;
  margin-bottom: 7mm;
}
.bw-title {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 56pt;
  font-weight: 700;
  line-height: 1.04;
  letter-spacing: -0.015em;
  color: #111111;
  margin: 0 0 6mm 0;
}
.bw-sub {
  font-family: Georgia, "Times New Roman", serif;
  font-size: 14pt;
  font-style: italic;
  color: #333333;
  margin: 0;
}
.bw-cover-lower {
  flex: 1;
  background: #ffffff;
  color: #111111;
  padding: 12mm 20mm 14mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.bw-cover-lower .blue-feat-list li {
  color: #111111;
}
.bw-cover-lower .blue-feat-list li::before {
  background: #111111;
}
.bw-footer {
  border-top: 0.8pt solid #999999;
  padding-top: 4mm;
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.2pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  color: #111111;
}
.bb-qr-wrap {
  display: flex;
  align-items: center;
  gap: 6pt;
  text-align: right;
}
.bb-qr-txt {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.6pt;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  line-height: 1.3;
  color: #364b68;
}
.bb-qr-box {
  border: 0.6pt solid #14325c;
  padding: 1.5pt;
  background: #ffffff;
}

/* --- Contents Page (1-column) --- */
.toc-title {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 14.5pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 2pt solid #111111;
  padding-bottom: 3pt;
  margin: 0 0 8pt 0;
}
table.toc-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 8.4pt;
  margin-bottom: 8pt;
}
table.toc-table th {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  border-bottom: 1.2pt solid #111111;
  padding: 3.5pt 5pt;
  text-align: left;
}
table.toc-table th.r, table.toc-table td.r { text-align: right; }
table.toc-table th.c, table.toc-table td.c { text-align: center; }
table.toc-table td {
  padding: 3.2pt 5pt;
  border-bottom: 0.4pt dotted #a0a0a0;
}
table.toc-table tr.toc-total td {
  font-weight: 700;
  border-top: 1.2pt solid #111111;
  border-bottom: 1.2pt solid #111111;
  background: #f4f4f2;
  padding: 4pt 5pt;
}
.toc-ch { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-weight: 700; width: 34pt; }
.toc-pg { font-family: "Helvetica Neue", Helvetica, Arial, sans-serif; font-weight: 700; white-space: nowrap; }
.sub-heading {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 9.2pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  border-bottom: 1.1pt solid #111111;
  padding-bottom: 2pt;
  margin: 10pt 0 5pt 0;
}
table.yr-grid {
  width: 100%;
  border-collapse: collapse;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.5pt;
  margin-bottom: 4pt;
}
table.yr-grid th, table.yr-grid td {
  border: 0.5pt solid #888888;
  padding: 2.8pt 3pt;
  text-align: center;
}
table.yr-grid th { background: #f0f0ed; font-weight: 700; }
table.yr-grid td.lbl { text-align: left; font-weight: 700; padding-left: 5pt; background: #f7f7f5; width: 52pt; }
.bar-row {
  display: flex;
  align-items: center;
  gap: 6pt;
  margin: 1.8pt 0;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
}
.bar-lbl { width: 165pt; text-align: right; color: #222222; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bar-track { flex: 1; height: 5.8pt; background: #ecece9; border: 0.3pt solid #c0c0bc; }
.bar-fill { height: 100%; background: #333333; }
.bar-val { width: 20pt; font-weight: 700; }
.legend-note {
  margin-top: 9pt;
  padding: 5.5pt 9pt;
  background: #f4f4f2;
  border-left: 2pt solid #222222;
  font-size: 7.8pt;
  color: #333333;
  line-height: 1.4;
}

/* --- Chapter Opener (full-width across both columns) --- */
.ch-opener {
  column-span: all;
  border-top: 2pt solid #111111;
  border-bottom: 0.9pt solid #111111;
  background: #f4f4f2;
  padding: 5pt 7pt 4.5pt 8pt;
  margin: 0 0 8pt 0;
  break-after: avoid;
  page-break-after: avoid;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8pt;
}
.ch-opener-left { flex: 1; min-width: 0; }
.ch-opener-qr {
  display: flex;
  align-items: center;
  gap: 4.5pt;
  flex-shrink: 0;
  background: #ffffff;
  border: 0.5pt solid #888888;
  padding: 2pt 3.5pt 2pt 2pt;
}
.ch-qr-cap {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 5.8pt;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #222222;
  line-height: 1.25;
  text-align: left;
}
/* --- Back Matter (Revision Tracker + Back Cover) --- */
.rev-title {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 13pt;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  border-bottom: 2pt solid #111111;
  padding-bottom: 3pt;
  margin: 0 0 6pt 0;
}
.rev-sub {
  font-size: 7.8pt;
  color: #333333;
  margin: 0 0 8pt 0;
}
table.rev-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 7.9pt;
  margin-bottom: 10pt;
}
table.rev-table th {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.9pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  border-bottom: 1.2pt solid #111111;
  padding: 3.5pt 4pt;
  text-align: left;
  background: #f4f4f2;
}
table.rev-table td {
  padding: 4pt 4pt;
  border-bottom: 0.4pt dotted #999999;
}
table.rev-table th.c, table.rev-table td.c { text-align: center; }
.chk-sq {
  display: inline-block;
  width: 7.5pt;
  height: 7.5pt;
  border: 0.7pt solid #333333;
  vertical-align: middle;
}
.notes-box {
  border: 0.8pt solid #444444;
  padding: 7pt 9pt;
}
.notes-box-hdr {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: #111111;
  margin-bottom: 4pt;
}
.note-line {
  height: 15pt;
  border-bottom: 0.4pt dashed #bbbbbb;
}
.back-cover {
  page: cover_page;
  width: 210mm;
  height: 296.5mm;
  background: #f6f5f0;
  color: #ffffff;
  padding: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  break-before: page;
  page-break-before: always;
}
.back-cover-upper {
  flex: 0 0 198mm;
  background: linear-gradient(160deg, #13449c 0%, #0d3680 65%, #0a2b66 100%);
  padding: 18mm 20mm 16mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  position: relative;
  border-bottom: 2.8pt solid #d4a843;
}
.back-series-hdr {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 9pt;
  font-weight: 700;
  letter-spacing: 0.2em;
  text-transform: uppercase;
  color: #d4a843;
  margin-bottom: 5mm;
}
.back-series-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 4mm 7mm;
}
.back-vol {
  border-left: 2.5pt solid rgba(255, 255, 255, 0.35);
  padding: 4mm 5mm;
  background: rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.94);
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
}
.back-vol.active {
  border-left: 4pt solid #d4a843;
  background: #f6f5f0;
  color: #0e3a87;
}
.back-vol-name { font-family: Georgia, serif; font-size: 11pt; font-weight: 700; color: inherit; }
.back-cover-lower {
  flex: 1;
  background: #f6f5f0;
  color: #102442;
  padding: 12mm 20mm 14mm 20mm;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}
.ch-kicker {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7pt;
  font-weight: 700;
  letter-spacing: 0.13em;
  text-transform: uppercase;
  color: #444444;
  margin-bottom: 1.5pt;
}
.ch-title-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8pt;
}
.ch-title {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 13.5pt;
  font-weight: 700;
  color: #111111;
  margin: 0;
  line-height: 1.15;
}
.ch-meta {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.6pt;
  color: #333333;
  white-space: nowrap;
  flex-shrink: 0;
}

/* --- 2-Column Chapter Body --- */
.two-col {
  column-count: 2;
  column-gap: 5.5mm;
  column-rule: 0.4pt solid #bcbcbc;
  column-fill: auto;
}

/* --- Question Block (continuous flow; next starts right after previous) --- */
.q-block {
  margin: 0 0 6.8pt 0;
  padding-top: 4.2pt;
  border-top: 0.85pt solid #1a1a1a;
}
.q-block.first-q {
  border-top: none;
  padding-top: 0;
}
.q-head-wrap {
  break-inside: avoid;
  break-inside: avoid-column;
  -webkit-column-break-inside: avoid;
  page-break-inside: avoid;
  break-after: avoid;
  page-break-after: avoid;
  display: inline-block;
  width: 100%;
  vertical-align: top;
  border-left: 2.2pt solid #111111;
  background: #f7f7f5;
  padding: 3.2pt 4.5pt 1.5pt 5.5pt;
  margin-bottom: 3pt;
}
.q-meta {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 5pt;
  margin-bottom: 3pt;
}
.q-id {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.2pt;
  font-weight: 700;
  color: #111111;
  white-space: nowrap;
  flex-shrink: 0;
}
.q-year {
  display: inline-block;
  border: 0.6pt solid #111111;
  padding: 0 3.2pt;
  font-size: 7pt;
  font-weight: 700;
  margin-left: 3.5pt;
  background: #f4f4f2;
}
.q-theme {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.55pt;
  color: #555555;
  font-style: italic;
  text-align: right;
  line-height: 1.18;
}
.q-stem p {
  margin: 0 0 2.5pt 0;
  font-weight: 600;
  font-size: 8.15pt;
  line-height: 1.35;
  color: #0d0d0d;
}
.q-stmt {
  margin: 1.8pt 0 1.8pt 11pt;
  text-indent: -9.5pt;
  font-weight: 400;
  font-size: 7.9pt;
  line-height: 1.33;
  color: #111111;
}
table.stem-tbl {
  width: 100%;
  border-collapse: collapse;
  margin: 3.5pt 0 4pt 0;
  font-size: 6.75pt;
  font-weight: 400;
  table-layout: auto;
  word-wrap: break-word;
}
table.stem-tbl th, table.stem-tbl td {
  border: 0.45pt solid #666666;
  padding: 2.3pt 2.8pt;
  text-align: left;
  vertical-align: top;
  line-height: 1.26;
}
table.stem-tbl th {
  background: #f0f0ed;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.15pt;
  font-weight: 700;
  text-transform: uppercase;
}
.options {
  margin: 2.6pt 0 3pt 0;
  display: grid;
  grid-template-columns: 1fr;
  row-gap: 1.3pt;
}
.options.two-up {
  grid-template-columns: 1fr 1fr;
  column-gap: 6pt;
}
.opt {
  font-size: 7.85pt;
  line-height: 1.31;
  padding-left: 13pt;
  text-indent: -13pt;
  color: #111111;
}
.opt-lbl {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-weight: 700;
  font-size: 7.45pt;
}
.ans-strip {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: #ebebea;
  padding: 2pt 5.5pt;
  margin: 2.5pt 0 1.5pt 0;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.6pt;
}
.ans-strip .ans-main { font-weight: 700; color: #111111; }
.ans-strip .ans-note { font-size: 6.8pt; color: #555555; font-style: italic; }

/* --- Key Terms (before solution, inside column; unboxed so Question stands out) --- */
.q-terms-box {
  margin: 2pt 0 4pt 0;
  background: transparent;
  padding: 1pt 0 1.5pt 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.q-terms-hdr {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.5pt;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #111111;
  margin-bottom: 2pt;
}
.q-term-item {
  font-size: 7.35pt;
  line-height: 1.30;
  margin: 0 0 2.2pt 0;
  color: #1a1a1a;
}
.q-term-item:last-child { margin-bottom: 0; }
.q-term-item strong {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.15pt;
  color: #111111;
}

/* --- Solution Sections --- */
.sol-sec { margin: 3.4pt 0 3.8pt 0; }
.sol-lbl {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.75pt;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #222222;
  margin: 0 0 2pt 0;
  break-after: avoid;
  page-break-after: avoid;
}

/* Inline Statement Analysis rows */
.stmt-row {
  font-size: 7.6pt;
  line-height: 1.34;
  padding: 1.6pt 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.stmt-head {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.15pt;
  font-weight: 700;
  margin-right: 2pt;
}
.stmt-head.v-ok { color: #111111; }
.stmt-head.v-no { color: #444444; }

/* Option Analysis rows */
.opt-an-row {
  font-size: 7.6pt;
  line-height: 1.34;
  padding: 1.6pt 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.opt-an-row.is-ans {
  background: #f3f3f0;
  padding: 2pt 3.8pt;
  margin: 1pt -3.8pt;
}
.ob-head {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
  font-weight: 700;
  margin-right: 2pt;
}

/* Additional Notes */
.va-group {
  margin: 2.4pt 0 3pt 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.va-title {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.4pt;
  font-weight: 700;
  color: #111111;
  margin: 0 0 1.3pt 0;
}
ul.va-list {
  margin: 0 0 0 10.5pt;
  padding: 0;
}
ul.va-list li {
  font-size: 7.45pt;
  line-height: 1.32;
  margin: 1.3pt 0;
  color: #1a1a1a;
}

/* Related PYQs (concept-based cross-reference) */
.rel-pyq {
  margin: 2.5pt 0 0 0;
  padding: 0;
  font-size: 6.95pt;
  line-height: 1.28;
  color: #262626;
  break-inside: avoid;
  page-break-inside: avoid;
}
.rel-lbl {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.1pt;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  color: #111111;
  margin-right: 3pt;
}
.rel-ref {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.7pt;
  font-weight: 700;
  color: #111111;
}
.sol-map-box {
  margin: 3.5pt 0 4pt 0;
  border: 0.5pt solid #888888;
  background: #ffffff;
  break-inside: avoid;
  page-break-inside: avoid;
}
.sol-map-cap {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 6.1pt;
  font-weight: 700;
  letter-spacing: 0.05em;
  text-transform: uppercase;
  color: #222222;
  background: #f4f4f1;
  border-bottom: 0.4pt solid #bbbbbb;
  padding: 2pt 4.5pt;
}

/* --- Answer Key Appendix --- */
.ak-chapter {
  margin: 0 0 9pt 0;
  break-inside: avoid;
  page-break-inside: avoid;
}
.ak-ch-title {
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 8.3pt;
  font-weight: 700;
  color: #111111;
  background: #f0f0ed;
  border-top: 1pt solid #111111;
  border-bottom: 0.5pt solid #888888;
  padding: 2.2pt 5pt;
  margin-bottom: 2.5pt;
}
.ak-grid {
  display: grid;
  grid-template-columns: repeat(8, 1fr);
  border-top: 0.4pt solid #a0a0a0;
  border-left: 0.4pt solid #a0a0a0;
  font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
  font-size: 7.2pt;
}
.ak-cell {
  border-right: 0.4pt solid #a0a0a0;
  border-bottom: 0.4pt solid #a0a0a0;
  padding: 2pt 3.5pt;
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.ak-cell .ak-q { color: #444444; font-size: 6.7pt; }
.ak-cell .ak-a { font-weight: 700; color: #111111; }
"""


def esc(s: str) -> str:
    return html.escape(str(s or ""))


def clean_theme(topic: str, theme: Optional[str]) -> str:
    if not theme:
        return ""
    t = theme.strip()
    prefix = f"{topic} — "
    if t.startswith(prefix):
        t = t[len(prefix):]
    return t.strip()


def format_stem(raw_stem: str) -> str:
    lines = raw_stem.replace("\r\n", "\n").split("\n")
    out: List[str] = []
    i = 0
    n = len(lines)
    stmt_re = re.compile(r"^\s*(?:([1-9]|[IVX]+)\.\s+|Statement[- ]?(I|II|1|2)\s*[:–-])(.*)$", re.I)

    while i < n:
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if "|" in line and (i + 1 < n and "|" in lines[i + 1]):
            tbl_lines = []
            while i < n and "|" in lines[i]:
                tbl_lines.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            if tbl_lines:
                out.append('<table class="stem-tbl">')
                out.append("<thead><tr>" + "".join(f"<th>{esc(c)}</th>" for c in tbl_lines[0]) + "</tr></thead>")
                out.append("<tbody>")
                for row in tbl_lines[1:]:
                    out.append("<tr>" + "".join(f"<td>{esc(c)}</td>" for c in row) + "</tr>")
                out.append("</tbody></table>")
                continue
        if stmt_re.match(line):
            out.append(f'<div class="q-stmt">{esc(line)}</div>')
            i += 1
            continue
        out.append(f"<p>{esc(line)}</p>")
        i += 1
    return "\n".join(out)


_STMT_LINE_RE = re.compile(r"^\s*(?:([1-9]|[IVX]+)\.\s+|Statement[- ]?(I|II|III|1|2|3)\s*[:–-])", re.I)
_COMBO_OPT_RE = re.compile(
    r"^(only\s+(one|two|three|four|five)|\d|i{1,3}\b|iv\b|v\b|both\s|neither\s|all\s+(the\s+)?(three|four|five|two|\d)|none(\s|$)|statement[- ]?i\b)",
    re.I,
)


def clean_solution_prose(txt: str, strip_prefix: str = "") -> str:
    """Trim redundant verdict echoes, trap clichés, and LLM em-dash fingerprints."""
    s = str(txt or "").strip()
    if not s:
        return ""
    s = re.sub(r"\bcommon\s+exam\s+traps?\s*[:\-–—]?\s*", "", s, flags=re.I)
    s = re.sub(r"^\s*(?:Notice the trap|Common trap|Exam trap)\s*[:\-–—]\s*", "", s, flags=re.I)
    s = re.sub(r"\s*\[\s*This is additional information[^\]]*\]", "", s, flags=re.I)
    s = re.sub(r"\s*\(\s*Source\s*:\s*[^)]+\)", "", s, flags=re.I)
    s = re.sub(r"\s+([.,;:])", r"\1", s)
    if strip_prefix == "stmt":
        s = re.sub(r"^\s*Statement\s+\d+\s+is\s+(?:true|false|correct|incorrect)\s*[:.,;—–-]?\s*", "", s, flags=re.I)
    elif strip_prefix == "opt":
        s = re.sub(r"^\s*(?:Option\s*\([a-d]\)|This\s+option)\s+is\s+(?:true|false|correct|incorrect)\s*[:.,;—–-]?\s*", "", s, flags=re.I)
    s = re.sub(r"\s+—\s+", ", ", s)
    s = re.sub(r"([A-Za-z0-9)])—([A-Za-z0-9(])", r"\1, \2", s)
    s = s.strip()
    if s and s[0].islower():
        s = s[0].upper() + s[1:]
    return s


def is_single_concept(q: dict) -> bool:
    """True only for plain single-concept MCQs (stem followed directly by (a)-(d) options)."""
    stem = (q.get("stem") or "").replace("\r\n", "\n")
    lines = [ln.strip() for ln in stem.split("\n") if ln.strip()]
    if any(_STMT_LINE_RE.match(ln) for ln in lines):
        return False
    if sum(1 for ln in lines if "|" in ln) >= 2:
        return False
    opts = q.get("options") or []
    vals = [str(o.get("text") or "").strip() for o in opts]
    if vals and sum(1 for v in vals if _COMBO_OPT_RE.match(v)) >= 3:
        return False
    return True


def render_question(
    q: dict,
    ch_qnum: int,
    related_items: Optional[List[dict]] = None,
    is_first: bool = False,
    svg_map: Optional[dict] = None,
) -> Tuple[str, str]:
    ans_raw = (q.get("answer") or "?").strip().upper()
    year = q["year"]
    theme_short = clean_theme(q.get("topic") or "", q.get("theme"))
    has_sol = bool(q.get("has_detailed_solution") and q.get("detailed_solution"))

    opts = q.get("options") or []
    max_opt_len = max((len(str(o.get("text") or "")) for o in opts), default=0)
    opt_cls = "options two-up" if max_opt_len <= 18 else "options"
    opts_html = "".join(
        f'<div class="opt"><span class="opt-lbl">({esc(str(o.get("label", "")).lower())})</span> {esc(o.get("text", ""))}</div>'
        for o in opts
    )

    blk_cls = "q-block first-q" if is_first else "q-block"
    parts = [
        f'<div class="{blk_cls}">',
        '  <div class="q-head-wrap">',
        '    <div class="q-meta">',
        f'      <div class="q-id">Q{ch_qnum}.<span class="q-year">{year}</span></div>',
        f'      <div class="q-theme">{esc(theme_short)}</div>' if theme_short else '      <div></div>',
        '    </div>',
        f'    <div class="q-stem">{format_stem(q.get("stem") or "")}</div>',
        f'    <div class="{opt_cls}">{opts_html}</div>',
        '    <div class="ans-strip">',
        f'      <span class="ans-main">Answer: {"Question Dropped (UPSC Official Key)" if ans_raw.upper() == "DROPPED" else f"({ans_raw.lower()})"}</span>',
        '      <span class="ans-note">Answer key only</span>' if not has_sol else '      <span></span>',
        '    </div>',
        '  </div>',
    ]

    def related_html() -> str:
        if not related_items:
            return ""
        segs = [
            f'<span class="rel-ref">Ch. {it["ch"]:02d}, Q{it["q"]} ({it["year"]})</span>' + (f' — {esc(it["label"])}' if it.get("label") else '')
            for it in related_items
        ]
        return f'  <div class="rel-pyq"><span class="rel-lbl">Similar PYQs:</span> {" &nbsp;·&nbsp; ".join(segs)}</div>'

    if not has_sol:
        rh = related_html()
        if rh:
            parts.append(rh)
        parts.append('</div>')
        return "\n".join(parts), "key_only"

    an = (q["detailed_solution"].get("analysis") or {})
    single = is_single_concept(q)
    sb = an.get("statementBreakdown") or []
    ob = an.get("optionBreakdown") or []

    # 1. Framed Key Terms Box BEFORE the solution (cap at 3 concise terms)
    kws = an.get("keywords") or []
    clean_kws = [k for k in kws if str(k.get("term") or "").strip() and str(k.get("shortNote") or "").strip()][:3]
    if clean_kws:
        items = "".join(
            f'<div class="q-term-item"><strong>{esc(str(k["term"]).strip())}:</strong> {esc(clean_solution_prose(str(k["shortNote"])))}</div>'
            for k in clean_kws
        )
        parts.append(
            '  <div class="q-terms-box">\n'
            '    <div class="q-terms-hdr">Key Terms</div>\n'
            f'    {items}\n'
            '  </div>'
        )

    # 2. Strict de-duplication:
    #    - Single-concept MCQ (stem + (a)-(d)) -> Option Analysis ONLY.
    #    - Multi-statement / table / assertion-reason -> Statement Analysis ONLY.
    show_sb = (not single and bool(sb)) or (single and not ob and bool(sb))
    show_ob = (single and bool(ob)) or (not single and not sb and bool(ob))
    kind = "single" if single else "multi"

    if show_sb:
        parts.append('  <div class="sol-sec">')
        parts.append('    <div class="sol-lbl">Statement Analysis</div>')
        for item in sb:
            sno = item.get("statementNo", "")
            ver = str(item.get("verdict") or "").strip()
            exp = clean_solution_prose(str(item.get("explanation") or ""), strip_prefix="stmt")
            is_ok = "correct" in ver.lower() and "incorrect" not in ver.lower()
            v_cls = "v-ok" if is_ok else "v-no"
            parts.append(
                f'    <div class="stmt-row">'
                f'<span class="stmt-head {v_cls}">Stmt. {esc(sno)} ({esc(ver)}):</span> '
                f'{esc(exp)}</div>'
            )
        parts.append('  </div>')

    if show_ob:
        parts.append('  <div class="sol-sec">')
        parts.append('    <div class="sol-lbl">Option Analysis</div>')
        for item in ob:
            lbl = str(item.get("label") or "").strip().lower()
            ver = str(item.get("verdict") or "").strip()
            exp = clean_solution_prose(str(item.get("explanation") or ""), strip_prefix="opt")
            is_ans = (lbl.upper() == ans_raw)
            row_cls = "opt-an-row is-ans" if is_ans else "opt-an-row"
            if ver in ("Correct Statement", "Incorrect Statement"):
                prefix = f"({esc(lbl)}) {esc(ver)} (Answer):" if is_ans else f"({esc(lbl)}) {esc(ver)}:"
            else:
                tag_txt = "Correct" if is_ans else "Incorrect"
                prefix = f"({esc(lbl)}) {esc(tag_txt)}:"
            parts.append(
                f'    <div class="{row_cls}">'
                f'<span class="ob-head">{prefix}</span> '
                f'{esc(exp)}</div>'
            )
        parts.append('  </div>')

    # 2b. Visual SVG Map for mapping-based Geography PYQs
    if svg_map and svg_map.get("svg"):
        parts.append(
            '  <div class="sol-map-box">\n'
            f'    <div class="sol-map-cap">Map · {esc(svg_map.get("title") or "")}</div>\n'
            f'    {svg_map["svg"]}\n'
            '  </div>'
        )

    # 3. Value Addition (NO taxonomy tags, NO inNews)
    va = an.get("valueAddition") or []
    if va:
        parts.append('  <div class="sol-sec">')
        parts.append('    <div class="sol-lbl">Value Addition</div>')
        for grp in va:
            if not isinstance(grp, dict):
                continue
            title = clean_solution_prose(str(grp.get("title") or ""))
            bullets = [
                clean_solution_prose(re.sub(r"^[•·]\s*", "", str(b).strip()))
                for b in (grp.get("bullets") or [])
                if str(b).strip()
            ]
            if not title and not bullets:
                continue
            parts.append('    <div class="va-group">')
            if title:
                parts.append(f'      <div class="va-title">{esc(title)}</div>')
            if bullets:
                parts.append('      <ul class="va-list">')
                for b in bullets:
                    parts.append(f'        <li>{esc(b)}</li>')
                parts.append('      </ul>')
            parts.append('    </div>')
        parts.append('  </div>')

    # 4. Concept-based Related PYQs (omitted for unique/one-off questions)
    rh = related_html()
    if rh:
        parts.append(rh)

    parts.append('</div>')
    return "\n".join(parts), kind


def render_html_doc(title: str, body_html: str) -> str:
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{esc(title)}</title>
<style>{CSS}</style>
</head>
<body>
{body_html}
</body>
</html>
"""


def chrome_pdf(html_path: Path, pdf_path: Path) -> None:
    cmd = [
        CHROME,
        "--headless=new",
        "--disable-gpu",
        "--no-pdf-header-footer",
        f"--print-to-pdf={pdf_path}",
        f"file://{html_path}",
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0 or not pdf_path.exists():
        raise RuntimeError(f"Chrome failed on {html_path}: {res.stderr}")


def build_front_matter(
    chapters: List[Tuple[int, str, List[dict]]],
    ch_pages: Dict[int, Tuple[int, int]],
    ak_range: Optional[Tuple[int, int]],
    total_pages: int,
    yr_counts: Dict[int, int],
    display_title: str = "Indian Economy",
    volume_label: str = "Volume I",
    slug: str = "econ",
    qr_base_url: str = "https://www.upscgpt.in",
) -> str:
    total_q = sum(len(qs) for _, _, qs in chapters)
    total_sol = sum(
        1 for _, _, qs in chapters for q in qs
        if q.get("has_detailed_solution") and q.get("detailed_solution")
    )
    cover_qr = make_qr_svg(f"{qr_base_url.rstrip('/')}/bb/{slug}", size_mm=13.5, dark="#111111")
    title_lines = display_title.split(" ", 1)
    title_html = "<br>".join(esc(p) for p in title_lines) if len(title_lines) == 2 else esc(display_title)

    blue_outer_cover = f"""
<div class="blue-cover">
  <div class="blue-cover-upper">
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="48" y1="20" x2="48" y2="380" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="115" y1="20" x2="115" y2="380" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <line x1="182" y1="20" x2="182" y2="380" stroke="rgba(255,255,255,0.06)" stroke-width="1"/>
      <rect x="28" y="300" width="26" height="80" fill="rgba(7,22,54,0.36)"/>
      <rect x="95" y="215" width="26" height="165" fill="rgba(7,22,54,0.40)"/>
      <rect x="162" y="105" width="26" height="275" fill="rgba(7,22,54,0.44)"/>
    </svg>

    <div class="blue-top">
      <div>
        <div class="blue-logo-sc">upsc<span class="gpt">gpt</span><span class="star">&#10022;</span></div>
        <div class="blue-series">The PYQ Blue Book &nbsp;·&nbsp; UPSC Prelims GS-I</div>
      </div>
      <div class="blue-badge">2011–2026 PYQs<br><span style="font-size:7pt;font-weight:600;letter-spacing:0.14em;opacity:0.88;">GS Paper I</span></div>
    </div>

    <div class="blue-hero">
      <div class="blue-kicker">UPSC Prelims 2027</div>
      <h1 class="blue-title">{title_html}</h1>
      <p class="blue-sub">Solved Previous Year Questions (2011–2026)</p>
    </div>
  </div>

  <div class="blue-cover-lower">
    <ul class="blue-feat-list">
      <li>Past 15+ Years Solved PYQs (2011–2026)</li>
      <li>Chapter-Wise &amp; Topic-Wise Syllabus Order</li>
      <li>Official UPSC Answer Keys</li>
      <li>Key Terms Before Every Solution</li>
      <li>Statement &amp; Option Analysis + Value Addition</li>
      <li>Concept-Linked Similar PYQs</li>
    </ul>

    <div class="blue-footer">
      <span>upscgpt.in</span>
      <span>+91 7709495797</span>
    </div>
  </div>
</div>
"""

    if slug == "polity":
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <path d="M52 175 A58 55 0 0 1 168 175" fill="none" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="110" y1="102" x2="110" y2="120" stroke="#b8b8b8" stroke-width="1.3"/>
      <circle cx="110" cy="99" r="3" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <rect x="38" y="175" width="144" height="12" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <rect x="30" y="187" width="160" height="8" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <line x1="48" y1="195" x2="48" y2="355" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="58" y1="195" x2="58" y2="355" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="86" y1="195" x2="86" y2="355" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="96" y1="195" x2="96" y2="355" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="124" y1="195" x2="124" y2="355" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="134" y1="195" x2="134" y2="355" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="162" y1="195" x2="162" y2="355" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="172" y1="195" x2="172" y2="355" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="24" y1="355" x2="196" y2="355" stroke="#b8b8b8" stroke-width="1.4"/>
      <line x1="16" y1="365" x2="204" y2="365" stroke="#b8b8b8" stroke-width="1.2"/>
    </svg>"""
    elif slug == "env":
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <path d="M110 85 C165 130 175 220 110 285 C45 220 55 130 110 85 Z" fill="none" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="110" y1="95" x2="110" y2="345" stroke="#b8b8b8" stroke-width="1.3"/>
      <line x1="110" y1="145" x2="145" y2="122" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="110" y1="185" x2="72" y2="160" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="110" y1="225" x2="148" y2="198" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="110" y1="255" x2="76" y2="230" stroke="#b8b8b8" stroke-width="1.0"/>
    </svg>"""
    elif slug == "geo":
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <circle cx="110" cy="215" r="78" fill="none" stroke="#b8b8b8" stroke-width="1.3"/>
      <ellipse cx="110" cy="215" rx="38" ry="78" fill="none" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="32" y1="215" x2="188" y2="215" stroke="#b8b8b8" stroke-width="1.1"/>
      <path d="M44 172 Q110 184 176 172" fill="none" stroke="#b8b8b8" stroke-width="1.0"/>
      <path d="M44 258 Q110 246 176 258" fill="none" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="110" y1="137" x2="110" y2="293" stroke="#b8b8b8" stroke-width="1.0"/>
    </svg>"""
    elif slug == "agri":
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="110" y1="105" x2="110" y2="355" stroke="#b8b8b8" stroke-width="1.3"/>
      <ellipse cx="96" cy="145" rx="10" ry="18" transform="rotate(-28 96 145)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <ellipse cx="124" cy="145" rx="10" ry="18" transform="rotate(28 124 145)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <ellipse cx="96" cy="185" rx="10" ry="18" transform="rotate(-28 96 185)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <ellipse cx="124" cy="185" rx="10" ry="18" transform="rotate(28 124 185)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <ellipse cx="96" cy="225" rx="10" ry="18" transform="rotate(-28 96 225)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <ellipse cx="124" cy="225" rx="10" ry="18" transform="rotate(28 124 225)" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <path d="M25 328 Q110 298 195 328" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <path d="M18 348 Q110 318 202 348" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
    </svg>"""
    elif slug == "modern":
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <rect x="44" y="125" width="132" height="190" rx="6" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <circle cx="110" cy="185" r="30" fill="none" stroke="#b8b8b8" stroke-width="1.1"/>
      <line x1="110" y1="155" x2="110" y2="215" stroke="#b8b8b8" stroke-width="0.9"/>
      <line x1="80" y1="185" x2="140" y2="185" stroke="#b8b8b8" stroke-width="0.9"/>
      <line x1="65" y1="240" x2="155" y2="240" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="65" y1="262" x2="155" y2="262" stroke="#b8b8b8" stroke-width="1.0"/>
      <line x1="65" y1="284" x2="130" y2="284" stroke="#b8b8b8" stroke-width="1.0"/>
    </svg>"""
    else:
        bw_motif_svg = """
    <svg class="blue-motif" viewBox="0 0 220 380" preserveAspectRatio="none" aria-hidden="true">
      <line x1="0" y1="60" x2="220" y2="60" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="125" x2="220" y2="125" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="190" x2="220" y2="190" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="255" x2="220" y2="255" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="0" y1="320" x2="220" y2="320" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="48" y1="20" x2="48" y2="380" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="115" y1="20" x2="115" y2="380" stroke="#e2e2e2" stroke-width="0.8"/>
      <line x1="182" y1="20" x2="182" y2="380" stroke="#e2e2e2" stroke-width="0.8"/>
      <rect x="28" y="300" width="26" height="80" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <rect x="95" y="215" width="26" height="165" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <rect x="162" y="105" width="26" height="275" fill="none" stroke="#b8b8b8" stroke-width="1.2"/>
      <polyline points="41,280 108,195 175,85" fill="none" stroke="#999999" stroke-width="1.3" stroke-dasharray="4,3"/>
    </svg>"""

    inside_cover = f"""
<div class="bw-cover">
  <div class="bw-cover-upper">
    {bw_motif_svg}

    <div class="bw-top">
      <div>
        <div class="bw-logo-sc">upsc<span class="gpt">gpt</span><span class="star">&#10022;</span></div>
        <div class="bw-series">The PYQ Blue Book &nbsp;·&nbsp; UPSC Prelims GS-I</div>
      </div>
      <div class="bw-badge">2011–2026 PYQs<br><span style="font-size:7pt;font-weight:600;letter-spacing:0.14em;color:#444444;">GS Paper I</span></div>
    </div>

    <div class="blue-hero">
      <div class="bw-kicker">UPSC Prelims 2027</div>
      <h1 class="bw-title">{title_html}</h1>
      <p class="bw-sub">Solved Previous Year Questions (2011–2026)</p>
    </div>
  </div>

  <div class="bw-cover-lower">
    <ul class="blue-feat-list">
      <li>Past 15+ Years Solved PYQs (2011–2026)</li>
      <li>Chapter-Wise &amp; Topic-Wise Syllabus Order</li>
      <li>Official UPSC Answer Keys</li>
      <li>Key Terms Before Every Solution</li>
      <li>Statement &amp; Option Analysis + Value Addition</li>
      <li>Concept-Linked Similar PYQs</li>
    </ul>

    <div class="bw-footer">
      <span>upscgpt.in &nbsp;·&nbsp; +91 7709495797</span>
      <div class="bb-qr-wrap">
        <div class="bb-qr-txt" style="color:#333333;">Scan to Practice<br>Online on <span style="text-transform:none;font-weight:700;">upscgpt</span></div>
        <div class="bb-qr-box" style="border-color:#111111;">{cover_qr}</div>
      </div>
    </div>
  </div>
</div>
"""

    toc_rows = []
    for ch_no, topic, qs in chapters:
        sp, ep = ch_pages[ch_no]
        pg_lbl = f"{sp}" if sp == ep else f"{sp}–{ep}"
        toc_rows.append(
            f"<tr>"
            f'<td class="toc-ch">Ch. {ch_no:02d}</td>'
            f"<td>{esc(topic)}</td>"
            f'<td class="c">{len(qs)}</td>'
            f'<td class="r toc-pg">{pg_lbl}</td>'
            f"</tr>"
        )
    if ak_range is not None:
        ak_lbl = f"{ak_range[0]}" if ak_range[0] == ak_range[1] else f"{ak_range[0]}–{ak_range[1]}"
        toc_rows.append(
            f"<tr>"
            f'<td class="toc-ch">App.</td>'
            f"<td>Consolidated Answer Key (Ch. 01–{len(chapters):02d})</td>"
            f'<td class="c">{total_q}</td>'
            f'<td class="r toc-pg">{ak_lbl}</td>'
            f"</tr>"
        )
    tot_label = f"Total · {len(chapters)} Chapters + Answer Key" if ak_range is not None else f"Total · {len(chapters)} Chapters"
    toc_rows.append(
        f'<tr class="toc-total">'
        f'<td colspan="2">{tot_label}</td>'
        f'<td class="c">{total_q}</td>'
        f'<td class="r">{total_pages} pp.</td>'
        f"</tr>"
    )

    years = sorted(yr_counts.keys())

    def make_yr_table(ylist: List[int]) -> str:
        ths = "".join(f"<th>{y}</th>" for y in ylist)
        tds = "".join(f"<td>{yr_counts[y]}</td>" for y in ylist)
        return (
            f'<table class="yr-grid">'
            f"<tr><th style='width:52pt;'>Year</th>{ths}</tr>"
            f"<tr><td class='lbl'>Questions</td>{tds}</tr>"
            f"</table>"
        )

    max_ch = max(len(qs) for _, _, qs in chapters)
    bars = []
    for ch_no, topic, qs in sorted(chapters, key=lambda x: -len(x[2])):
        pct = 100.0 * len(qs) / max_ch
        bars.append(
            f'<div class="bar-row">'
            f'<div class="bar-lbl">{esc(topic)}</div>'
            f'<div class="bar-track"><div class="bar-fill" style="width:{pct:.1f}%;"></div></div>'
            f'<div class="bar-val">{len(qs)}</div>'
            f'</div>'
        )

    toc_page = f"""
<h2 class="toc-title">Contents</h2>
<table class="toc-table">
  <thead>
    <tr>
      <th style="width:42pt;">Ch.</th>
      <th>Chapter Title (Syllabus Order)</th>
      <th class="c" style="width:56pt;">Questions</th>
      <th class="r" style="width:62pt;">Pages</th>
    </tr>
  </thead>
  <tbody>
    {"".join(toc_rows)}
  </tbody>
</table>
<div class="sub-heading">Year-Wise Distribution (2011–2026)</div>
{make_yr_table(years[:8])}
{make_yr_table(years[8:])}
<div class="sub-heading">Chapter-Wise Weightage (Total = {total_q} Questions)</div>
<div>{"".join(bars)}</div>
<div class="legend-note">
  <strong>Reading Order:</strong> Questions flow continuously across two columns from <strong>2026 down to 2011</strong> inside each chapter. After each question's options and answer key, a framed <strong>Key Terms</strong> box appears first, followed by <em>Statement Analysis</em> or <em>Option Analysis</em>, <em>Value Addition</em>, and concept-linked <em>Similar PYQs</em> where applicable. Scan any chapter QR code to practice interactively on <strong>upscgpt.in</strong>.
</div>
"""
    return blue_outer_cover + inside_cover + toc_page


def build_back_matter(
    chapters: List[Tuple[int, str, List[dict]]],
    display_title: str,
    subject_key: str,
    slug: str,
    qr_base_url: str,
    need_spacer_page: bool = True,
) -> Tuple[str, int]:
    """Build 1-page Revision Tracker (when need_spacer_page=True to keep total pages even) + Back Cover."""
    parts = []
    bm_count = 1
    if need_spacer_page:
        bm_count = 2
        rev_rows = []
        for ch_no, topic, qs in chapters:
            rev_rows.append(
                f"<tr>"
                f'<td class="toc-ch">Ch. {ch_no:02d}</td>'
                f"<td>{esc(topic)}</td>"
                f'<td class="c">{len(qs)}</td>'
                f'<td class="c"><span class="chk-sq"></span></td>'
                f'<td class="c"><span class="chk-sq"></span></td>'
                f'<td class="c"><span class="chk-sq"></span></td>'
                f'<td class="c">____ / {len(qs)}</td>'
                f"</tr>"
            )
        notes_lines = "".join('<div class="note-line"></div>' for _ in range(max(4, 14 - len(chapters) // 2)))
        parts.append(f"""
<h2 class="rev-title">Revision Tracker &amp; Mistake Log</h2>
<p class="rev-sub">Track 3 full revisions of <strong>{esc(display_title)}</strong> and log high-yield trap areas before Prelims.</p>
<table class="rev-table">
  <thead>
    <tr>
      <th style="width:38pt;">Ch.</th>
      <th>Chapter</th>
      <th class="c" style="width:34pt;">Qs</th>
      <th class="c" style="width:36pt;">Rev 1</th>
      <th class="c" style="width:36pt;">Rev 2</th>
      <th class="c" style="width:36pt;">Rev 3</th>
      <th class="c" style="width:54pt;">Score</th>
    </tr>
  </thead>
  <tbody>{"".join(rev_rows)}</tbody>
</table>
<div class="notes-box">
  <div class="notes-box-hdr">Personal High-Yield Traps &amp; Last-Week Revision Notes</div>
  {notes_lines}
</div>
""")

    main_qr = make_qr_svg(f"{qr_base_url.rstrip('/')}/bb/{slug}", size_mm=21.0, dark="#102442")
    vols = [
        ("Indian Economy", "Economy"),
        ("Indian Polity", "Indian Polity"),
        ("Environment & Ecology", "Environment"),
        ("Geography", "Geography"),
        ("Agriculture", "Agriculture"),
        ("Modern History", "Modern History"),
        ("Science & Technology", "Science & Technology"),
        ("Art, Culture & Ancient", "Art & Culture"),
    ]
    vol_cards = "".join(
        f'<div class="back-vol{" active" if s == subject_key else ""}">'
        f'<div class="back-vol-name">{n}</div>'
        f'</div>'
        for n, s in vols
    )
    parts.append(f"""
<div class="back-cover">
  <div class="back-cover-upper">
    <div class="blue-top">
      <div>
        <div class="blue-logo-sc">upsc<span class="gpt">gpt</span><span class="star">&#10022;</span></div>
        <div class="blue-series">The PYQ Blue Book Series &nbsp;·&nbsp; UPSC Prelims GS-I</div>
      </div>
      <div class="blue-badge">2011–2026 PYQs<br><span style="font-size:7pt;font-weight:600;letter-spacing:0.14em;opacity:0.88;">UPSC Prelims</span></div>
    </div>

    <div style="margin:auto 0;">
      <div class="back-series-hdr">Complete Prelims Subject Series</div>
      <div class="back-series-grid">{vol_cards}</div>
    </div>
  </div>

  <div class="back-cover-lower">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:8mm;">
      <div style="flex:1;">
        <div style="font-family:Georgia,serif;font-size:13.5pt;font-weight:700;color:#0e2444;margin-bottom:3mm;">Practice Online with Mock Simulator &amp; Interactive Atlas</div>
        <ul class="blue-feat-list" style="gap:2.2mm;">
          <li style="font-size:9pt;">Attempt chapter-wise drills &amp; full-length timed mocks (-0.33 marking)</li>
          <li style="font-size:9pt;">Explore 16-year trend analytics &amp; Places in News Atlas</li>
          <li style="font-size:9pt;">Build your Daily 10-Question Prelims Streak at <strong>upscgpt.in</strong></li>
        </ul>
      </div>
      <div style="text-align:center;">
        <div class="bb-qr-box" style="display:inline-block;background:#ffffff;">{main_qr}</div>
        <div style="font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:6.8pt;font-weight:700;letter-spacing:0.04em;color:#14325c;margin-top:3pt;">upscgpt.in/bb/{esc(slug)}</div>
      </div>
    </div>

    <div class="blue-footer">
      <span>upscgpt.in &nbsp;·&nbsp; Built for Serious UPSC Aspirants</span>
      <span>+91 7709495797 &nbsp;·&nbsp; nikhil@upscgpt.in</span>
    </div>
  </div>
</div>
""")
    return "\n".join(parts), bm_count


def build_answer_key(chapters: List[Tuple[int, str, List[dict]]]) -> str:
    parts = [
        '<div class="ch-opener">',
        '  <div class="ch-kicker">Appendix</div>',
        '  <div class="ch-title-row">',
        '    <h1 class="ch-title">Consolidated Answer Key</h1>',
        '    <div class="ch-meta">All 260 Questions · Chapters 01–15</div>',
        '  </div>',
        '</div>',
    ]
    for ch_no, topic, qs in chapters:
        cells = [
            f'<div class="ak-cell"><span class="ak-q">Q{idx} ({str(q["year"])[2:]})</span><span class="ak-a">{esc((q.get("answer") or "?").strip().upper())}</span></div>'
            for idx, q in enumerate(qs, start=1)
        ]
        parts.append('<div class="ak-chapter">')
        parts.append(f'  <div class="ak-ch-title">Ch. {ch_no:02d} · {esc(topic)} ({len(qs)} Questions)</div>')
        parts.append(f'  <div class="ak-grid">{"".join(cells)}</div>')
        parts.append('</div>')
    return "\n".join(parts)


def main() -> None:
    parser = argparse.ArgumentParser(description="Build 2-column UPSCGPT PYQ Blue Book PDF")
    parser.add_argument("--subject", default="Economy", help="Source subject name in JSON (e.g. Economy, Indian Polity)")
    parser.add_argument("--title", default=None, help="Display title on cover/headers")
    parser.add_argument("--volume", default=None, help="Volume label (e.g. Volume I)")
    parser.add_argument("--slug", default=None, help="Short QR redirect slug (e.g. econ)")
    parser.add_argument("--src", type=Path, default=DEFAULT_SRC_JSON, help="Path to PYQ JSON export")
    parser.add_argument("--related-map", type=Path, default=None, help="Path to curated related PYQs JSON")
    parser.add_argument("--out", type=Path, default=None, help="Output PDF path")
    parser.add_argument("--qr-base-url", default="https://www.upscgpt.in", help="Base URL for QR redirects")
    parser.add_argument("--no-back-matter", action="store_true", help="Omit revision tracker & back cover")
    parser.add_argument("--no-watermark", action="store_true", help="Omit diagonal UPSCGPT background watermark")
    parser.add_argument("--with-answer-key", action="store_true", help="Include Consolidated Answer Key appendix")
    args = parser.parse_args()

    subj_key = args.subject
    def_title, def_vol, def_slug = SUBJECT_DEFAULTS.get(subj_key, (subj_key, "Subject Edition", re.sub(r"[^a-z0-9]+", "-", subj_key.lower()).strip("-")))
    display_title = args.title or def_title
    volume_label = args.volume or def_vol
    slug = args.slug or def_slug
    qr_base = args.qr_base_url.rstrip("/")

    rel_json = args.related_map or DEFAULT_RELATED_MAPS.get(subj_key)

    out_pdf = args.out or (REPO_DIR / "out" / f"UPSCGPT_{display_title.replace(' ', '_')}_PYQ_BlueBook_2011-2026.pdf")
    work_dir = DEFAULT_WORK_DIR / slug
    preview_dir = DEFAULT_PREVIEW_DIR / slug
    work_dir.mkdir(parents=True, exist_ok=True)
    preview_dir.mkdir(parents=True, exist_ok=True)
    out_pdf.parent.mkdir(parents=True, exist_ok=True)

    raw = json.load(open(args.src, encoding="utf-8"))
    patch_dir = REPO_DIR / "patches"
    if patch_dir.exists():
        for pf in sorted(patch_dir.glob("*.json")):
            patch_data = json.load(open(pf, encoding="utf-8"))
            for r in raw:
                if r.get("id") in patch_data:
                    pdata = patch_data[r["id"]]
                    r["has_detailed_solution"] = True
                    r["detailed_solution"] = pdata
                    if not (r.get("answer") or "").strip() and isinstance(pdata, dict) and pdata.get("answer"):
                        r["answer"] = pdata["answer"]
    related_map: Dict[str, List[dict]] = json.load(open(rel_json, encoding="utf-8")) if (rel_json and rel_json.exists()) else {}
    svg_json = DEFAULT_SVG_MAPS.get(subj_key)
    svg_maps: Dict[str, dict] = json.load(open(svg_json, encoding="utf-8")) if (svg_json and svg_json.exists()) else {}
    subj_rows = [r for r in raw if r.get("subject") == subj_key]
    for r in subj_rows:
        if r.get("id") in TOPIC_OVERRIDES:
            r["topic"] = TOPIC_OVERRIDES[r["id"]]
    # Deduplicate identical stems within the same year (e.g., Agriculture DB duplicates)
    dedup_best: Dict[Tuple[int, str], dict] = {}
    for r in subj_rows:
        dkey = (r.get("year") or 0, " ".join((r.get("stem") or "").split())[:110].lower())
        prev = dedup_best.get(dkey)
        if prev is None:
            dedup_best[dkey] = r
        else:
            cur_sc = (1 if r.get("has_detailed_solution") else 0, len(json.dumps(r.get("detailed_solution") or "")))
            prv_sc = (1 if prev.get("has_detailed_solution") else 0, len(json.dumps(prev.get("detailed_solution") or "")))
            if cur_sc > prv_sc:
                dedup_best[dkey] = r
    subj_rows = list(dedup_best.values())
    assert len(subj_rows) > 0, f"No questions found for subject={subj_key!r}"

    chapters: List[Tuple[int, str, List[dict]]] = []
    if subj_key in SUBJECT_TOPIC_GROUPS:
        topic_to_ch = {t: ch_name for ch_name, tlist in SUBJECT_TOPIC_GROUPS[subj_key] for t in tlist}
        by_ch: Dict[str, List[dict]] = defaultdict(list)
        for r in subj_rows:
            t = r.get("topic") or "Miscellaneous"
            by_ch[topic_to_ch.get(t, "Miscellaneous Governance & Polity")].append(r)
        for ch_no, (ch_name, _) in enumerate(SUBJECT_TOPIC_GROUPS[subj_key], start=1):
            qs = sorted(by_ch.get(ch_name, []), key=lambda q: (-q["year"], q.get("question_no") or 0))
            if qs:
                chapters.append((ch_no, ch_name, qs))
    else:
        by_topic: Dict[str, List[dict]] = defaultdict(list)
        min_order: Dict[str, int] = {}
        for r in subj_rows:
            t = r.get("topic") or "Miscellaneous"
            by_topic[t].append(r)
            so = r.get("syllabus_order") if r.get("syllabus_order") is not None else 99999
            min_order[t] = min(min_order.get(t, 99999), so)
        for ch_no, topic in enumerate(sorted(by_topic.keys(), key=lambda t: (min_order[t], t)), start=1):
            qs = sorted(by_topic[topic], key=lambda q: (-q["year"], q.get("question_no") or 0))
            chapters.append((ch_no, topic, qs))

    yr_counts = Counter(r["year"] for r in subj_rows)
    footer_brand = f"upscgpt  ·  upscgpt.in  ·  {display_title} PYQs (2011–2026)"

    ch_pdfs: List[Tuple[int, str, Path, int]] = []
    ch_pages: Dict[int, Tuple[int, int]] = {}
    cur_pg = 4

    kind_counts: Counter = Counter()
    print(f"Rendering {len(chapters)} chapters for {display_title} ({len(subj_rows)} Qs, UPSCGPT branded + QRs)...")
    for ch_no, topic, qs in chapters:
        n_sol = sum(1 for q in qs if q.get("has_detailed_solution") and q.get("detailed_solution"))
        meta_str = f"{len(qs)} Questions · {n_sol} Solved" if n_sol == len(qs) else f"{len(qs)} Questions · {n_sol} Solved, {len(qs)-n_sol} Key Only"
        yrs = sorted({q["year"] for q in qs})
        yr_span = f"{yrs[0]}–{yrs[-1]}" if len(yrs) > 1 else str(yrs[0])
        ch_qr = make_qr_svg(f"{qr_base}/bb/{slug}-{ch_no:02d}", size_mm=11.0, dark="#111111")

        q_blocks = []
        for idx, q in enumerate(qs, start=1):
            code = f"C{ch_no:02d}Q{idx:02d}"
            html_blk, knd = render_question(q, idx, related_items=related_map.get(code), is_first=(idx == 1), svg_map=svg_maps.get(q.get("id")))
            q_blocks.append(html_blk)
            kind_counts[knd] += 1
        body = (
            '<div class="two-col">\n'
            '<div class="ch-opener">\n'
            '  <div class="ch-opener-left">\n'
            f'    <div class="ch-kicker">Chapter {ch_no:02d} of {len(chapters)} · {yr_span}</div>\n'
            '    <div class="ch-title-row">\n'
            f'      <h1 class="ch-title">{esc(topic)}</h1>\n'
            f'      <div class="ch-meta">{esc(meta_str)}</div>\n'
            '    </div>\n'
            '  </div>\n'
            '  <div class="ch-opener-qr">\n'
            f'    {ch_qr}\n'
            '    <div class="ch-qr-cap">Scan to<br>Practice<br>Chapter</div>\n'
            '  </div>\n'
            '</div>\n'
            + "\n".join(q_blocks)
            + "\n</div>"
        )

        html_path = work_dir / f"ch_{ch_no:02d}.html"
        pdf_path = work_dir / f"ch_{ch_no:02d}.pdf"
        html_path.write_text(render_html_doc(f"Ch. {ch_no:02d} — {topic}", body), encoding="utf-8")
        chrome_pdf(html_path, pdf_path)

        d = fitz.open(pdf_path)
        np = len(d)
        d.close()
        ch_pages[ch_no] = (cur_pg, cur_pg + np - 1)
        ch_pdfs.append((ch_no, topic, pdf_path, np))
        print(f"  Ch. {ch_no:02d} {topic:<44} -> {np:>2} pp (pp. {cur_pg}–{cur_pg + np - 1})")
        cur_pg += np

    ak_pdf = work_dir / "answer_key.pdf"
    ak_np = 0
    ak_range: Optional[Tuple[int, int]] = None
    if args.with_answer_key:
        ak_html = work_dir / "answer_key.html"
        ak_html.write_text(render_html_doc("Consolidated Answer Key", build_answer_key(chapters)), encoding="utf-8")
        chrome_pdf(ak_html, ak_pdf)
        d_ak = fitz.open(ak_pdf)
        ak_np = len(d_ak)
        d_ak.close()
        ak_range = (cur_pg, cur_pg + ak_np - 1)
        cur_pg += ak_np

    pages_before_bm = cur_pg - 1
    bm_pdf = work_dir / "back_matter.pdf"
    bm_np = 0
    if not args.no_back_matter:
        need_spacer = (pages_before_bm % 2 == 0)
        bm_html_str, bm_np = build_back_matter(chapters, display_title, subj_key, slug, qr_base, need_spacer_page=need_spacer)
        bm_html = work_dir / "back_matter.html"
        bm_html.write_text(render_html_doc(f"{display_title} — Revision & Back Cover", bm_html_str), encoding="utf-8")
        chrome_pdf(bm_html, bm_pdf)
        d_bm = fitz.open(bm_pdf)
        bm_np = len(d_bm)
        d_bm.close()

    total_pages = pages_before_bm + bm_np
    if ak_range is not None:
        print(f"  App.   Consolidated Answer Key                      -> {ak_np:>2} pp (pp. {ak_range[0]}–{ak_range[1]})")
    if bm_np:
        print(f"  Back   Revision Tracker + UPSCGPT Back Cover        -> {bm_np:>2} pp (pp. {pages_before_bm + 1}–{total_pages})")

    fm_html = work_dir / "front_matter.html"
    fm_pdf = work_dir / "front_matter.pdf"
    fm_html.write_text(
        render_html_doc(
            f"{display_title} — UPSCGPT PYQ Blue Book (2011–2026)",
            build_front_matter(chapters, ch_pages, ak_range, total_pages, yr_counts, display_title, volume_label, slug, qr_base),
        ),
        encoding="utf-8",
    )
    chrome_pdf(fm_html, fm_pdf)
    d_fm = fitz.open(fm_pdf)
    assert len(d_fm) == 3, f"Front matter spilled to {len(d_fm)} pages!"
    d_fm.close()

    # Merge
    master = fitz.open()
    page_section: List[Tuple[str, str]] = []

    d_fm = fitz.open(fm_pdf)
    master.insert_pdf(d_fm)
    d_fm.close()
    page_section.append(("", ""))
    page_section.append(("", ""))
    page_section.append(("Contents & Weightage", footer_brand))

    for ch_no, topic, pdf_path, np in ch_pdfs:
        dc = fitz.open(pdf_path)
        master.insert_pdf(dc)
        dc.close()
        for _ in range(np):
            page_section.append((f"Ch. {ch_no:02d}: {topic}", footer_brand))

    if ak_range is not None:
        d_ak = fitz.open(ak_pdf)
        master.insert_pdf(d_ak)
        d_ak.close()
        for _ in range(ak_np):
            page_section.append(("Appendix: Consolidated Answer Key", footer_brand))

    if bm_np:
        d_bm = fitz.open(bm_pdf)
        master.insert_pdf(d_bm)
        d_bm.close()
        if bm_np == 2:
            page_section.append(("Revision Tracker & Mistake Log", footer_brand))
        page_section.append(("", ""))

    # Stamp crisp vector headers & continuous page numbers
    margin_x = 8.5 * 72.0 / 25.4
    hdr_y = 21.0
    hdr_line_y = 25.0
    ftr_line_y = A4_H - 27.0
    ftr_y = A4_H - 17.5
    gray_txt = (0.28, 0.28, 0.28)
    gray_rule = (0.55, 0.55, 0.55)
    hdr_left_txt = f"{display_title.upper()}  ·  UPSC CSE PRELIMS (2011–2026)"

    for i in range(1, len(master)):
        right_hdr, left_ftr = page_section[i]
        if not right_hdr and not left_ftr:
            continue
        pg = master[i]
        w = pg.rect.width
        h = pg.rect.height
        if not args.no_watermark and i >= 1:
            pg.wrap_contents()
            wm_txt = "upscgpt  ·  upscgpt.in"
            wm_fs = 44.0
            wm_font = fitz.Font("hebo")
            wm_w = wm_font.text_length(wm_txt, fontsize=wm_fs)
            cx, cy = w / 2.0, h / 2.0
            tw = fitz.TextWriter(pg.rect)
            tw.append(fitz.Point(cx - wm_w / 2.0, cy + wm_fs * 0.3), wm_txt, font=wm_font, fontsize=wm_fs)
            tw.write_text(pg, color=(0.08, 0.18, 0.35), opacity=0.07, morph=(fitz.Point(cx, cy), fitz.Matrix(-40)), overlay=True)
        pg.draw_line(fitz.Point(margin_x, hdr_line_y), fitz.Point(w - margin_x, hdr_line_y), color=gray_rule, width=0.45)
        pg.insert_text(fitz.Point(margin_x, hdr_y), hdr_left_txt, fontsize=6.6, fontname="helv", color=gray_txt)
        rw = fitz.get_text_length(right_hdr, fontname="helv", fontsize=6.6)
        pg.insert_text(fitz.Point(w - margin_x - rw, hdr_y), right_hdr, fontsize=6.6, fontname="helv", color=gray_txt)

        pg.draw_line(fitz.Point(margin_x, ftr_line_y), fitz.Point(w - margin_x, ftr_line_y), color=gray_rule, width=0.45)
        pg.insert_text(fitz.Point(margin_x, ftr_y), left_ftr, fontsize=6.6, fontname="helv", color=gray_txt)
        pnum = f"Page {i + 1} of {total_pages}"
        pw = fitz.get_text_length(pnum, fontname="helv", fontsize=6.7)
        pg.insert_text(fitz.Point(w - margin_x - pw, ftr_y), pnum, fontsize=6.7, fontname="helv", color=(0.1, 0.1, 0.1))

    # Bookmarks + clickable TOC links
    toc = [[1, "Cover", 1], [1, "Inside Title Page", 2], [1, "Contents & Weightage", 3]]
    for ch_no, topic, _, _ in ch_pdfs:
        toc.append([1, f"Ch. {ch_no:02d}: {topic}", ch_pages[ch_no][0]])
    if ak_range is not None:
        toc.append([1, "Appendix: Consolidated Answer Key", ak_range[0]])
    if bm_np == 2:
        toc.append([1, "Revision Tracker & Mistake Log", pages_before_bm + 1])
    if bm_np:
        toc.append([1, "Back Cover", total_pages])
    master.set_toc(toc)

    toc_pg = master[2]
    for ch_no, topic, _, _ in ch_pdfs:
        hits = [r for r in toc_pg.search_for(topic) if 45 < r.y0 < 470]
        if hits:
            r = hits[0]
            toc_pg.insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(margin_x, r.y0 - 2.5, toc_pg.rect.width - margin_x, r.y1 + 2.5), "page": ch_pages[ch_no][0] - 1})
    if ak_range is not None:
        ak_hits = [r for r in toc_pg.search_for("Consolidated Answer Key") if 45 < r.y0 < 490]
        if ak_hits:
            r = ak_hits[0]
            toc_pg.insert_link({"kind": fitz.LINK_GOTO, "from": fitz.Rect(margin_x, r.y0 - 2.5, toc_pg.rect.width - margin_x, r.y1 + 2.5), "page": ak_range[0] - 1})

    # Make Q#. [YEAR] headers clickable to /bb/q/<id> + Similar PYQs clickable inside PDF
    q_page_lookup: Dict[Tuple[int, int], int] = {}
    q_id_lookup: Dict[Tuple[int, int], str] = {
        (ch_no, idx): str(q.get("id") or "")
        for ch_no, _, qs in chapters
        for idx, q in enumerate(qs, start=1)
        if q.get("id")
    }
    q_hdr_re = re.compile(r"\bQ(\d+)\.\s*\n?\s*(20\d{2})\b")
    linked_q_urls = 0
    for ch_no, _, _, _ in ch_pdfs:
        sp, ep = ch_pages[ch_no]
        for p_idx in range(sp - 1, ep):
            pg = master[p_idx]
            txt = pg.get_text()
            for m in q_hdr_re.finditer(txt):
                qn = int(m.group(1))
                if (ch_no, qn) not in q_page_lookup:
                    q_page_lookup[(ch_no, qn)] = p_idx
                qid = q_id_lookup.get((ch_no, qn))
                if qid:
                    for rect in pg.search_for(f"Q{qn}."):
                        if rect.height < 13.0:
                            pg.insert_link({
                                "kind": fitz.LINK_URI,
                                "from": fitz.Rect(rect.x0 - 1, rect.y0 - 1, rect.x1 + 28, rect.y1 + 1),
                                "uri": f"{qr_base}/bb/q/{qid}",
                            })
                            linked_q_urls += 1
                            break

    rel_ref_re = re.compile(r"Ch\.\s*(\d+),\s*Q(\d+)\s*\(\d{4}\)")
    linked_rel = 0
    rel_end_idx = (ak_range[0] - 1) if ak_range is not None else pages_before_bm
    for p_idx in range(3, rel_end_idx):
        pg = master[p_idx]
        hits = pg.search_for("SIMILAR PYQS:")
        if not hits:
            continue
        txt = pg.get_text()
        for m in rel_ref_re.finditer(txt):
            tgt_ch, tgt_q = int(m.group(1)), int(m.group(2))
            tgt_pg = q_page_lookup.get((tgt_ch, tgt_q), ch_pages.get(tgt_ch, (1, 1))[0] - 1)
            ref_str = m.group(0)
            for rect in pg.search_for(ref_str):
                if rect.height < 11.5:
                    pg.insert_link({"kind": fitz.LINK_GOTO, "from": rect, "page": tgt_pg})
                    linked_rel += 1
    print(f"      Inserted {linked_q_urls} clickable question URLs (/bb/q/<id>) & {linked_rel} Similar PYQ PDF links")

    master.set_metadata({
        "title": f"{display_title} — UPSCGPT PYQ Blue Book (2011–2026)",
        "subject": f"{len(subj_rows)} Questions · UPSCGPT Print & Digital Edition",
        "author": "UPSCGPT (upscgpt.in)",
    })
    master.save(out_pdf, garbage=4, deflate=True)
    master.close()

    print(f"\nDONE: {out_pdf}")
    print(f"      {total_pages} pages ({(total_pages + 1) // 2} duplex sheets) · {out_pdf.stat().st_size:,} bytes · {len(toc)} bookmarks")
    print(f"      Modes: single-concept (Option Analysis)={kind_counts['single']}, multi-stmt (Statement Analysis)={kind_counts['multi']}, key_only={kind_counts['key_only']}")

    # Previews
    check = fitz.open(out_pdf)
    preview_idxs = [0, 1, 2, ch_pages[1][0] - 1, ch_pages[min(6, len(chapters))][0] - 1]
    if ak_range is not None:
        preview_idxs.append(ak_range[0] - 1)
    if bm_np:
        preview_idxs.append(total_pages - 2 if bm_np == 2 else total_pages - 1)
        preview_idxs.append(total_pages - 1)
    for idx in sorted(set(i for i in preview_idxs if 0 <= i < len(check))):
        check[idx].get_pixmap(dpi=120).save(preview_dir / f"page_{idx + 1:03d}.png")
    check.close()
    print(f"Rendered visual QA PNGs to {preview_dir}")


if __name__ == "__main__":
    main()
