#!/usr/bin/env python3
"""Curated, CONCEPT-BASED (non-keyword) Related PYQ index for Indian Economy (2011–2026).

Every link is explicitly chosen for testing the same underlying UPSC concept,
mechanism, institution, law, or flagship policy — NOT surface word overlap.
One-off/unique questions are intentionally omitted (no forced filler).
"""

import json
from collections import defaultdict
from pathlib import Path

ART_DIR = Path("/Users/nikhilwandhe/.gemini/antigravity/brain/ab0bb171-07ff-49cf-bc2c-4eb4a3f35b42")
SRC_JSON = Path("/Users/nikhilwandhe/Desktop/UPSC_CSE_PYQ_Export/upsc_cse_prelims_pyqs_all.json")
OUT_JSON = ART_DIR / "scratch" / "economy_related_pyqs.json"

# Short human-readable labels for targets (exact concept, 2–5 words)
LABELS = {
    "C01Q01": "Dropshipping e-commerce",
    "C01Q06": "Economy sectors classification",
    "C01Q07": "Fixed vs. working capital",
    "C01Q08": "PM-SYM pension scheme",
    "C01Q09": "Tangible vs. intangible capital",
    "C01Q10": "Demand determinants",
    "C01Q12": "India's external debt profile",
    "C01Q13": "Social capital",
    "C01Q14": "Money demand & interest rate",
    "C02Q01": "Human capital formation",
    "C02Q02": "Growth vs. development",
    "C02Q03": "Saving, capital & ICOR",
    "C02Q04": "Determinants of growth",
    "C02Q05": "National income definition",
    "C02Q06": "Growth & inflation",
    "C03Q01": "NEER & REER indices",
    "C03Q02": "RBI inflation & forex ops",
    "C03Q03": "Inflation-Indexed Bonds",
    "C03Q04": "Price stability mandate",
    "C03Q05": "Most inflationary financing",
    "C03Q06": "Demand-pull inflation",
    "C03Q07": "G-Sec yields & US Fed",
    "C03Q08": "CPI vs. WPI structure",
    "C03Q09": "Core Banking Solution",
    "C03Q10": "Inflation control in India",
    "C03Q11": "Inflation: debtors vs. bonds",
    "C03Q12": "Most inflationary financing",
    "C03Q13": "Base effect in inflation",
    "C04Q01": "Atal Innovation Mission",
    "C04Q02": "FSDC & financial stability",
    "C04Q03": "12th Five-Year Plan",
    "C04Q04": "Planning bodies (NDC/FC)",
    "C05Q01": "Multidimensional Poverty Index",
    "C05Q02": "State poverty line differences",
    "C05Q03": "Fixed-term employment rules",
    "C05Q04": "Global Gender Gap Index (WEF)",
    "C05Q05": "National Career Service",
    "C05Q06": "Global Hunger Index",
    "C05Q07": "Disguised unemployment",
    "C05Q08": "Demographic dividend",
    "C06Q01": "RBI FI-Index",
    "C06Q02": "UPI & CBDC (Digital Rupee)",
    "C06Q03": "Financial sector committees",
    "C06Q04": "NBFC regulation",
    "C06Q05": "RBI sources of income",
    "C06Q06": "RTGS vs. NEFT",
    "C06Q07": "UPI International (NIPL)",
    "C06Q08": "NBFC, LAF & FPI G-Secs",
    "C06Q09": "Foreign banks in India",
    "C06Q10": "Syndicated lending",
    "C06Q11": "Digital Rupee (CBDC)",
    "C06Q12": "Central bank rate hikes",
    "C06Q13": "MSME & PSL classification",
    "C06Q14": "RBI sterilization",
    "C06Q15": "SHG–Bank Linkage",
    "C06Q16": "Casual workers & EPF",
    "C06Q17": "Credit rating agencies",
    "C06Q18": "Banks Board Bureau",
    "C06Q19": "Money multiplier",
    "C06Q21": "Retail G-Secs & T-Bills",
    "C06Q22": "RBI Governor & Sec. 7",
    "C06Q23": "Urban Cooperative Banks",
    "C06Q24": "Lender of last resort",
    "C06Q25": "Cash withdrawal & M3",
    "C06Q26": "Global crisis immunity",
    "C06Q27": "Cooperative rural credit",
    "C06Q28": "Interest Coverage Ratio",
    "C06Q29": "CP, CD & Call Money",
    "C06Q30": "Expansionary monetary policy",
    "C06Q31": "PSB Chairmen selection",
    "C06Q32": "Service Area Approach",
    "C06Q33": "Commercial bank assets",
    "C06Q34": "Defending rupee slide",
    "C06Q35": "Inter-Creditor Agreement",
    "C06Q36": "Payment data localisation",
    "C06Q37": "PSB governance & infusion",
    "C06Q38": "ATM network (NPCI)",
    "C06Q39": "Legal tender money",
    "C06Q40": "Capital Adequacy Ratio",
    "C06Q41": "Merchant Discount Rate",
    "C06Q42": "RBI & Govt securities",
    "C06Q43": "Small Finance Banks",
    "C06Q44": "Monetary Policy Committee",
    "C06Q45": "UPI implementation effects",
    "C06Q46": "S4A stressed assets",
    "C06Q47": "NPCI & financial inclusion",
    "C06Q48": "Payments Banks",
    "C06Q49": "MCLR lending benchmark",
    "C06Q50": "Bitcoins & crypto",
    "C06Q51": "PM MUDRA Yojana",
    "C06Q52": "SLR reduction impact",
    "C06Q53": "Monetary policy tools",
    "C06Q54": "Basel III norms",
    "C06Q55": "MSF & NDTL",
    "C06Q56": "Statutory reserve requirements",
    "C06Q57": "Business Correspondents",
    "C06Q58": "Priority Sector Lending",
    "C06Q59": "Direct rural credit (RRB/NABARD)",
    "C06Q60": "RBI bank regulation powers",
    "C06Q61": "Bank Rate hike signal",
    "C06Q62": "Liquid assets & M1–M3",
    "C06Q63": "Inclusive governance",
    "C06Q64": "Lead Bank Scheme",
    "C06Q65": "RBI as bankers' bank",
    "C06Q66": "OMO & money supply",
    "C06Q67": "Bank Rate cut impact",
    "C06Q68": "Teaser loans & NPAs",
    "C06Q69": "Microfinance scope",
    "C07Q01": "Recession policy steps",
    "C07Q02": "Interest rate cut effects",
    "C07Q03": "Open Market Operations",
    "C08Q02": "Sustainability bonds",
    "C08Q03": "M1xchange / TReDS",
    "C08Q05": "Alternative Investment Funds",
    "C08Q07": "Bondholders vs. equity risk",
    "C08Q08": "Equity options market",
    "C08Q09": "CBLO (money market)",
    "C08Q10": "G-Sec & corporate bond trading",
    "C08Q11": "Financial instruments (ETF/swap)",
    "C08Q12": "Money vs. capital markets",
    "C08Q13": "EU Stability & Growth Pact",
    "C08Q15": "Indirect transfers tax",
    "C08Q16": "Household savings & G-Secs",
    "C08Q17": "Convertible bonds",
    "C08Q18": "FDI instruments (FCCB/GDR)",
    "C08Q19": "Post-1991 rural productivity",
    "C08Q20": "Non-financial debt",
    "C08Q21": "Participatory Notes (FPI)",
    "C08Q22": "Post-1991 liberalization",
    "C08Q23": "IFC Masala Bonds",
    "C08Q24": "Sovereign Gold Bond / GMS",
    "C08Q25": "14th Finance Commission",
    "C08Q26": "Venture capital",
    "C09Q01": "Crowding out effect",
    "C09Q02": "Capital receipts",
    "C09Q03": "Revenue & fiscal deficit",
    "C09Q04": "Fiscal & primary deficit",
    "C09Q05": "15th Finance Commission",
    "C09Q08": "15th FC devolution criteria",
    "C09Q09": "Capital expenditure",
    "C09Q10": "FRBM statutory statements",
    "C09Q11": "Currency crisis buffers",
    "C09Q12": "FRBM Review (N.K. Singh)",
    "C09Q13": "GST structural advantages",
    "C09Q14": "Tax-to-GDP & deficit trends",
    "C09Q15": "Capital budget items",
    "C09Q16": "Deficit reduction measures",
    "C09Q17": "Non-Plan expenditure",
    "C09Q18": "Deficit financing",
    "C09Q19": "Global MPI (OPHI/UNDP)",
    "C09Q20": "Fiscal stimulus",
    "C09Q21": "CPSE disinvestment",
    "C09Q22": "Vote-on-account vs. interim",
    "C09Q23": "CAD & capital flows",
    "C10Q01": "InvITs taxation",
    "C10Q02": "Black money impact",
    "C10Q04": "Equalisation Levy (6%)",
    "C10Q05": "GST exemptions",
    "C10Q06": "Benami Property Act",
    "C10Q07": "BEPS (OECD)",
    "C10Q08": "Tax-to-GDP ratio drop",
    "C10Q09": "Sales tax / VAT",
    "C10Q10": "Capital gains",
    "C11Q03": "US Fed tightening & ECBs",
    "C11Q04": "Currency devaluation",
    "C11Q05": "India's trade structure",
    "C11Q07": "PPP exchange rates",
    "C11Q08": "IMF SDR currency basket",
    "C11Q09": "Rupee convertibility",
    "C11Q10": "BoP Current Account",
    "C11Q11": "BoP definition",
    "C11Q12": "BoP Capital Account",
    "C11Q13": "Forex reserves components",
    "C12Q01": "IBRD (World Bank)",
    "C12Q03": "US Treasury Bonds",
    "C12Q04": "Global exports & PLI",
    "C12Q05": "G20 evolution & mandate",
    "C12Q07": "CBDCs & programmability",
    "C12Q08": "Real vs. financial sector",
    "C12Q09": "IMF RFI & RCF",
    "C12Q10": "G20 Common Framework",
    "C12Q11": "IMF Gold / Reserve Tranche",
    "C12Q12": "WTO TRIMs",
    "C12Q14": "Global Competitiveness (WEF)",
    "C12Q16": "Ease of Doing Business",
    "C12Q17": "GI Act & TRIPS",
    "C12Q18": "IPR Policy & TRIPS",
    "C12Q19": "WTO DCR (solar dispute)",
    "C12Q20": "Global Infrastructure Facility",
    "C12Q21": "WTO Trade Facilitation",
    "C12Q22": "WTO Agriculture Boxes",
    "C12Q23": "IMF governance & IMFC",
    "C12Q24": "Import cover",
    "C12Q25": "Global Financial Stability (IMF)",
    "C12Q26": "International liquidity",
    "C12Q27": "World Economic Outlook (IMF)",
    "C12Q28": "Exchange rate determination",
    "C12Q29": "BoP invisible trade (travel)",
    "C13Q01": "FDI characteristics",
    "C13Q02": "FDI components",
    "C13Q03": "FDI vs. FII/FPI",
    "C14Q01": "Vizhinjam trans-shipment port",
    "C14Q03": "Sagarmala Programme",
    "C14Q05": "ONDC digital commerce",
    "C14Q07": "FDI in e-commerce",
    "C14Q09": "Five-Year Plans & industry",
    "C14Q12": "NIIF infrastructure fund",
    "C14Q15": "Core Industries weights",
    "C14Q16": "Core Industries composition",
    "C15Q01": "PM Surakshit Matritva Abhiyan",
    "C15Q02": "Janani Suraksha Yojana",
    "C15Q03": "Anaemia Mukt Bharat",
    "C15Q05": "Ayushman Bharat Digital",
    "C15Q06": "Maternity Benefit Act 2017",
    "C15Q07": "RTE Act 2009",
    "C15Q09": "PMKVY skilling",
    "C15Q10": "Recognition of Prior Learning",
    "C15Q11": "National Nutrition Mission",
    "C15Q12": "National Pension System",
    "C15Q13": "NSQF qualification framework",
    "C15Q14": "Vidyanjali Yojana",
    "C15Q15": "Unnat Bharat Abhiyan",
    "C15Q18": "Stand Up India",
    "C15Q19": "SWAYAM platform",
    "C15Q20": "Atal Pension Yojana",
    "C15Q21": "PM Jan-Dhan Yojana",
    "C15Q22": "Inclusive growth levers",
}

