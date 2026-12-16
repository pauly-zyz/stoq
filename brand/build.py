#!/usr/bin/env python3
"""Generates the Stoq logo (SVG) and DexScreener banner (HTML). Render to PNG with: node render.cjs"""
import math, random, os, sys
PALETTES = {
    # name: (light, main, dark, main_rgb, dark_rgb, bg_glow_hex)
    "teal":   ("#8ff5e9", "#4fd1c5", "#1f9e94", "79,209,197", "47,181,169", "#16263a"),
    "blue":   ("#9cc4ff", "#3d8bff", "#1f4fd6", "61,139,255", "31,79,214", "#121f3d"),
    "gold":   ("#ffe3a3", "#f5b841", "#c9821a", "245,184,65", "201,130,26", "#2a2114"),
    "violet": ("#d6c2ff", "#9b6bff", "#6236d9", "155,107,255", "98,54,217", "#1f1638"),
}
NAME = sys.argv[1] if len(sys.argv) > 1 else "gold"
LIGHT, MAIN, DARK, MAIN_RGB, DARK_RGB, BGGLOW = PALETTES[NAME]
D = os.path.dirname(os.path.abspath(__file__))

# ---------- logo (1000x1000): flat gold coin with a stacked-block "S" ----------
# Three bars joined by two short offset connectors: reads as an S and as a stack of blocks.
def stacked_s(fill, r=16, t=104, g=24, x0=290, x1=710, ys=(248, 448, 648)):
    y0, y1, y2 = ys
    parts = [(x0, y0, x1 - x0, t), (x0, y1, x1 - x0, t), (x0, y2, x1 - x0, t),
             (x0, y0 + t + g, t, y1 - (y0 + t) - 2 * g), (x1 - t, y1 + t + g, t, y2 - (y1 + t) - 2 * g)]
    return "".join(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}"/>' for x, y, w, h in parts)

logo = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <rect width="1000" height="1000" fill="#0b0d10"/>
  <circle cx="500" cy="500" r="440" fill="{MAIN}"/>
  {stacked_s("#0b0d10")}
