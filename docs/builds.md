# Builds from GitHub

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel can build an app from its GitHub repository, on the server that runs it, and deploy the result. It uses the repository's Dockerfile, or [Railpack](https://railpack.com) when there is none. No registry is involved. Everything here also works in the [panel](panel.md).

![An app in the panel: its container, address, builds and releases](img/panel-builds.png)

**Build only repositories whose authors you trust.** A build runs their code on your server. [What a build can reach](#what-a-build-can-reach) says where the limits are.

You need on the server: Docker with the Buildx plugin, `openssl`, `curl` and `age`.

## Connect a server to GitHub

Each server has its own connection. GitHub never has to reach the server: Vessel asks, so no port and no webhook is needed.

**In the panel:** Servers → GitHub → **Connect**. GitHub then makes an App that belongs to you alone, and you choose the repositories it may read. This is the better way: Vessel gets tokens that last an hour, and only for reading code and pull requests.

**On the command line,** as the daemon's user and with its database, [as for databases](databases.md#create-one):

```sh
alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'

v github connect < token.txt                       # a token
v github connect --app-id 123456 < private-key.pem # or an App that you made yourself
v github status
```

- For a token, take a [fine-grained one](https://github.com/settings/personal-access-tokens/new) with only **Contents: read**, and **Pull requests: read** for [previews](previews.md). It reaches what its owner may read, until it expires.
- An App that you make yourself needs the permissions **Contents: read** and **Metadata: read**, for [previews](previews.md) also **Pull requests: read**, and no webhook.
- For GitHub Enterprise Server, add `--api https://github.example.com/api/v3`. We have not tested that.
- The key or token is stored encrypted, like [every secret](deployment.md#variables-and-secrets).

## Build an app

Say in the [manifest](manifest.md#an-app-from-a-repository) where the source is, instead of an image:

```json
{
  "name": "web",
  "port": 8080,
  "readiness": "/health",
  "git": {"repo": "you/shop", "branch": "main", "path": "apps/web"},
  "routes": [{"host": "shop.example.com", "exposure": "public"}]
}
```

```sh
v plan --file vessel.json --server hel-1
v apply --plan 1
v build web --server hel-1 --project shop
```

`build` takes the newest commit of the branch, builds it and deploys it. A build that fails changes nothing about the running app.

- `--commit SHA` builds another commit. It has to be part of the branch.
- `--no-cache` runs every step again.
- The app learns its port from the variable `PORT`, unless you set one yourself.
- `v builds list web …` shows what was built, `v builds log JOB_ID` the output.

**To go back, roll back** as with any app; nothing is built again for that. Vessel keeps the images of the last 5 builds and the ones in use.

### Build every commit

```sh
v builds auto web on --server hel-1 --project shop
```

The daemon looks for new commits once a minute, builds the newest one and deploys it. It starts after you have built the app once by hand, so that its variables can be there first. `"auto": true` in the manifest does the same; the next `apply` puts back what the manifest says.

After a rollback, or a build of an older commit, the app stays there until the next commit arrives. Commits that arrive during a build are built together afterwards. A commit that does not build is not tried again. Every such build appears in the log as `github`.

### Build pull requests

Each open pull request can have an address of its own. See [Previews](previews.md).

## Variables and secrets for the build

A build does not get the variables and secrets of the running app, and the app does not get those of the build. Set them with `--build`:

```sh
AT="--server hel-1 --project shop --workload web --build"
v vars set PUBLIC_API_URL=https://api.example.com $AT
v secrets set NPM_TOKEN $AT < npm-token.txt
```

| | With a Dockerfile | With Railpack |
|---|---|---|
| Variable | `ARG PUBLIC_API_URL` | in the environment of the build |
| Secret | `RUN --mount=type=secret,id=NPM_TOKEN,env=NPM_TOKEN …` | in the environment of the build |

- **A variable can stay readable in the image.** A secret does not, unless the build itself writes it somewhere.
- With a Dockerfile, a step does not run again because a secret changed. Use `--no-cache` after changing one.
- Names that start with `BUILDKIT_`, and `GIT_AUTH_TOKEN`, belong to the builder.
- Vessel replaces the values of secrets with `***` in the output of a build. It cannot recognize one that the build changed, for example to base64.

## What a build can reach

| | |
|---|---|
| Memory | 2 GB for all builds together, without swap. A build that needs more ends; apps keep theirs. |
| Processor | What the apps leave over: a build has half the usual weight. |
| Time | 45 minutes |
| Disk space for the cache | 10 GB |
| At once | One build per server. Deploys and backups go on meanwhile. |
| GitHub's token | Not reachable. A separate first step gets the files and runs nothing of them. |
| Secrets | Only those set with `--build` for this app |
| Network | Yes, the internet and whatever a container on this server can reach |

Change the limits with `v builds limits --memory 4g --cpus 2 --minutes 60 --cache 20g`, or on the Servers page. They count from the next build.

**The builder is a privileged container,** because BuildKit needs that. Steps of a build do not get these rights, but a hole in BuildKit or the kernel would lead to the server. Vessel uses one builder for all apps of a server, and only keeps the directories apart that a build caches. For code that you do not trust, use another server.

Images are not pushed anywhere. If the server is lost, build the commit again. The [escape page](escape.md#images-that-vessel-built) says how to keep one.

## What we tested

CI builds [two small apps](https://github.com/dvaJi/vessel/tree/master/scripts/fixtures/build) from this repository with real GitHub and real Docker on every change, on x86-64: with a Dockerfile and with Railpack, secrets, the limits for memory and time, a killed daemon, a new commit, rollback, and a commit from outside the branch. The App is tested against a stand-in for GitHub that checks its signatures. Not tested: making an App at the real GitHub, GitHub Enterprise Server, and builds on ARM64.

## What it does not do yet

- Submodules and files in Git LFS
- GitLab, Bitbucket and other hosts
- Building on another machine than the one that runs the app

---

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
