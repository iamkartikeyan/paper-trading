# TradeSim Pro — Landing Page Image Prompts

Yeh prompts aap apne favourite AI image tool (Midjourney / DALL-E / Bing Image Creator / Leonardo) me use kar sakte ho. Images generate karke in paths pe replace kar do:

| Slot | Path (replace this file) | Size |
|---|---|---|
| Hero 3D candlesticks | `public/landing/hero-3d.png` | wide 1344×768 |
| Trader story photo | `public/landing/trader-story.png` | wide 1344×768 |
| Phone app mockup | `public/landing/app-phone.png` | portrait 864×1152 |
| Mumbai market art | `public/landing/mumbai-market.png` | wide 1344×768 |

**Brand rules (har prompt me same rakhna):**
- Colors: emerald green `#00A37A`, charcoal `#15171B`, gold accents — **NO purple, NO blue-heavy themes**
- Mood: premium fintech, cinematic, clean
- No readable text in images (AI text kharab hota hai)

---

## 1. Hero 3D — `hero-3d.png` (hero section backdrop)

```
Premium 3D render of glowing emerald green candlestick stock chart rising diagonally,
floating translucent glass panels with financial data, dark charcoal background with
soft teal rim lighting, gold rupee coin accents, cinematic depth of field, ultra modern
fintech aesthetic, high quality, detailed, no text
```

**Variations to try:**
- `...floating holographic rupee ₹ symbols and green ticker numbers...`
- `...low angle shot, dramatic lighting, octane render, 8k...`

## 2. Trader Story — `trader-story.png` ("Practise like it's real" section)

```
Young Indian trader smiling at dual monitors with green candlestick charts in a modern
dark trading room, warm amber and emerald lighting, cinematic photography, shallow
depth of field, professional atmosphere, high quality
```

**Variations:**
- `...young Indian woman trader, confident expression...`
- `...trading desk with NIFTY charts, chai cup beside keyboard...`
- `...evening ambience, city lights through window behind...`

## 3. Phone Mockup — `app-phone.png` (mobile showcase + final CTA)

```
Sleek smartphone mockup floating at angle showing a stock trading app with green
candlestick chart and rupee prices, dark charcoal studio background with emerald green
glow accents, premium 3D product render, high quality, detailed, no readable text
```

**Variations:**
- `...phone held in hand, Indian stock market app, green portfolio graph going up...`
- `...two phones floating, one showing watchlist one showing chart...`

## 4. Mumbai Market — `mumbai-market.png` (final CTA backdrop)

```
Isometric 3D illustration of Mumbai skyline with the Bombay Stock Exchange building,
glowing emerald green line art style, floating holographic candlestick charts and
rupee coin symbols above buildings, dark charcoal background, teal and gold accents,
premium fintech illustration, high quality, detailed
```

**Variations:**
- `...Gateway of India and BSE building, night scene with glowing data streams...`
- `...minimal wireframe style, only green lines on black...`

---

## Bonus prompts (agar aur images add karni ho)

**Section backgrounds:**
```
Abstract dark charcoal background with subtle emerald green grid lines and soft glowing
gradient waves, minimal, premium fintech texture, 8k, no text
```

**Feature icons (3D style):**
```
3D icon of a rising green candlestick chart on dark charcoal background, soft studio
lighting, glossy emerald material, isolated, premium fintech style, no text
```

**Leaderboard/trophy visual:**
```
Golden trophy with green candlestick chart pattern reflection, dark charcoal studio
background, emerald rim light, premium 3D render, cinematic, no text
```

---

## Kaise replace karein

1. Image generate karo (correct aspect ratio choose karo — hero wide, phone portrait)
2. Download karke naam do: `hero-3d.png` / `trader-story.png` / `app-phone.png` / `mumbai-market.png`
3. Project ke `public/landing/` folder me paste kar do (replace)
4. Browser refresh — bas ho gaya! Code change ki zaroorat nahi.

**Note:** Jo 4 images abhi live hain woh AI-generated hi hain — aap chaaho to inhi prompts se apne style ka variations bana kar replace kar sakte ho.