</svg>
'''
open(f"{D}/logo.svg", "w").write(logo)

# ---------- banner (1500x500, DexScreener header 3:1) ----------
W, H = 1500, 500
X0, X1 = 1010, 1430           # tree horizontal extent (clear of the text block)
YS = [110, 200, 290, 380]     # level y positions
path = {(0, 0), (1, 0), (2, 1), (3, 2)}  # highlighted root -> leaf path
pos = {(L, i): (X0 + (X1 - X0) * (i + 0.5) / 2**L, YS[L]) for L in range(4) for i in range(2**L)}
svg = []
for L in range(3):
    for i in range(2**L):
        for c in (2 * i, 2 * i + 1):
            (ax, ay), (bx, by) = pos[(L, i)], pos[(L + 1, c)]
            on = (L, i) in path and (L + 1, c) in path
            my = (ay + by) / 2
            if on:
                svg.append(f'<path d="M{ax:.0f} {ay} C {ax:.0f} {my} {bx:.0f} {my} {bx:.0f} {by}" stroke="{MAIN}" stroke-opacity=".18" stroke-width="14" fill="none"/>')
            svg.append(f'<path d="M{ax:.0f} {ay} C {ax:.0f} {my} {bx:.0f} {my} {bx:.0f} {by}" stroke="{MAIN if on else "#2b394d"}" stroke-width="{4 if on else 2}" fill="none"/>')
for (L, i), (x, y) in pos.items():
    on = (L, i) in path
    col = MAIN if on else "#3a4a61"
    if L == 3:
        svg.append(f'<rect x="{x-17:.0f}" y="{y-17}" width="34" height="34" rx="7" fill="#0b1018" stroke="{col}" stroke-width="{4 if on else 2}"/>')
    else:
        svg.append(f'<circle cx="{x:.0f}" cy="{y}" r="{22 if L == 0 else 13}" fill="#0b1018" stroke="{col}" stroke-width="{4 if on else 2}"/>')
rx, ry = pos[(0, 0)]
lx, ly = pos[(3, 2)]
svg.append(f'<text x="{rx+36:.0f}" y="{ry+6}" font-family="JetBrains Mono" font-size="15" fill="#7b8aa3">root</text>')
svg.append(f'<text x="{lx:.0f}" y="{ly+48}" text-anchor="middle" font-family="JetBrains Mono" font-size="15" fill="{MAIN}">one-time key</text>')
random.seed(7)
hexes = "".join(f"<div>{random.getrandbits(256):064x}</div>" for _ in range(18))
banner = f'''<!doctype html><html><head><meta charset="utf-8"><style>
*{{margin:0;padding:0;box-sizing:border-box}}
body{{width:{W}px;height:{H}px;overflow:hidden;background:#070a0f;font-family:Inter,sans-serif;position:relative}}
.bg{{position:absolute;inset:0;background:radial-gradient(900px 500px at 18% 40%,rgba({MAIN_RGB},.16),transparent 60%),radial-gradient(700px 420px at 85% 60%,rgba({DARK_RGB},.10),transparent 60%),linear-gradient(180deg,#0b1018,#06090d)}}
.grid{{position:absolute;inset:0;background-image:linear-gradient(rgba(123,138,163,.07) 1px,transparent 1px),linear-gradient(90deg,rgba(123,138,163,.07) 1px,transparent 1px);background-size:40px 40px;-webkit-mask-image:linear-gradient(90deg,transparent,#000 30%,#000 70%,transparent)}}
.hex{{position:absolute;right:-40px;top:-10px;width:900px;font:13px/27px "JetBrains Mono";color:rgba({MAIN_RGB},.06);transform:rotate(-8deg);word-break:break-all}}
.left{{position:absolute;left:90px;top:0;bottom:0;display:flex;align-items:center;gap:44px}}
.left img{{width:250px;height:250px;border-radius:50%}}
h1{{font-family:"Inter Display",Inter;font-weight:800;font-size:118px;letter-spacing:.06em;color:#e6ecf5;line-height:1}}
.chip{{display:inline-block;margin-left:18px;padding:8px 16px;border:2px solid rgba({MAIN_RGB},.55);border-radius:999px;font:600 26px "JetBrains Mono";color:{MAIN};vertical-align:middle;letter-spacing:0}}
.tag{{margin-top:18px;font-size:30px;font-weight:600;color:#e6ecf5}}
.tag b{{color:{MAIN};font-weight:600}}
.sub{{margin-top:12px;font:20px "JetBrains Mono";color:#7b8aa3}}
.bar{{position:absolute;left:0;right:0;bottom:0;height:4px;background:linear-gradient(90deg,transparent,{MAIN} 30%,{DARK} 70%,transparent)}}
</style></head><body>
<div class="bg"></div><div class="grid"></div><div class="hex">{hexes}</div>
<svg style="position:absolute;inset:0" width="{W}" height="{H}">{"".join(svg)}</svg>
<div class="left"><img src="stoq-logo-1000.png" alt="">
 <div><h1>STOQ<span class="chip">$STOQ</span></h1>
  <div class="tag">Post-quantum vault on <b>Robinhood Chain</b></div>
  <div class="sub">WOTS+ hash-based signatures · no admin keys</div></div></div>
<div class="bar"></div></body></html>'''
open(f"{D}/banner.html", "w").write(banner)
# ---------- X / Twitter header (1500x500) ----------
# The profile photo covers the bottom-left corner and mobile crops top and bottom,
# so the text sits centre-right inside the middle ~360px, and the tree stays on the right.
x_banner = banner.replace('<div class="left"><img src="stoq-logo-1000.png" alt="">', '<div class="left" style="left:470px">')
x_banner = x_banner.replace('<div class="sub">WOTS+ hash-based signatures · no admin keys</div>',
    '<div class="sub">WOTS+ hash-based signatures · no admin keys</div><div class="url">stoq-alpha.vercel.app</div>')
x_banner = x_banner.replace('</style>', '.url{margin-top:18px;font:600 20px "JetBrains Mono";color:%s}</style>' % MAIN)
x_banner = x_banner.replace('font-size:118px', 'font-size:104px')
open(f"{D}/banner-x.html", "w").write(x_banner)
print("written logo.svg, banner.html, banner-x.html")