# Explicit, hand-curated conceptual links (directed or symmetric groups).
# Each tuple is a tight conceptual cluster where members truly reinforce each other.
SYMMETRIC_CLUSTERS = [
    # E-commerce & Digital Markets
    ["C01Q01", "C14Q07", "C14Q05"],
    # Capital classification (fixed/working/intangible/social/human)
    ["C01Q07", "C01Q09"],
    ["C01Q13", "C02Q01", "C05Q08"],
    # Economy sectors (primary/secondary/tertiary vs real sector)
    ["C01Q06", "C12Q08"],
    # Growth, ICOR, Development & Inflation
    ["C02Q02", "C02Q03", "C02Q04"],
    # Inflation twins & mechanisms
    ["C03Q05", "C03Q12"],                       # near-verbatim repeat (2021 & 2013)
    ["C03Q06", "C03Q08", "C03Q13"],
    ["C03Q03", "C03Q11"],                       # inflation impact on bonds/debtors
    ["C03Q04", "C06Q44", "C03Q10"],             # RBI price stability & MPC
    ["C03Q02", "C06Q12"],                       # RBI/central banks raising rates for inflation
    # Global bond yields, US Fed & capital flows
    ["C03Q07", "C11Q03", "C12Q03"],
    # Exchange rate, NEER/REER, devaluation, currency defence
    ["C03Q01", "C11Q04", "C12Q28"],
    ["C06Q34", "C09Q11", "C09Q23"],
    # Five-Year Plans & Planning bodies
    ["C04Q03", "C14Q09", "C04Q04"],
    # Poverty & Nutrition Indices
    ["C05Q01", "C09Q19", "C05Q02"],             # MPI (2026 & 2012) + poverty lines
    ["C05Q06", "C15Q11", "C15Q03"],             # hunger, nutrition & anaemia
    # WEF & IMF flagship reports/indices
    ["C05Q04", "C12Q14"],                       # both published by WEF
    ["C12Q25", "C12Q27", "C12Q23"],             # IMF publications & governance
    ["C12Q09", "C12Q11", "C11Q08"],             # IMF lending, reserve tranche, SDR
    # CBDC & UPI / NPCI / Payment infrastructure
    ["C06Q02", "C06Q11", "C12Q07"],             # CBDC / Digital Rupee cluster
    ["C06Q07", "C06Q45", "C06Q47", "C06Q38"],   # UPI & NPCI
    ["C06Q06", "C06Q36", "C03Q09"],             # RTGS/NEFT, payment data, CBS
    ["C06Q41", "C06Q45"],                       # MDR & UPI
    # NBFCs, Payments Banks, SFBs & Cooperative Banks
    ["C06Q04", "C06Q08"],                       # NBFC rules & LAF access
    ["C06Q43", "C06Q48"],                       # differentiated banks (SFB vs Payments Bank)
    ["C06Q23", "C06Q27", "C06Q59"],             # cooperative & rural credit
    ["C06Q58", "C06Q13"],                       # PSL & MSME
    # Financial inclusion, SHGs, microfinance & Lead Bank
    ["C06Q01", "C15Q21", "C06Q57"],             # FI-Index, Jan-Dhan, Bank Saathi
    ["C06Q15", "C06Q69", "C15Q22"],             # SHG, microfinance, inclusive growth
    ["C06Q64", "C06Q32"],                       # Lead Bank & Service Area Approach
    ["C06Q51", "C15Q18"],                       # MUDRA & Stand Up India
    # Bank governance, PSB Chairmen & RBI powers
    ["C06Q18", "C06Q31", "C06Q37"],             # BBB, PSB Chairmen, PSB governance
    ["C06Q22", "C06Q60", "C06Q65"],             # RBI governance, reg powers, bankers' bank
    ["C06Q24", "C06Q65"],                       # LOLR & bankers' bank
    ["C06Q40", "C06Q54"],                       # CAR & Basel III
    ["C06Q35", "C06Q46"],                       # stressed assets: ICA & S4A
    ["C06Q28", "C06Q68"],                       # credit risk: ICR & teaser loans
    # Monetary policy tools & money supply mechanics
    ["C06Q19", "C06Q25", "C06Q62"],             # money multiplier, cash->M3, liquid assets
    ["C06Q30", "C06Q52", "C06Q56", "C06Q53"],   # expansionary MP, SLR, CRR/SLR, tools
    ["C06Q61", "C06Q67", "C07Q02"],             # Bank Rate hike/cut & interest rate channel
    ["C06Q66", "C07Q03", "C06Q14"],             # OMO, money supply & sterilization
    ["C06Q49", "C06Q55"],                       # MCLR, MSF & NDTL
    ["C06Q05", "C06Q33"],                       # RBI income vs. commercial bank assets
    ["C06Q39", "C06Q50"],                       # legal tender vs. Bitcoin
    # Money market & capital market instruments
    ["C08Q09", "C08Q12", "C06Q29"],             # CBLO, CP/CD, money vs capital market
    ["C06Q21", "C08Q10", "C06Q42"],             # G-Sec/T-Bill retail trading & RBI management
    ["C08Q07", "C08Q17"],                       # bondholders vs equity & convertible bonds
    ["C08Q05", "C08Q26"],                       # AIFs & Venture Capital
    ["C08Q11", "C08Q08"],                       # ETFs/swaps & equity options
    ["C08Q23", "C01Q12"],                       # Masala Bonds & external debt currency
    ["C08Q03", "C06Q13"],                       # TReDS/M1xchange & MSME
    # Fiscal policy, budget, deficits & FRBM
    ["C09Q02", "C09Q03", "C09Q04", "C09Q15"],   # receipts, deficits & capital budget
    ["C09Q01", "C08Q16"],                       # crowding out & household savings->G-Secs
    ["C09Q10", "C09Q12", "C08Q13"],             # FRBM docs, N.K. Singh & EU Stability Pact
    ["C09Q16", "C09Q18", "C09Q21"],             # deficit reduction, financing & disinvestment
    ["C09Q20", "C07Q01"],                       # fiscal stimulus & counter-cyclical recession
    # Finance Commission (fiscal federalism)
    ["C08Q25", "C09Q05", "C09Q08"],             # 14th FC & 15th FC
    # Taxation: GST, digital tax, BEPS, black money, tax-to-GDP
    ["C09Q13", "C10Q05", "C10Q09"],             # GST advantages, exemptions, pre-GST VAT
    ["C09Q14", "C10Q08"],                       # Tax-to-GDP trends
    ["C10Q04", "C10Q07", "C08Q15"],             # Equalisation levy, BEPS, Indirect transfers
    ["C10Q02", "C10Q06"],                       # Black money & Benami Act
    # BoP, Convertibility, Reserves & Import Cover
    ["C11Q09", "C11Q10", "C11Q12"],             # convertibility, Current & Capital Account
    ["C11Q11", "C12Q29"],                       # BoP definition & invisible trade
    ["C11Q13", "C12Q24", "C12Q26"],             # forex reserves, import cover, intl liquidity
    # FDI vs FII/FPI & Offshore Instruments
    ["C13Q01", "C13Q02", "C13Q03"],             # FDI vs FII/FPI core cluster
    ["C08Q18", "C08Q21"],                       # FCCB/GDR & P-Notes
    # WTO Agreements
    ["C12Q12", "C12Q19", "C12Q21", "C12Q22"],   # TRIMs, DCR, TFA, AoA Boxes
    ["C12Q17", "C12Q18"],                       # GI & National IPR Policy (TRIPS)
    # World Bank & G20
    ["C12Q01", "C12Q20", "C12Q16"],             # IBRD, GIF, EoDB
    ["C12Q05", "C12Q10"],                       # G20 & Common Framework
    # Post-1991 liberalisation
    ["C08Q19", "C08Q22"],                       # post-1991 outcomes
    # Ports & Core Industries
    ["C14Q01", "C14Q03"],                       # Vizhinjam & Sagarmala
    ["C14Q15", "C14Q16"],                       # Eight Core Industries
    # Social Sector: Maternal/Health, Skilling, Pensions, Education
    ["C15Q01", "C15Q02", "C15Q06"],             # PMSMA, JSY, Maternity Benefit
    ["C15Q09", "C15Q10", "C15Q13"],             # PMKVY, RPL, NSQF
    ["C15Q12", "C15Q20", "C01Q08"],             # NPS, APY, PM-SYM pensions
    ["C15Q07", "C15Q14", "C15Q19"],             # RTE, Vidyanjali, SWAYAM
]

