# Read-only web page

`vessel ui` serves a small read-only page on `127.0.0.1`. It is optional: nothing depends on it, and it runs only while you want it. To change things in a browser, or to see several servers at once, use the [panel](panel.md).

```sh
vessel ui [--port 7780] [--socket /run/vessel/daemon.sock]
# {"ok":true,"url":"http://127.0.0.1:7780/#token=..."}
```

Open the printed address. A new token is made at every start.

![Overview: counts, workloads with their recorded state, latest jobs](img/ui-overview.png)

| Page | Shows |
|---|---|
| Overview | counts, workloads with recorded state and active release, latest jobs |
| Workload | its releases |
| Jobs, job | all jobs; one job with error and output |
| Routes, Servers | what `routes.list` and `servers.list` return |
| Audit | newest events first; administrators only |

Pages refresh every 5 seconds while their tab is visible.

**States are what Vessel recorded at the last job.** The page does not ask Docker, so a container that crashed later still says `deployed`.

## Who may see what

The page is a client of the [daemon socket](daemon-rpc.md), like `vessel rpc`. It never opens the database. The daemon sees the OS user who runs `vessel ui` and applies that user's role, so that user must be a registered principal.

Whoever has the token sees what that OS user may see. To protect it:

- the server listens on `127.0.0.1` only and has no option to change that;
- the token sits behind `#` in the address, so browsers do not send it to servers; the page moves it to the tab's storage and removes it from the address bar;
- requests need the token in an `Authorization` header (no cookies, so other sites cannot use your session);
- foreign `Host` names and requests with proxy headers are refused;
- only reads are reachable: no address maps to a deploy, rollback, plan or apply.

Do not put it behind a public tunnel or proxy. Blood's `http` package is pre-alpha.

## A page for a remote host

Run it on the host and forward the port with an SSH key that allows forwarding:

```sh
ssh -t -L 7780:127.0.0.1:7780 admin@host vessel ui
```

The forced-command keys in [Daemon and RPC](daemon-rpc.md#host-wiring) set `no-port-forwarding`, so they cannot do this, by design. Each host has its own page; the [panel](panel.md) shows several.

---

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
