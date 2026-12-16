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
NAME = sys.argv[1] if len(sys.argv) > 1 else "teal"
LIGHT, MAIN, DARK, MAIN_RGB, DARK_RGB, BGGLOW = PALETTES[NAME]
D = os.path.dirname(os.path.abspath(__file__))

# ---------- logo (1000x1000, circle-safe) ----------
S_PATH = "M 595 352 A 100 100 0 1 0 500 500 A 100 100 0 1 1 405 648"
ticks = []
for i in range(64):
    a = 2 * math.pi * i / 64
    major = i % 8 == 0
    r1, r2 = (372, 410) if major else (380, 398)
    x1, y1 = 500 + r1 * math.sin(a), 500 - r1 * math.cos(a)
    x2, y2 = 500 + r2 * math.sin(a), 500 - r2 * math.cos(a)
    ticks.append(f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" stroke-width="{10 if major else 5}" stroke-opacity="{0.95 if major else 0.4}"/>')
glow = "".join(f'<path d="{S_PATH}" fill="none" stroke="{MAIN}" stroke-opacity="{op}" stroke-width="{w}" stroke-linecap="round"/>'
               for w, op in [(150, 0.04), (124, 0.06), (100, 0.09), (82, 0.14)])
logo = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" width="1000" height="1000">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="70%"><stop offset="0" stop-color="{BGGLOW}"/><stop offset="0.55" stop-color="#0b1018"/><stop offset="1" stop-color="#05080c"/></radialGradient>
    <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{LIGHT}"/><stop offset="0.5" stop-color="{MAIN}"/><stop offset="1" stop-color="{DARK}"/></linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{MAIN}" stop-opacity="0.9"/><stop offset="1" stop-color="{MAIN}" stop-opacity="0.25"/></linearGradient>
  </defs>
  <rect width="1000" height="1000" fill="url(#bg)"/>
  <g stroke="{MAIN}" stroke-linecap="round">{"".join(ticks)}</g>
  <circle cx="500" cy="500" r="345" fill="none" stroke="url(#ring)" stroke-width="10"/>
  <circle cx="500" cy="500" r="300" fill="#0a111a" stroke="#1e2938" stroke-width="4"/>
  {glow}
  <path d="{S_PATH}" fill="none" stroke="url(#teal)" stroke-width="64" stroke-linecap="round"/>
  <circle cx="595" cy="352" r="30" fill="#0a111a" stroke="{LIGHT}" stroke-width="12"/>
  <circle cx="405" cy="648" r="30" fill="#0a111a" stroke="{DARK}" stroke-width="12"/>
  <circle cx="500" cy="500" r="13" fill="#e6ecf5"/>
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
.left img{{width:250px;height:250px;border-radius:50%;box-shadow:0 0 0 2px rgba({MAIN_RGB},.35),0 0 80px rgba({MAIN_RGB},.25)}}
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
print("written logo.svg, banner.html")
