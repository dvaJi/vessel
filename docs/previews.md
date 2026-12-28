# Previews of pull requests

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel can give every open pull request of an app an address of its own, such as `pr-12-shop.example.com`. It builds each new commit there and removes everything when the pull request is closed or merged. Everything here also works in the [panel](panel.md).

![An app in the panel with two pull requests: one runs, one comes from a fork and waits](img/panel-previews.png)

**A preview gets nothing of production:** no variables, no secrets, no volume. **The code of a fork is only built after an administrator allowed that commit.**

## Set it up

You need an app that is [built from GitHub](builds.md) and a server that is [connected to Cloudflare](domains.md), or a tunnel of your own with `cloudflared`.

1. **Let Vessel read pull requests.** Give your App at GitHub the permission **Pull requests: read**, and accept the change where it is installed. A token needs the same permission. Apps that the panel made before this version do not have it yet; they keep building without it.

2. **Run [Vessel's proxy](deployment.md#updates-without-a-gap)** on the server and enable it. All previews share one port of it. If it ran before an update of Vessel, restart it: `systemctl restart vessel-proxy`.

3. **Only with a tunnel of your own: send the addresses to that port,** once. On a connected server Vessel does it. In the configuration of `cloudflared`, below your exact addresses:

   ```yaml
   ingress:
     - hostname: shop.example.com
       service: http://127.0.0.1:8080
     - hostname: "*.example.com"
       service: http://127.0.0.1:8099
     - service: http_status:404
   ```

   The first rule that fits wins. Vessel makes the DNS record of each preview itself, so the daemon needs [`--provider cloudflare`](deployment.md#cloudflare-edge-provider).

4. **Say who may open them.** In Cloudflare, make one Access application for exactly `pr-*-shop.example.com`, your address with `*` for the number, and add a policy for your team. It counts for all previews, and they wait until it exists. **Do not delete it while previews run:** they would be open to everyone. A wider one, such as `*.example.com`, is not recognized. If everyone may see your previews, set `"exposure": "public"` instead.

5. **Turn it on** in the [manifest](manifest.md#previews), then `plan` and `apply`:

   ```json
   "git": {
     "repo": "you/shop",
     "previews": {"host": "pr-{pr}-shop.example.com"}
   }
   ```

The daemon looks at GitHub once a minute. The first preview starts after that.

**Use one label for the address,** as in `pr-{pr}-shop.example.com`. Cloudflare's free certificate does not cover `pr-12.shop.example.com`.

**Better: a separate domain for previews.** Code on `pr-12-shop.example.com` can set cookies for all of `example.com`. If your app trusts such cookies, add a second domain with `vessel zone add` and use that.

## Variables and secrets

All previews of an app share one set, in the environment `preview`:

```sh
alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'

AT="--server hel-1 --project shop --env preview --workload web"
v vars set LOG_LEVEL=debug $AT
v secrets set DATABASE_URL $AT < test-database.txt
v secrets set NPM_TOKEN $AT --build < npm-token.txt     # for building
```

Values under `env` and `secrets` in the manifest are for the app only, so a preview does not get them either. The port, readiness path and command are the same as the app's.

**Anyone who can push to a branch can read these values,** by changing the code. So only put test values here.

For a test database that all previews share, [create one](databases.md#create-one) with `--env preview`. Vessel makes no database for each preview.

## Forks

Pull requests from the repository itself are built at once. This includes those of bots such as Dependabot. One from a fork waits with the status `approval`:

```sh
v previews list web --server hel-1 --project shop
v previews approve web 13 COMMIT --server hel-1 --project shop
```

`COMMIT` is the full hash of what you read. Only administrators can do this. **Read the whole change first,** also the Dockerfile and new packages: building it runs its code on your server, and the preview gets the values above. The next push waits for approval again.

[What a build can reach](builds.md#what-a-build-can-reach) also counts for previews.

## When one ends

| What happens | Then |
|---|---|
| The pull request is closed or merged | address, container, images and settings of the preview go |
| `v previews remove web 12 …` | the same, until its next commit |
| You change the address, its port or who may open it | old previews go, new ones come; forks need approval again |
| You remove `git.previews` and apply | all go |

Vessel removes nothing just because GitHub does not answer: it asks about each missing pull request first. A removal that fails is tried again after 10 minutes.

At most 5 previews run at once for an app. More wait until one ends; `limit` changes that, up to 20. Each may use as much memory as the app, or what `memory` says.

## What we tested

CI builds [this repository's own pull request](https://github.com/dvaJi/vessel/blob/master/scripts/e2e-builds.py) as a preview with real GitHub and real Docker, opens it by its address, and removes it. Forks, approval, limits and closing are tested against stand-ins. **Not tested: a real Cloudflare account,** so check with a private window that the first preview asks for a sign-in. Also not tested: the new permission of a real GitHub App.

## What it does not do yet

- Comments or checks on the pull request: the address is in the panel and in `previews list`
- A database for each preview
- Building the merge result: Vessel builds the newest commit of the pull request
- Separate networks: all previews of a project reach each other

---

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
