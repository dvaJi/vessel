# vesselops.dev

Source for the Vessel website: a Bun-built static site with three WebGL2 exhibits and a plan console, all driven by Blood compiled to WebAssembly. Its visual language follows [blood-lang.org](https://blood-lang.org).

## Build and preview

Requires [Bun](https://bun.sh) 1.5+. No npm dependencies are installed: the generator uses Bun's built-in Markdown renderer and `Bun.serve`.

```sh
cd site
bun run build.ts        # writes site/dist
bun run preview.ts      # serves http://localhost:4173 (no-cache, production CSP; /health)
bun test                # generator outputs, links, assets, both Blood WASM modules
```

`bun run build.ts` removes and recreates `dist/`, reads the docs directly from `../docs/*.md` plus the two background documents at the repository root, mirrors the raw markdown, renders HTML, and generates all agent-readable files. Rebuild after editing any doc.

`site/.gitignore` excludes `dist/`. `og.png` is committed at `site/public/og.png` and copied into the build.

## Output map

| Path | What it is |
| --- | --- |
| `index.html` | Landing page: ship hero, simulated deploy with plan console, the three moves, request gates, receipts, agent files, install |
| `docs/` | Documentation index and HTML pages rendered from repo markdown with TOC, search filter, code copy buttons, raw markdown buttons and prev/next |
| `docs/*.md` | Raw markdown mirrors, byte-identical to `../docs/*.md`; `README.md`, `Vessel-Architecture.md`, `Vessel-Design-Review.md` mirror the repo root so relative links stay valid |
| `llms.txt` | Compact LLM map (llmstxt.org shape): start here, docs, interfaces, background, boundaries |
| `llms-full.txt` | Full docs corpus in one file with source comments |
| `agents.md` | Operating brief for agents: modes, install, safe flow, RPC protocol/roles, hard rules, honest boundaries |
| `agent-brief.txt` | One-screen pasteable context used by the "Copy agent brief" button |
| `index.md` | Markdown version of the landing page |
| `.well-known/vessel.json` | Machine-readable product/release/docs facts (`vessel.well-known/v1`) |
| `install.sh` | Checksum-verified Linux installer (`x86_64`/`amd64`, `aarch64`/`arm64`); honors `INSTALL_DIR` and `VESSEL_DOWNLOAD_BASE` |
| `robots.txt`, `sitemap.xml`, `404.html` | Discoverability and fallback page |
| `blood/sim.blood.txt`, `blood/package.blood.txt` | Readable copy of the Blood WASM simulator source |
| `wasm/vessel-sim.wasm` | Blood 0.0.22 wasm32 module (5,815 bytes, zero host imports) |
| `wasm/harbor.wasm` | Sea, ship and request-gate simulations (Blood 0.0.22, zero host imports) |
| `assets/site.css`, `assets/app.js`, `assets/harbor.js` | Visual system, client runtime, WebGL2 exhibits (home page only). Linked with a content hash |
| `stills/` | Images shown without WebGL2, WebAssembly or script |
| `licenses/` | Font licences and credits |
| `fonts/` | Self-hosted OpenMono and Anton (WOFF2 subsets) |
| `og.png` | 1200×630 Open Graph card rendered from the real site palette and fonts |
| `_headers`, `_redirects` | Cloudflare Pages headers (CSP, cache, markdown content types) and short redirects (`/agents`, `/llms`, `/install`) |

## Blood WASM simulator

`site/wasm/sim.blood` mirrors Vessel's validation and FNV-1a rules and adds the simulated lifecycle state machine. `site/src/app.js` loads the module, allocates input buffers with the Blood runtime allocator, and calls the exports:

- `vessel_sim_slug`, `vessel_sim_host`, `vessel_sim_path`, `vessel_sim_port`, `vessel_sim_mix`, `vessel_sim_image`
- `vessel_sim_hash` (FNV-1a 64-bit matching `vessel.model.fnv1a`)
- `vessel_sim_step` (planned → applied → deploying → ready/failed → rolled back)
- `vessel_sim_version`, `vessel_sim_root` (keep-alive anchor); `memory`, `blood_alloc`, `blood_free` come from the runtime

Rebuild it (Blood 0.0.22 + `wasm-ld` from LLVM/lld):

```sh
cd site/wasm
blood check
blood build vessel.site.sim.root --target wasm32-unknown-unknown --emit cdylib \
  -o ../public/wasm/vessel-sim.wasm
cd ..
bun test wasm/sim.test.ts
```

The binary is committed so the site builds with Bun alone in CI. The wasm tests cover the export list, zero imports, validation parity with `vessel.model`, FNV-1a reference vectors (`""`, `"a"`, `"abc"`), lifecycle transitions and the root tag.

## WebGL2 exhibits

`site/harbor/harbor.blood` steps everything that moves; `site/src/harbor.js` only uploads its memory and draws.

- **Ship** (hero and deploy sections): a 96 by 96 cell sea (periodic swells plus a wave equation for ripples), a hull on damped springs, and a crane whose target is the current `vessel_sim_step` state. `app.js` sends each state as a `vessel:state` event. A fragment shader ray-marches the scene into one texel per dot, and a second pass prints the dots.
- **Gates** (trust section): one lane per operation. The identity gate calls `vessel.policy.allowed` and `env_allowed` from the repository's own `policy.blood`.

Exhibits run only while visible, use larger dots when frames are slow, draw a still under `prefers-reduced-motion`, and recover from a lost context. Without WebGL2 or WebAssembly the images in `public/stills/` stay in place and the page still works.

Rebuild after changing `harbor.blood` **or the root `policy.blood`** (Blood 0.0.22 and `wasm-ld` on `PATH`):

```sh
sh site/harbor/build.sh
```

It writes `public/wasm/harbor.wasm` and `harbor.lock`. `bun test` compares the lock's hashes with the sources, so a policy change without a rebuild fails CI.

## Design system

Tokens live in `site/src/styles.css` (`:root`) and are described in `.commandcode/design/design-system.md`. `og.png` and the stills are captures of the running page.

Vessel is not made or endorsed by Anomaly. Fonts and adapted styling are credited in `public/licenses/README.txt`.

## Deploying

The output is plain static files with no external runtime requests; the CSP in `_headers` allows only self-hosted scripts, styles, fonts, WASM and images.

- **Cloudflare Pages:** build with `cd site && bun run build.ts`, publish `site/dist`. `_headers` and `_redirects` are picked up automatically. Point `vesselops.dev` and `www.vesselops.dev` at the Pages project, attach the custom domain, and verify `/install.sh`, `/llms.txt`, `/llms-full.txt`, `/agents.md`, `/.well-known/vessel.json`, `/docs/cli.md` and `/wasm/vessel-sim.wasm` (content type `application/wasm`).
- **Existing tunnel host:** the built `dist/` can also be served behind the Vessel Cloudflare tunnel on loopback; keep the static server bound to `127.0.0.1` and route `vesselops.dev` plus `www.vesselops.dev` in the cloudflared ingress.

After changing the domain or release version, update `SITE_URL`, `RELEASE_TAG` and related constants in `site/src/shared.ts`, rebuild and rerun `bun test`.

## Adding docs

1. Edit or add markdown in `../docs/` (or root for background docs).
2. Register the entry in `DOC_DEFS` in `site/build.ts` (order, nav label, group, raw path, HTML path). Optional entries (`ui.md`, `comparison.md`) are skipped until their source exists; files under `docs/img/` are copied automatically when present.
3. Run `bun run build.ts && bun test`. Raw markdown, `llms.txt`, `llms-full.txt`, `.well-known/vessel.json`, the sitemap and docs navigation all regenerate from the registry.
