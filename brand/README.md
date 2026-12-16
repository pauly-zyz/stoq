# Stoq brand assets

| File | Size | Use |
|---|---|---|
| `stoq-logo-500.png` | 500×500 | DexScreener token icon (1:1) |
| `stoq-logo-1000.png` | 1000×1000 | High-res icon, social avatars |
| `stoq-banner-1500x500.png` | 1500×500 | DexScreener header (3:1) |
| `stoq-banner-3000x1000.png` | 3000×1000 | Same banner at 2× for sharp displays |
| `stoq-x-header-1500x500.png` | 1500×500 | X / Twitter header (text kept clear of the profile photo and mobile crop) |
| `stoq-x-avatar-400.png` | 400×400 | X / Twitter profile photo |
| `logo.svg` | vector | Source logo |

The logo is designed to stay inside a circle, because DexScreener and most wallets crop icons round.

Regenerate: `python3 brand/build.py [teal|blue|gold|violet] && node brand/render.cjs` (needs Playwright + Chromium, Inter and JetBrains Mono fonts).
