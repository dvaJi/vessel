# Vessel site design system

Source of truth: `site/src/styles.css`. Preview: [design-system.html](./design-system.html), which links that stylesheet.

## Direction

The site shares a visual language with [blood-lang.org](https://blood-lang.org), the language Vessel is written in: a near-black sheet, one crimson, one monospace size, worn rubber-stamp labels, and halftone pictures printed by WebGL2. The subject is Vessel's own: a cargo ship at night, and gates that requests pass through. Do not use Blood's drop, wordmark or artwork.

## Colour

| Token | Hex | Use |
| --- | --- | --- |
| `--ground` | `#0a0a0a` | Page |
| `--raised` | `#131211` | Command boxes, code blocks, menus |
| `--line`, `--line-soft` | `#343230`, `#1f1e1d` | Control borders, dividers |
| `--paper` | `#f2f2f2` | Main text |
| `--ink-2`, `--ink-3` | `#a8a5a0`, `#8a8782` | Secondary text, labels |
| `--red` | `#dc1f3a` | Fills, stamps, marks. About 4:1 on the ground, so never small text |
| `--red-text` | `#ff4258` | Links, errors, focus outline |
| `--sand` | `#d1bc8c` | Code output |

Crimson marks one thing at a time: the active release, a refusal, or the selected tab. State is always written in words as well.

## Type

- `--text`: OpenMono Kinky for everything, 15 to 16 px. Hierarchy comes from tone and space, not size.
- `--head`: OpenMono Condensed Medium in capitals for section titles.
- `--word`: Anton, only for the wordmark.

## Layout

- `.band`: a 260 px rail that explains, beside a stage that shows. One column below 900 px.
- `.try`: one line above an exhibit that says what it is, then what to do.
- `.tabs`: panels are all on the page; script shows one at a time.
- `.stamp`: a short claim. Keep to a few per screen.

## Motion and access

- Exhibits respond to the pointer or show a real state. Nothing on the page moves without a reason in the product.
- Reduced motion draws stills. Every canvas has an image behind it and its meaning in text beside it.
- Focus is a 2 px `--red-text` outline.
- The CSP blocks inline styles: set styles in the stylesheet or from script.
