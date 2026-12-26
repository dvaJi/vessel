# vesselops.dev

Source for the Vessel website: a Bun-built static site with WebGL2 exhibits, diagrams with simulated traffic and a plan console, all driven by Blood compiled to WebAssembly. Its visual language follows [blood-lang.org](https://blood-lang.org).

## Build and preview

Requires [Bun](https://bun.sh) 1.5+. No npm dependencies are installed: the generator uses Bun's built-in Markdown renderer and `Bun.serve`.

```sh
cd site
bun run build.ts        # writes site/dist
bun run preview.ts      # serves http://localhost:4173 (no-cache, production CSP; /health)
bun test                # generator outputs, links, assets, the Blood WASM modules
```

`bun run build.ts` removes and recreates `dist/`, reads the docs directly from `../docs/*.md` plus the two background documents at the repository root, mirrors the raw markdown, renders HTML, and generates all agent-readable files. Rebuild after editing any doc.

`site/.gitignore` excludes `dist/`. `og.png` is committed at `site/public/og.png` and copied into the build.

## Output map

| Path | What it is |
| --- | --- |
| `index.html` | Landing page: ship hero, simulated deploy with plan console, memory footprint, the three moves, request gates, receipts, agent files, install |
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
| `wasm/harbor.wasm` | Sea, ship, request-gate, diagram-traffic, memory-plot, tank and request-stream simulations (Blood 0.0.23, zero host imports) |
| `wasm/artery.wasm` | The artery that runs down the landing page (Blood 0.0.22, zero host imports) |
| `assets/site.css`, `assets/app.js`, `assets/harbor.js`, `assets/artery.js` | Visual system, client runtime, WebGL2 exhibits (home page and docs pages with a figure), artery (home page only). Linked with a content hash |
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

## Diagrams and figures in the docs

The markdown is the only source; nothing here needs a second copy of a diagram or a number.

- `src/diagram.ts` reads the Mermaid flowcharts, lays them out and writes SVG at build time. It supports `flowchart TD|LR`, one level of `subgraph`, `[box]`, `[(store)]`, `{choice}`, `-->`, `-->|label|` and `-. label .->`, and stops the build on anything else. `LR` is drawn top-down to fit the column. Mermaid itself is not used: it is megabytes of script and needs inline styles, which the CSP forbids.
- `src/comparison.ts` turns the two tables of `docs/comparison.md` into the marked feature table and the memory plot (one dot per 0.5 MB). A cell's words are always kept.
- `src/gates.ts` is the role exhibit, shared by the home page and `docs/daemon-rpc.html`.
- `harbor.js` adds the motion: blood in the lines, boxes that fill as it arrives and drain again, dots that drop into place. Without WebGL2, script or with reduced motion the drawings stay as they are.

A new or edited diagram also needs its box and arrow counts updated in `tests/site.test.ts`.

## WebGL2 exhibits

`site/harbor/harbor.blood` steps everything that moves; `site/src/harbor.js` only uploads its memory and draws.

- **Ship** (hero and deploy sections): a 96 by 96 cell sea (periodic swells plus a wave equation for ripples), a hull on damped springs, and a crane whose target is the current `vessel_sim_step` state. `app.js` sends each state as a `vessel:state` event. A fragment shader ray-marches the scene into one texel per dot, and a second pass prints the dots.
- **Gates** (trust section): one lane per operation. The identity gate calls `vessel.policy.allowed` and `env_allowed` from the repository's own `policy.blood`.

- **Tanks** (footprint section): a server's memory to scale, filled by the idle memory of each tool. `src/comparison.ts` reads the numbers from `docs/comparison.md`.
- **Artery** (whole landing page): `site/artery/artery.blood`, drawn by `site/src/artery.js`. It is laid out from the page's own columns each time they change, grows capillaries into the empty part of each rail, and speeds up when you scroll or a release becomes ready.

Colour means one thing everywhere: crimson is alive (the active release, a request that gets through). What a gate or a check refuses is drained and printed pale.

Exhibits run only while visible, use larger dots when frames are slow, draw a still under `prefers-reduced-motion`, and recover from a lost context. Without WebGL2 or WebAssembly the images in `public/stills/` stay in place and the page still works.

Rebuild after changing `harbor.blood` **or the root `policy.blood`** (Blood 0.0.23 and `wasm-ld` on `PATH`):

```sh
sh site/harbor/build.sh
```

After changing `artery.blood`, run `sh site/artery/build.sh`, which writes `artery.wasm` and `artery.lock` the same way.

`harbor/build.sh` writes `public/wasm/harbor.wasm` and `harbor.lock`. `bun test` compares the lock's hashes with the sources, so a policy change without a rebuild fails CI.

## Design system

Tokens live in `site/src/styles.css` (`:root`) and are described in `.commandcode/design/design-system.md`. `og.png` and the stills are captures of the running page.

Vessel is not made or endorsed by Anomaly. Fonts and adapted styling are credited in `public/licenses/README.txt`.

## Deploying

The output is plain static files with no external runtime requests; `_headers` sets a CSP that allows only self-hosted scripts, styles, fonts, WASM and images, plus `X-Vessel-Site: worker` for the Worker smoke test.

### Cloudflare Worker (`.github/workflows/deploy-site.yml`)

The `Deploy site` workflow runs on pushes to `master` that touch `site/**`, `docs/**`, the root docs/README or the workflow, and on manual `workflow_dispatch`. It builds and tests the site with Bun, checks the expected artifacts, deploys with `wrangler deploy --config wrangler.toml`, then smoke-tests the live routes.

`site/wrangler.toml` configures:

- Assets-only Worker `vesselops-site` from `./dist`, `compatibility_date = "2026-12-24"`, `not_found_handling = "404-page"` (serves `404.html` with a 404 status), and `html_handling = "none"` so flat `.html` and directory index URLs are served directly without Cloudflare's pretty-URL 307 redirects. `_redirects` rewrites `/` to `/index.html` and `/docs/` to `/docs/index.html` with status 200, plus 302/301 redirects for `/agents`, `/llms`, `/install`, and `/docs`.
- Zone routes `vesselops.dev/*` and `www.vesselops.dev/*` in zone `vesselops.dev`, with `workers_dev = false`. No Custom Domain is declared, so the existing proxied apex/www CNAMEs to the Cloudflare Tunnel stay intact as a fallback if the Worker is removed. Worker routes intercept matching requests before the origin.
- Workers Static Assets applies `dist/_headers` (CSP, cache-control, content types for raw markdown, `llms*.txt`, `agents.md`, `install.sh`, and `X-Vessel-Site: worker`) and `dist/_redirects` (rewrites and short redirects).

Required repository secrets (Settings → Secrets and variables → Actions):

| Secret | Value / permissions |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID that owns the `vesselops.dev` zone |
| `CLOUDFLARE_API_TOKEN` | Scoped API token with **Account → Workers Scripts: Edit** and **Zone → Workers Routes: Edit** for `vesselops.dev` (Zone: Read if Wrangler requests it) |

The smoke test waits for the Worker route to answer at `https://vesselops.dev/` with `X-Vessel-Site: worker` (the Python tunnel server does not send this header, so it proves the Worker is serving), then verifies CSP, `/docs/ui.html`, the wasm/install/markdown content types, `/llms.txt`, `.well-known/vessel.json`, and the custom 404. It requires the Worker to answer within about 40 seconds of deploy; if the account has no Workers Routes permission the deploy fails before the smoke test and the tunnel keeps serving the last build.

Validate the config locally without deploying:

```sh
cd site
bun run build.ts && bun test
bunx wrangler@4.177.0 deploy --config wrangler.toml --dry-run --outdir /tmp/vessel-worker
```

### Cloudflare Pages and the tunnel host

- **Cloudflare Pages:** publish `site/dist` to a Pages project; `_headers` and `_redirects` are picked up. Attach `vesselops.dev` and `www.vesselops.dev` after removing any conflicting Worker routes.
- **Existing tunnel host:** the built `dist/` can be served behind the Vessel Cloudflare tunnel on loopback (`vesselops-site.service`, `127.0.0.1:18090` on the Hetzner host), which is how the site was first deployed. Keep the static server bound to loopback; the tunnel ingress maps `vesselops.dev` and `www.vesselops.dev` to it. Worker routes take precedence while deployed.

After changing the domain or release version, update `SITE_URL`, `RELEASE_TAG` and related constants in `site/src/shared.ts`, rebuild and rerun `bun test`.

## Adding docs

1. Edit or add markdown in `../docs/` (or root for background docs).
2. Register the entry in `DOC_DEFS` in `site/build.ts` (order, nav label, group, raw path, HTML path). Optional entries (`ui.md`, `comparison.md`) are skipped until their source exists; files under `docs/img/` are copied automatically when present.
3. Run `bun run build.ts && bun test`. Raw markdown, `llms.txt`, `llms-full.txt`, `.well-known/vessel.json`, the sitemap and docs navigation all regenerate from the registry.