# Targeted one-way extras (high-value asymmetric pointers)
DIRECTED_EXTRAS = {
    "C06Q03": ["C06Q44", "C06Q69"],             # Committees (Urjit Patel->MPC, Malegam->MFI)
    "C01Q14": ["C07Q02", "C06Q61"],             # Money demand/supply -> interest rate channel
    "C02Q06": ["C03Q06"],                       # Growth & inflation -> demand-pull
    "C06Q08": ["C06Q04", "C08Q10"],             # NBFC LAF + FPI G-Secs
    "C06Q17": ["C04Q02"],                       # Financial regulators / FSDC
    "C06Q26": ["C01Q12", "C11Q09"],             # Crisis immunity -> external debt & convertibility
    "C09Q09": ["C09Q15"],                       # CapEx -> capital budget
    "C09Q17": ["C09Q03"],                       # Non-plan exp -> budget deficits
    "C09Q22": ["C09Q10"],                       # Vote-on-account/interim -> Budget docs
    "C10Q01": ["C10Q10"],                       # InvIT tax -> capital gains
    "C11Q05": ["C12Q04"],                       # Trade structure -> share in global exports
    "C11Q07": ["C03Q01"],                       # PPP -> NEER/REER
    "C12Q04": ["C11Q05"],                       # Export share -> trade structure
    "C14Q12": ["C12Q20"],                       # NIIF <-> World Bank Global Infrastructure Facility
    "C04Q01": ["C08Q26"],                       # Atal Innovation Mission -> Venture Capital
    "C05Q03": ["C06Q16"],                       # Fixed-term employment -> casual workers
    "C05Q05": ["C15Q09"],                       # National Career Service -> PMKVY
    "C05Q07": ["C05Q08"],                       # Disguised unemployment -> demographic dividend
    "C08Q02": ["C08Q23", "C08Q24"],             # Sustainability Bond <-> Masala Bond / SGB
    "C08Q20": ["C01Q12"],                       # Non-financial debt -> external debt
    "C08Q24": ["C08Q10"],                       # Sovereign Gold Bond -> bond trading
    "C15Q05": ["C06Q07"],                       # ABDM DPI -> UPI DPI
    "C15Q15": ["C15Q14"],                       # Unnat Bharat -> Vidyanjali
}


