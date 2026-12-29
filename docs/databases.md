# Databases and backups

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel creates PostgreSQL, MySQL, MongoDB and Valkey databases, backs them up to Amazon S3, Cloudflare R2 or another S3 service, and restores them. It does the same backups for [apps that use SQLite](#an-app-that-uses-sqlite). Everything here also works in the [panel](panel.md).

| Kind | `KIND` | Version | Address that an app gets |
|---|---|---|---|
| PostgreSQL | `postgres` | 18.7 | `postgresql://app:PASSWORD@NAME:5432/app` |
| MySQL | `mysql` | 8.4.13 | `mysql://app:PASSWORD@NAME:3306/app` |
| MongoDB | `mongodb` | 8.0.40 | `mongodb://app:PASSWORD@NAME:27017/app?authSource=admin` |
| Valkey, a free Redis | `valkey` | 9.1.5 | `redis://default:PASSWORD@NAME:6379/0` |

A database is an ordinary [workload](manifest.md#workload-fields) with one container, a volume and no public address. Only apps of the same project and environment reach it, by its name.

You need Docker and `age` on the server, which must be in the [inventory](manifest.md#inventory-vessel-inventoryjson). MongoDB on x86-64 needs a processor with AVX.

## Create one

Run every command on this page as the daemon's user, with its database and state directory:

```sh
alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'
```

**Without these options Vessel uses a separate database in the current directory.** The daemon and the panel would not see your databases, and a schedule stored there would never run.

```sh
AT="--server hel-1 --project shop --env production"
v db create postgres main-db $AT --memory 512m
v db connect main-db --to api $AT       # stores DATABASE_URL as a secret of `api`
v deploy api $AT --image ...            # the app gets it with its next deploy
```

- `db create` reads the inventory from `vessel-inventory.json` in the current directory; `--inventory PATH` names another file.
- The password is made on the server and stored as an encrypted [secret](deployment.md#variables-and-secrets). No command shows it.
- The first secret of a server creates a key. **Copy that key to another place**; `new_key` in the output says where it is.
- `--as NAME` stores the address under another name. `--replace` overwrites one that exists.
- A name may not contain `_`, because it is also a host name.
- If `db create` fails, run it again. It continues with the same password.

**The password stays.** A database reads it only at its first start, so Vessel refuses to change the stored one.

### Update

Deploy a newer image of the same series, for example PostgreSQL 18.7 to 18.8 or MySQL 8.4.13 to 8.4.14. The database is away for a moment. Vessel refuses another major version, another image, and a change between Alpine and Debian images, because the data would not fit. To move to a new major version, dump and load the data yourself.

### Stop or remove

`vessel stop db …` and `vessel remove db …`, or the buttons on its page in the panel. A stopped database is not backed up. Removing one keeps its volume and password unless you add `--delete-data`, and never touches the backups in your bucket. To get it back, create one with the same name, project and environment. See [Stop and remove](panel.md#stop-and-remove).

## An app that uses SQLite

SQLite is not a server but a file in the volume of an app, so there is nothing to create or connect. Name the file in the app's [manifest](manifest.md#workload-fields), as a path **in the volume**:

```json
{ "name": "notes", "image": "...", "port": 8080, "volume": "notes-data", "mount_path": "/data", "sqlite": "app.db" }
```

This is `/data/app.db` for the app. Plan and apply; a new deploy is not needed. From then on `backup schedule`, `backup run` and `restore` take the name of the app. New manifests of the [ready-made apps](apps.md) that use SQLite have the field already.

- **Only this file is backed up.** Uploads, keys and other files in the volume are not. See [the runbook](deployment.md#restic-backups-and-restore-drill) for them.
- One file for each app. It must have one replica.
- A backup copies the file with SQLite's own library while the app runs. An app in WAL mode keeps writing meanwhile; another one may wait for a moment.
- A restore **stops the app**, puts the file in place in one step and starts the app again. File owner and permissions stay. If the daemon dies meanwhile, its next start brings the app back. If you ran `vessel restore` in a terminal and that was killed, start the app's container yourself with `docker start`.
- The copy is made in a container with Python's official image, which the first backup downloads.

### libSQL and Turso

- **libSQL as a library, with a local file:** not tested. The field `sqlite` should work as long as the file stays readable for SQLite itself. libSQL's own additions, such as vector indexes, may not be.
- **Turso Database** (the rewrite in Rust) is a library too, so there is no server to run. Not tested, and its experimental features can write files that SQLite cannot read.
- **libSQL server** (`sqld`) is not a kind of database here. You can run its image as an ordinary app, without backups by Vessel. **Do not point `sqlite` at its data directory:** it keeps more than one file there.

## Set up a bucket

Create a bucket and a key that may read, write and delete objects in it. Use **a separate bucket and key for each server**: whoever controls a server can also delete what its key can delete.

```sh
# Cloudflare R2
v backup target add r2 --server hel-1 --account ACCOUNT_ID --bucket shop-backups --access-key KEY_ID < secret-key.txt
# Amazon S3
v backup target add s3 --server hel-1 --region eu-central-1 --bucket shop-backups --access-key KEY_ID < secret-key.txt
# any other S3 service
v backup target add minio --server hel-1 --endpoint https://s3.example.com --bucket shop-backups --access-key KEY_ID < secret-key.txt
```

The secret key comes from standard input. Vessel tries the bucket at once and says what is wrong. To correct something, run the command again with the same name.

**The output has a `password`. Keep it somewhere other than this server.** The backups are encrypted with it, and it is shown only once: by the first `backup target add`, **even if connecting failed**. A retry does not show it again. Without it nobody can read the backups when the server is lost.

If you missed it and have no backups there yet, remove the target (`v backup target remove r2 --server hel-1`) and add it again with another `--path`.

Backups are made with [Restic](https://restic.net), which runs in a container. They are encrypted before they leave the server, and only what changed is uploaded. They go to `vessel/SERVER` in the bucket; `--path` changes that.

## Back up

```sh
v backup schedule main-db $AT --every daily --at 3
v backup run main-db $AT                # one now
v backup list --server hel-1
```

| `--every` | When, in UTC |
|---|---|
| `6h` | every 6 hours, counted from `--at` |
| `daily` | at the hour `--at` (default 3) |
| `weekly` | the same, on `--weekday` (0 is Sunday) |
| `off` | ends the schedule; the backups stay |

The [daemon](daemon-rpc.md) has to run for schedules, with the same `--db` that the schedule was stored in. A backup that was missed while it was down is made up for once.

| Backup | Kept |
|---|---|
| scheduled | 7 daily, 4 weekly and 6 monthly; change it with `--keep DAILY,WEEKLY,MONTHLY`. `6h` also keeps everything of the last day |
| manual | until you delete it with Restic |
| made before a restore | 14 days |

A dump is first written to the server's disk, so there has to be room for it. A failed backup shows up as a failed job in the panel and in `v logs main-db --server hel-1 --project shop`. A scheduled backup that cannot even start, for example because its bucket is not connected, leaves no job, only a failed `backup` entry in the audit log (**Log** in the panel, or `v audit list`). Vessel does not send a message about either, so look at `v backup list` from time to time.

**Not in these backups:** volumes of other apps, the other files of an app that uses SQLite, and Vessel's own database and key. Use the [runbook](deployment.md#restic-backups-and-restore-drill) for them.

## Restore

```sh
v restore BACKUP_ID --into main-db $AT
```

**This replaces what the database holds now.** An app that uses SQLite is stopped and started for you. For the others, stop the apps that write to it, or accept that they fail for a moment. Any database of the same kind can take the backup, so you can try it in a new one first.

1. Vessel backs up the present data. `--no-safety-backup` skips this, for a database that is too broken for it.
2. It downloads the backup. If that fails, nothing has changed.
3. It loads the backup.

| Kind | If loading stops half way |
|---|---|
| PostgreSQL, Valkey | the old data stays or comes back |
| SQLite | the app starts again with all of the old data or all of the backup, never a mix |
| MySQL, MongoDB | the data is incomplete and the app is marked `interrupted`. The error names the backup from step 1; restore that one, or repeat |

For PostgreSQL, everything belongs to the database's own user afterwards. Rights of additional users have to be granted again.

### On a new server

1. Create a database of the same kind there. For SQLite, deploy the app.
2. Add the bucket with the **old server's path and password**: `--path vessel/OLD_SERVER`, and the password as the second line of standard input. The old backups appear in the list.
3. Restore. Connect the app and deploy it; one that uses SQLite is ready.

```sh
printf '%s\n%s\n' "$SECRET_KEY" "$PASSWORD" | v backup target add old --server hel-2 --path vessel/hel-1 --account ACCOUNT_ID --bucket shop-backups --access-key KEY_ID
```

Try this once before you need it.

## A database you have already

Add `"database": "postgres"` (or `mysql`, `mongodb`, `valkey`) to its workload in the manifest, then plan and apply. It needs a volume, one replica, no routes and an image with a version in its tag.

Vessel also needs the password. If it is a file in `/etc/vessel/secrets`, store the same value once:

```sh
v secrets set POSTGRES_PASSWORD $AT --workload umami-db < /etc/vessel/secrets/umami/production/POSTGRES_PASSWORD
```

Umami's own Postgres works this way. New `umami` manifests have the field already.

## Who may do what

| | `observer` | `deployment_agent`, not in production | `administrator` |
|---|---|---|---|
| See databases, buckets, schedules and backups | yes | yes | yes |
| Connect an app, back up now, change a schedule | no | yes | yes |
| Create a database, set up a bucket, restore | no | no | yes |

`production_ci` and `edge_operator` see the same as `observer`.

## Limits

- No deletion of databases from Vessel, no going back to a point in time between two backups, no replicas.
- No upgrade to another major version.
- Databases have no address outside the server's Docker network.
- `scripts/e2e-databases.py` checks SQLite on every pull request, and all kinds every night, with real databases, Restic and rclone's S3 server on x86-64: restores that are killed half way, thinning out, and reading the backups from a second installation. It has not been run against Amazon S3 or R2 themselves, or on arm64.
