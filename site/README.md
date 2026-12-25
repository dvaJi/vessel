# vesselops.dev

Source for the Vessel website: a Bun-built static site with an editorial harbor-ledger design and a live plan console compiled from Blood to WebAssembly.

## Build and preview

Requires [Bun](https://bun.sh) 1.5+. No npm dependencies are installed: the generator uses Bun's built-in Markdown renderer and `Bun.serve`.

```sh
cd site
bun run build.ts        # writes site/dist
bun run preview.ts      # serves http://localhost:4173 (no-cache; /health)
bun test                # 17 tests: generator outputs, links, assets, Blood WASM ABI
```

`bun run build.ts` removes and recreates `dist/`, reads the docs directly from `../docs/*.md` plus the two background documents at the repository root, mirrors the raw markdown, renders HTML, and generates all agent-readable files. Rebuild after editing any doc.

`site/.gitignore` excludes `dist/`. `og.png` is committed at `site/public/og.png` and copied into the build.

## Output map

| Path | What it is |
| --- | --- |
| `index.html` | Landing page: editorial hero, live plan console, three-move ledger, trust boundary rail, proof table, agent manifest, install block |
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
| `assets/site.css`, `assets/app.js` | Visual system and client runtime |
| `fonts/` | Self-hosted Newsreader, Familjen Grotesk and JetBrains Mono (latin WOFF2) |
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

## Design system

Tokens live in `site/src/styles.css` (`:root`) and are documented with the preview at `.commandcode/design/design-system.md` and `.commandcode/design/design-system.html`. Direction: warm paper sheets on deep petrol bands, Newsreader display, Familjen Grotesk body, JetBrains Mono data, buoy-orange signal and flat rules instead of cards/gradients/glass. `og.png` was rendered at 1200×630 using the same tokens and fonts.

Font licenses: Newsreader, Familjen Grotesk and JetBrains Mono are SIL Open Font License families, bundled as latin-subset WOFF2 files from Google Fonts.

## Deploying

The output is plain static files with no external runtime requests; the CSP in `_headers` allows only self-hosted scripts, styles, fonts, WASM and images.

- **Cloudflare Pages:** build with `cd site && bun run build.ts`, publish `site/dist`. `_headers` and `_redirects` are picked up automatically. Point `vesselops.dev` and `www.vesselops.dev` at the Pages project, attach the custom domain, and verify `/install.sh`, `/llms.txt`, `/llms-full.txt`, `/agents.md`, `/.well-known/vessel.json`, `/docs/cli.md` and `/wasm/vessel-sim.wasm` (content type `application/wasm`).
- **Existing tunnel host:** the built `dist/` can also be served behind the Vessel Cloudflare tunnel on loopback; keep the static server bound to `127.0.0.1` and route `vesselops.dev` plus `www.vesselops.dev` in the cloudflared ingress.

After changing the domain or release version, update `SITE_URL`, `RELEASE_TAG` and related constants in `site/src/shared.ts`, rebuild and rerun `bun test`.

## Adding docs

1. Edit or add markdown in `../docs/` (or root for background docs).
2. Register the entry in `DOC_DEFS` in `site/build.ts` (order, nav label, group, raw path, HTML path). Optional entries (`ui.md`, `comparison.md`) are skipped until their source exists; files under `docs/img/` are copied automatically when present.
3. Run `bun run build.ts && bun test`. Raw markdown, `llms.txt`, `llms-full.txt`, `.well-known/vessel.json`, the sitemap and docs navigation all regenerate from the registry.
