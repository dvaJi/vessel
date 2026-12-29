# Ready-made apps

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

`vessel app new` writes a manifest for a popular app, with its image pinned by version and digest. From there it is an ordinary Vessel project: you plan, apply, deploy and roll it back like your own apps.

| App | `NAME` | Version | Exposure | Port on `127.0.0.1` | Keeps data in |
|---|---|---|---|---:|---|
| n8n, workflow automation | `n8n` | 3.7.6 | access | 5678 | SQLite in a volume |
| Uptime Kuma, monitoring | `uptime-kuma` | 2.5.13 | access | 3001 | SQLite in a volume |
| Umami, web analytics | `umami` | 3.5.1 | public | 3002 | its own Postgres 17.12, in a volume |
| Grafana, dashboards | `grafana` | 13.4.1 | access | 3003 | SQLite in a volume |
| Forgejo, Git hosting | `forgejo` | 15.0.15 (long-term support) | public | 3004 | SQLite and repositories in a volume |
| Vaultwarden, passwords | `vaultwarden` | 1.38.0 | public | 3005 | SQLite in a volume |

The exposure is a suggestion; you always choose it with `--exposure`. `access` puts Cloudflare Access in front, which is safer but stops everything that is not a browser: webhooks, the Umami tracking script, Git and the Bitwarden apps. It cannot be changed later with a new plan, so choose with that in mind.

All images exist for `amd64` and `arm64`.

## Set one up

Run this on the server, as the user that runs Vessel. The server and the zone must be in the [inventory](manifest.md#inventory-vessel-inventoryjson).

```bash
vessel app list
vessel app new grafana --server hel-1 --host grafana.example.com --exposure access
```

This writes `grafana.json` and prints it with two lists: `notes`, what to know about the app, and `steps`, the commands to run in order. For Grafana the steps are:

```bash
install -d -m 700 /etc/vessel/secrets/grafana/production
[ -e /etc/vessel/secrets/grafana/production/GRAFANA_ADMIN_PASSWORD ] || (umask 022 && openssl rand -hex 32 > /etc/vessel/secrets/grafana/production/GRAFANA_ADMIN_PASSWORD)
vessel plan --file grafana.json
vessel apply --plan PLAN_ID --provider cloudflare
vessel deploy grafana --server hel-1 --project grafana --env production --image docker.io/grafana/grafana:13.4.1@sha256:...
```

Put the `plan_id` that `vessel plan` prints in place of `PLAN_ID`. The manifest is yours: edit it before you plan, for example to set `memory`.

`--project` (default: the app's name), `--env`, `--port` and `--file` change the rest. Use another `--project` and `--port` to run an app twice on one server.

## First sign-in

| App | How |
|---|---|
| n8n, Uptime Kuma | The first visitor creates the owner. Open it right after the deploy, above all when it is public. |
| Umami | `admin` / `umami`. Change it right after the deploy. |
| Grafana | `admin` and the password in the `GRAFANA_ADMIN_PASSWORD` file. |
| Vaultwarden | Sign-up is closed. Open `/admin` with the token in the `ADMIN_TOKEN` file, invite your address, then register with it. |
| Forgejo | Sign-up is closed. The last step creates the first admin and prints its password. |

## Secrets

The steps create each secret once and never replace it. Vessel does not see the values; the manifest holds only their names.

The files are readable for everyone (`0644`) inside a directory that only its owner can enter (`0700`). Grafana, Umami and Postgres do not run as root, so they cannot read a root-owned `0600` file. The directory keeps other users of the server out.

## Update

Vessel does not look for new versions. A new Vessel release may pin newer ones, and you can deploy one yourself at any time:

1. Read the app's release notes and back up its data. Many apps change their database at the first start and cannot go back, so a rollback of the image alone may not work.
2. Get the digest: `docker buildx imagetools inspect docker.io/grafana/grafana:NEW_VERSION`.
3. `vessel deploy grafana --server hel-1 --project grafana --image docker.io/grafana/grafana:NEW_VERSION@sha256:...`

Do not move Umami's Postgres to another major version this way. That needs a dump and a restore.

## Limits

- Umami's Postgres can be [backed up to S3 or R2](databases.md#a-database-you-have-already) once Vessel has its password. An Umami set up with an older Vessel also needs the field `database`.
- The SQLite file of the other five can be [backed up](databases.md#an-app-that-uses-sqlite) too, with the name of the app. An app set up with an older Vessel first needs the field `sqlite`.
- **Other files in their volumes are not in those backups:** n8n's encryption key (`config`), Forgejo's repositories, Vaultwarden's attachments and keys, plugins of Grafana. Without n8n's key the credentials in its database cannot be read. See [the runbook](deployment.md#restic-backups-and-restore-drill).
- Forgejo has no SSH, because Vessel publishes HTTP on loopback only.
- No email is set up. Add the app's own settings with `vessel vars set` and its passwords with `vessel secrets set`, then deploy again. See [Variables and secrets](deployment.md#variables-and-secrets).
- `scripts/e2e-apps.sh` deploys all six with real Docker on x86-64, twice each, and checks that they work and where they keep their data. It does not cover arm64 or Cloudflare.
