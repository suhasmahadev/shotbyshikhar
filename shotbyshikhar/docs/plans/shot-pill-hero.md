# Shot pill hero (portrait-first prototype)

Owner request, 2026-12-10: take the "Wild pill hero" brief below and build the same kind of hero for **ShotByShikhar**, designed for **portrait (phone) view** first.

## Deliverable

A standalone single file, `frontend/public/shot-hero.html`: plain HTML, CSS and vanilla JS, no framework, no build step. Vite serves it at http://localhost:5174/shot-hero.html. It is a prototype and does not touch the React app.

## Adaptation of the brief

- **Word:** "SHOT" instead of "WILD". The split is between H and O: "SH" · pill · "OT". On phone it stacks: "SH" over the pill over "OT".
- **Brand line:** a small "by Shikhar" under or next to the word (italic serif, secondary text colour), fading in with the nav.
- **Pill media:** there is no video in the project, and the brief's CDN video belongs to someone else, so don't use it. Instead, play the site's own film-strip frame sequence `/frames-webp/ezgif-frame-001.webp` … `ezgif-frame-236.webp` (1080x1920 portrait) on a `<canvas>` inside the pill.
  - Run it as a seamless forward loop at about 24 fps.
  - Preload progressively, then start the loop once the first ~30 frames are decoded, showing frame 001 as the poster.
  - Keep only a small window of decoded frames (createImageBitmap). Draw with cover-crop, anchored top (the `object-position: center top` equivalent).
  - Reduced motion: frame 001 static.
- **Colours:** the brief's white → paper `#f2f2f1` with ink `#1d1d1d`, as written. This prototype intentionally follows the brief's light palette, not the site's charcoal theme.
- **Nav:** left links "Home · Services · Albums · Contact", right links "Instagram · YouTube" as plain text, no logos. Phone shows the four left links only.
- **Footer paragraph:** drop-cap "E": "Every frame is a feeling held still. Weddings, portraits and films, shot with quiet precision so you can relive it all." Button text: "Book a Shoot".
- **Icons on the pill:** a small aperture line icon on the left, a speaker icon on the right that toggles its waves (the sequence is silent).
- **Font:** Inter variable 400–800 from Google Fonts (`<link>`), since there are no local font files. Wait for `document.fonts.ready` before starting.
- **Recording mode:** `?rec=1`. Reveal at 0 s, reverse collapse at 4.9 s. Expose `window.__recFrame(t)` that returns the frame index for time t, so a recorder can step deterministically.

Everything else follows the brief exactly: the type unit, layout, the 2.1 s single Web Animations timeline with the same keyframe percentages and easings, the hairline overlay, the paper background with about 15 white S-curve strokes, nav, footer and rule timing, the "replay" button behaviour (reverse then reopen), resize handling, reduced motion, and the phone rules (≤ 720 px: `--fs = min(34vw, 16.5vh)`, 20 px margins, the pill at full width with height = width / 1.85 opening vertically from a horizontal hairline, halves pushed apart vertically).

## Original brief (verbatim from the owner)

See the owner's message of 2026-12-10 in the project thread. Key numbers:
- Desktop `--fs = min(19.6vh, 13.2vw)`.
- Word weight 800, tracking −0.045 em, line-height 0.8.
- Hero centred 43 % from the top on desktop and 47 % on phone.
- Pill height 1.81 em, final width 3.62 em, placeholder fill `#d8d3cf`, hairline overlay `#b9b9b9`.
- Pill width keyframes 0.012 fs (0–14 %), 0.16 fs (30 %), 1.81 fs (58 %), final (100 %). Easings `(.5,0,.3,1)`, `(.45,0,.3,1)`, `(.4,0,.2,1)`.
- Clip `inset(50% 0)` → `inset(0)` over 0–14 %. The overlay fades over 14–30 %.
- Gap 0.026 em → 0.05 em (58 %) → 0.085 em.
- Background fades in over 45–78 %.
- Nav comes from −140 % over 50–86 % with easing `(.2,.8,.2,1)`.
- Footer comes from +160 % over 52–90 %.
- Rule scaleX 0→1 over 40–95 %.
- Icons fade in after 80 %.
- Nav size max(12 px, 0.072 em), weight 450, padding 0.14 em / 0.27 em.
- Footer paragraph 1.42 em wide, 0.066 em, line-height 1.45, drop cap 2.35× at weight 650.
- Colours: ink `#1d1d1d`, secondary `#3a3a3a`, rule `#a9a9a6`, button `#1b1b1b` with white text.
- Phone: nav 12.5 px, paragraph 13 px / 1.5, button 38 px tall, word gaps 0.03 → 0.1 em, pill height 1.5 px → 10 % → 55 % → 100 %.

## Acceptance

At 390x844 (primary) and 1440x960:
- The hairline draws between H and O, opens into a slit, a circle, then the full pill, while the halves glide apart.
- The nav drops in, the footer rises and the rule draws.
- The film-strip sequence keeps playing inside the pill and loops with no jump.
- "Book a Shoot" collapses the hero to the line and reopens it.
- No console errors, no real third-party brands or logos, and nothing in the React app changes.
