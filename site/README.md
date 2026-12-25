# Vessel site

A static landing page in the visual language of [Blood's site](https://github.com/anomalyco/blood/tree/dev/site):
near-black sheet, Anton + OpenMono type, crimson ink stamps, and live 3D scenes printed through a
staggered halftone screen.

No build step. Serve this directory as-is:

```sh
python3 -m http.server 8765 -d site   # then open http://localhost:8765/
```

| File | What it does |
|---|---|
| `index.html` | All content, as static HTML (readable without JS) |
| `style.css` | The sheet: palette, bands, stamps, tabs, grain |
| `scene.js` | WebGL2 scenes. Pass 1 raymarches one sample per halftone cell (R = paper light, G = red light); pass 2 prints each cell as a square. `data-scene="ship"` (hero) and `"globe"` (fleet). Drag to turn. One still frame under `prefers-reduced-motion`; a CSS dot screen without WebGL2. |
| `site.js` | Tabs (keyboard-navigable), copy buttons, the pipeline's auto-walk, corner wordmark |
| `fonts/` | Anton and OpenMono subsets from Blood's site, with their OFL licenses |

Code samples on the page are taken from `docs/`. Update them together when output shapes change.
