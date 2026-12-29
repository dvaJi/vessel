# Compose files and private images

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Bring an app that has a Compose file, and run images that need a login.

## Start from a Compose file

In the panel: **New app**, then **A Compose file**. Paste the file and its `.env`. From [your computer](remote.md):

```sh
vessel up compose.yaml --env production --host shop.example.com --exposure public
```

The `.env` file beside it is read too. Add `--dry-run` to see the plan first.

| Flag | Meaning |
| --- | --- |
| `--project NAME` | the project; left out, it is the `name` in the file |
| `--server NAME` | the server that runs it; needed when there is more than one |
| `--host`, `--exposure public\|access` | an address, and who may open it. Without them nothing can be reached from outside |
| `--service NAME` | which service gets the address, when several publish a port |

Each service becomes an app of the project, in the order of `depends_on`. They reach each other by the name of the service, as in Compose. After that they are ordinary apps with releases, rollback and logs.

You can run the command again after a change of the file. What is the same stays as it is. A service that you took out of the file keeps running until you remove it.

### What happens to passwords

A variable whose name or value looks like a password, key or token becomes a [secret](deployment.md#variables-and-secrets): encrypted on the server and not in the manifest. So does every value that contains one, such as `postgres://shop:${DB_PASSWORD}@db/shop`. The panel lists them in the plan. Check that none is missing; a password in a variable with a plain name, such as `LOGIN=…`, is not recognized.

A secret that is there already is not replaced, because a database may have been set up with it. To change it: `vessel env secret web SESSION_SECRET`.

### Exact images

A tag can mean another image tomorrow. Vessel asks the registry which image it is now and deploys that one, so a rollback brings back the same. Run `vessel up` again to get what the tag means then.

### Databases

A service with the official image of PostgreSQL, MySQL or MongoDB, a volume and a version in its tag is treated like a [database of Vessel](databases.md), so it can be backed up.

### What is different

Vessel tells you before anything happens. It **refuses** a file with something that it would run differently:

- `build`: publish an image, or add the app [from its repository](builds.md)
- files and directories of your computer, such as `./conf:/etc/app`. Put them into the image
- more than one volume per service
- `privileged`, `network_mode`, `cap_add`, `devices`, Docker's own socket and the like
- `entrypoint`, `user`, `configs`, `secrets`, `extends`, `include`, and an `env_file` other than `.env`
- UDP ports and ranges of ports

It **leaves out and mentions** limits such as `ulimits`, `cpus` and `shm_size`, hardening such as `read_only` and `cap_drop`, and services with a `profile`. It leaves out silently what has no meaning here: `labels`, `logging`, `networks`, `container_name`, `restart` and `healthcheck`. All services are in one network.

Volumes start empty. Copy the data that you have yourself.

An app with an address counts as ready when its container stays up. Set a **Health check** under **Change** to wait for an answer.

## Private registries

In the panel: **Servers**, then **Private registries**. Or:

```sh
vessel registry add ghcr.io ann < token.txt
vessel registry list
vessel registry remove ghcr.io
```

Use `docker.io` for the Docker Hub. Best is a token that may only read: at GitHub a classic token with `read:packages`, at the Docker Hub and GitLab an access token.

- The login is tried at once. A wrong one is not kept.
- There is one per registry, for all apps of the server. Only administrators see and change them.
- The password is stored encrypted with the key of the server. While an image is downloaded, Docker needs it in a file. That file is in a directory that only Vessel can read, and is deleted right after.
- [Builds from a repository](builds.md) do not use these logins, so a `Dockerfile` cannot begin with a private image yet.
- Finding the exact image of a tag needs Docker's `buildx` plugin, which comes with Docker's own packages.