def main() -> None:
    raw = json.load(open(SRC_JSON, encoding="utf-8"))
    econ = [r for r in raw if r.get("subject") == "Economy"]
    by_topic = defaultdict(list)
    min_order = {}
    for r in econ:
        t = r.get("topic") or "Miscellaneous"
        by_topic[t].append(r)
        so = r.get("syllabus_order") if r.get("syllabus_order") is not None else 99999
        min_order[t] = min(min_order.get(t, 99999), so)

    meta = {}
    for ch_no, topic in enumerate(sorted(by_topic.keys(), key=lambda t: (min_order[t], t)), start=1):
        qs = sorted(by_topic[topic], key=lambda q: (-q["year"], q.get("question_no") or 0))
        for qnum, q in enumerate(qs, start=1):
            code = f"C{ch_no:02d}Q{qnum:02d}"
            meta[code] = {"ch": ch_no, "q": qnum, "year": q["year"], "id": q["id"], "topic": topic}

    # Build adjacency preserving order, max 3 per question
    adj = defaultdict(list)
    for cl in SYMMETRIC_CLUSTERS:
        for a in cl:
            assert a in meta, f"Unknown code {a}"
            for b in cl:
                assert b in meta, f"Unknown code {b}"
                if a != b and b not in adj[a]:
                    adj[a].append(b)
    for a, bs in DIRECTED_EXTRAS.items():
        assert a in meta, f"Unknown code {a}"
        for b in bs:
            assert b in meta, f"Unknown code {b}"
            if a != b and b not in adj[a]:
                adj[a].append(b)

    # Sort each question's related list by recency (newest year first), cap at 3
    out = {}
    for code in sorted(meta.keys()):
        if code not in adj:
            continue
        # Preserve cluster priority for top 3, preferring newest questions when >3
        targets = adj[code]
        if len(targets) > 3:
            targets = sorted(targets, key=lambda c: (-meta[c]["year"], meta[c]["ch"], meta[c]["q"]))[:3]
        out[code] = [
            {
                "code": t,
                "ch": meta[t]["ch"],
                "q": meta[t]["q"],
                "year": meta[t]["year"],
                "label": LABELS[t],
            }
            for t in targets
        ]

    OUT_JSON.write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"Saved {OUT_JSON}")
    print(f"Linked questions: {len(out)} / {len(meta)} ({100*len(out)/len(meta):.1f}%) | Omitted (unique/one-off): {len(meta)-len(out)}")
    print(f"Total links: {sum(len(v) for v in out.values())} (avg {sum(len(v) for v in out.values())/len(out):.2f} per linked Q)")
    # Spot-check 6 tough conceptual pairs
    for k in ["C01Q01", "C06Q03", "C05Q01", "C09Q12", "C03Q07", "C12Q14"]:
        print(f"  {k} ({meta[k]['year']}): " + " · ".join(f"Ch.{x['ch']:02d} Q{x['q']} ({x['year']}) {x['label']}" for x in out[k]))


if __name__ == "__main__":
    main()
