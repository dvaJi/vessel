# Vessel site design system

Source of truth: `site/src/styles.css` (`:root` tokens and component classes).
Visual preview: [design-system.html](./design-system.html) (links the source project stylesheet and reads the same tokens).
Product: [vesselops.dev](https://vesselops.dev). Built with Blood 0.0.22 + Bun.

## Register

**Brand**, with a **Learn** docs register.

Lane: technical, systems-minded, in a **harbor dispatch ledger** direction. The page behaves like a ship's manifest: warm bone paper sheets laid over deep petrol boards, hairline rules and registration ticks instead of tiles, Newsreader editorial display, Familjen Grotesk body, JetBrains Mono for measurements, hashes and commands. Buoy orange is the signal, not a wash.

## Color system

Light paper sections alternate with full-bleed petrol bands. Tokens are stored as hex in `site/src/styles.css` (so the contrast checker reads them directly); OKLCH equivalents below are the perceptual reference for the same tokens.

| Token | Hex | OKLCH reference | Role |
| --- | --- | --- | --- |
| `--paper` | `#f3ecdd` | `oklch(94.5% 0.021 85.9)` | Default page background (how, agents, docs) |
| `--paper-bright` | `#fbf7ee` | `oklch(97.7% 0.013 86.8)` | Plan console sheet, docs search input, lightest paper |
| `--paper-deep` | `#e9dfc9` | `oklch(90.6% 0.031 86.5)` | Proof/receipts band, hover fills, sim log surface |
| `--ink` | `#111c19` | `oklch(21.5% 0.017 175.9)` | Primary text, dark code blocks, primary light buttons, console cards |
| `--ink-2` | `#31433d` | `oklch(36.5% 0.025 172.4)` | Secondary text, labels, lede copy |
| `--ink-3` | `#56665f` | `oklch(49.5% 0.022 167.2)` | Muted mono labels, placeholders, tick marks |
| `--petrol` | `#0c211e` | `oklch(22.9% 0.028 183.5)` | Header, hero, boundary, install bands, footer base |
| `--petrol-2` | `#12302b` | `oklch(28.4% 0.037 181.2)` | Mobile navigation sheet |
| `--cream` | `#f6eedc` | `oklch(95.1% 0.025 86.9)` | Primary text on petrol, light primary buttons |
| `--cream-2` | `#c3d1c4` | `oklch(84.6% 0.023 147.4)` | Secondary text on petrol, outline labels |
| `--signal` | `#e5572e` | `oklch(63.9% 0.185 36.4)` | Selection highlight, focus ring base |
| `--signal-on-dark` | `#ff7a55` | `oklch(72.8% 0.171 36.5)` | Display italics and rail tags on petrol |
| `--signal-deep` | `#a3371b` | `oklch(49.0% 0.148 35.2)` | Error text, failed checks, stamp ink, hover states, proof badge offset |
| `--rule` | `rgba(17, 28, 25, 0.18)` | — | Hairline dividers on paper |
| `--rule-strong` | `rgba(17, 28, 25, 0.55)` | — | Field and control borders on paper |
| `--rule-dark` | `rgba(246, 238, 220, 0.2)` | — | Hairline dividers on petrol |
| `--rule-dark-strong` | `rgba(246, 238, 220, 0.5)` | — | Outlined controls and headers on petrol |

Semantic mapping in use:

- **Background / surface:** `--paper` / `--paper-bright` / `--paper-deep`; dark bands use `--petrol`.
- **Text:** `--ink` (paper) or `--cream` (petrol); secondary `--ink-2` / `--cream-2`; muted `--ink-3`.
- **Accent / focus:** `--signal` (selection, focus outline); `--signal-on-dark` on dark display copy only; `--signal-deep` for small text and error state.
- **Success / ok:** ink chip on cream with a `--signal-deep` hard offset (`ok` class) and explicit "ok" text; failure uses `--signal-deep` text plus "fix"/"failed" labels. No separate green/red pair is tokenized because state is never color alone.
- **Code / data surfaces:** `--ink` block with cream text and `--rule-dark` internal rules.

Resolved contrast notes: on petrol, `--signal-on-dark` against `--petrol` measures 6.6:1 (the design checker flags it only when comparing against the default paper background). Orange button fills were removed from primary CTAs in favor of cream-on-petrol; status badges and copied states use ink/cream.

## Typography

| Token | Value | Use |
| --- | --- | --- |
| `--font-display` | `"Newsreader", Georgia, "Times New Roman", serif` | Section titles, hero, doc H1/H2, ledger stage names, brand wordmark |
| `--font-sans` | `"Familjen Grotesk", "Segoe UI", system-ui, sans-serif` | Body copy, navigation, buttons, docs prose |
| `--font-mono` | `"JetBrains Mono", ui-monospace, "Cascadia Mono", Consolas, monospace` | Labels, commands, data readouts, form values, captions |

Fonts are self-hosted under `site/public/fonts/` as latin-subset WOFF2 variable files, loaded from `@font-face` in `site/src/styles.css` with `font-display: swap`.

Type behavior currently implemented (sizes are fluid clamps, not yet tokenized):

- Hero display: `clamp(3.2rem, 6.3vw, 5.9rem)`, weight 500, line-height 0.94, letter-spacing -0.028em; italic emphasis uses `--signal-on-dark`.
- Section display: `clamp(2.7rem, 4.7vw, 4.5rem)`, weight 500, line-height 0.98, letter-spacing -0.022em.
- Doc H1: `clamp(2.4rem, 4vw, 3.5rem)`, line-height 1.02; doc H2 `2rem`; doc body `15.5px` / 1.68 line-height / max 74ch.
- Labels: mono `9–10.5px`, letter-spacing 0.06–0.14em, uppercase.
- Body measure: hero lede max 52ch; section lede max 50ch; docs body 74ch.

**Not yet tokenized:** fluid type scale values above, body sizes (`13–18px`), line-height values, and letter-spacing values are raw declarations in component rules.

## Spacing scale

Base unit: 4px. Tokens below are consumed in `site/src/styles.css`:

| Token | Value | Use |
| --- | --- | --- |
| `--space-4` | 16px | Hero route / console spacing |
| `--space-4-5` | 24px | Section index to heading |
| `--space-5` | 36px | Hero lede / actions / meta rhythm, boundary lede |
| `--space-6` | 48px | Intro to ledger, boundary snippet top, proof bottom top |
| `--space-7` | 72px | Hero grid padding bottom |
| `--space-8` | 108px | Section vertical padding |
| `--shell` | 1280px | Max content width (with fluid inner pad `clamp(20px, 4vw, 48px)`) |

**Not yet tokenized:** the full 4 / 8 / 12 / 16 / 24 / 36 / 48 / 72 / 108 spacing steps used by component paddings and grid gaps are raw pixel values in rules; `--space-*` tokens are applied on the major section rhythm.

## Component tokens

- **Radius strategy:** mixed by role, not uniform. `--radius-sheet: 5px` for paper sheets and code/docs blocks; `--radius-control: 3px` for buttons, inputs, segmented controls, nav cards; `--radius-none: 0px` for data chips, state tags, check stamps; circle only for tiny status dots. Pill shapes are refused.
- **Borders:** 1px hairline rules (`--rule`, `--rule-dark`); 1.5px ink / rule-strong on active inputs and primary buttons; 2px accent rails (boundary snippet, blood note).
- **Shadows:** flat hard offsets only, no blurred elevation. Console sheet: `12px 12px 0 rgba(0, 0, 0, 0.26)` (6px/6px at phone); proof `ok` chip: `2px 2px 0 var(--signal-deep)`. Both are raw component values (not yet tokenized).
- **Focus ring:** `:focus-visible { outline: 3px solid var(--signal); outline-offset: 3px; }`; form fields use a 2px `--signal` outline with 2px offset; segmented radios draw an inset `--signal` outline on the visible label.
- **Texture:** `/assets/chart-grid.svg` — an inline SVG of harbor/compass lines at 5.5% cream opacity placed behind petrol bands; flat lines only, no CSS gradients, no blur/glass.
- **Not yet tokenized:** hard-offset shadow values, chart-grid opacity, and the fixed 5px orange page edge strip (`body::before`).

## Button system

Shared `.button` base: inline-flex, 12px/16px padding, 1.5px solid border, `--radius-control`, Familjen Grotesk 14px weight 600, 9px gap, 140ms transform/color transition, active press resets translate.

- **Primary (light surfaces):** `.button-primary` — background `--ink`, text `--cream`; hover `--signal-deep` with cream text.
- **Primary (petrol surfaces):** `.hero`, `.section-boundary`, `.section-install` override to background `--cream`, text `--petrol`; hover `--paper-bright`.
- **Secondary / quiet:** `.button-quiet` — transparent with `--rule-strong` border on paper; on petrol, `--cream` text and `--rule-dark-strong` border; hover fills paper-deep or a 10% cream wash.
- **Small:** `.button-small` — 7px/11px padding, 12.5px text for console simulation controls.
- **Text:** `.button-text` — transparent, underline, `--signal-deep` hover for Reset.
- **Copy button:** `.copy-btn` inside `.code-shell` or `.md-body pre`; flips to cream/ink `.is-copied` state for 1.7s. Label always changes to "Copied" or "Copy failed" (no color-only feedback).
- **Disabled:** `.button:disabled` — 55% opacity, `cursor: progress`, no transform; used while a simulated deploy is mid-flight.
- **Not used / not defined:** danger button, icon-only button, pill button.

## Motion

- Hover/active: 140ms ease on transform, background-color, color, border-color; button press translates 1px, card/arrow shifts 3px.
- Console lifecycle: JS-driven steps wait 320ms (apply), 480ms (deploy → readiness/failure), 240ms (rollback); the Blood WASM state machine decides transitions; reduced-motion skips waits instantly.
- Copy confirmation: 1700ms label reset; simulation log lines appear directly with scroll-to-bottom.
- Reduced motion: `prefers-reduced-motion: reduce` sets scroll-behavior auto and collapses animation/transition durations to 0.01ms.
- No scroll-reveal animation, no parallax, no idle decoration. **Not yet tokenized:** durations/easings are raw values (140ms, 240/320/480ms, `ease`).

## Anti-references

- No purple/blue/cyan gradients, no neon glow, no glassmorphism or backdrop blur.
- No hacker-terminal monochrome page; dark is petrol with warm cream, and monospace is reserved for data/commands/labels.
- No card grid of icon + heading + one-liner; the proof section is a ledger table, the trust section a rail diagram.
- No pill buttons, uniform radius, floating stat cards, or generic centered SaaS hero.
- No Inter/Poppins/Roboto/Space Grotesk; no stock photos, no decorative 3D blobs, no emoji in copy.
- No em dashes, exclamation points, uppercase button labels, or "supercharge/unlock" filler.
- No external media, trackers, or third-party runtime scripts; fonts and the Blood WASM simulator are self-hosted.
