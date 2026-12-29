# Tasks, logs and terminals

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Run commands of an app on a schedule, before each deploy or by hand, follow its log, and open a shell in its container. All of it works in the [panel](panel.md), on the page of the app, and [from your computer](remote.md).

## Before each deploy

`release_command` in the [manifest](manifest.md) is for what has to happen before a new release starts, such as changing the tables of a database:

```json
{ "name": "web", "image": "ghcr.io/acme/web@sha256:…", "release_command": ["npm", "run", "migrate"] }
```

It runs once in a container of the new release. If it ends with an error, or takes more than 15 minutes, the deploy fails and the old release keeps running. The output is in the job of the deploy.

- The old release still runs at that moment, so a change has to work with it too: add a column first, and remove the old one with a later deploy.
- It does not run for a rollback. [Previews](previews.md) run it as well.

## On a schedule

```json
"tasks": [
  { "name": "cleanup", "schedule": "0 3 * * *", "command": ["npm", "run", "cleanup"] },
  { "name": "report", "schedule": "*/15 8-18 * * 1-5", "command": ["./report.sh"], "timeout": 600 }
]
```

The five fields are minute, hour, day of the month, month and weekday, as in cron, **in UTC**. `*`, lists `1,15`, ranges `8-18` and steps `*/15` work; names such as `MON` do not. After you change them, apply the manifest again, for example with `vessel up`. A new deploy is not needed for that.

- A task that still runs when its time comes again is not started twice.
- `timeout` is in seconds, an hour when it is left out and a day at most.
- What was missed while the server was off, up to a day, runs once when it is back.
- Up to three tasks of a server run at the same time. The others wait.
- A stopped app runs no tasks, and neither do previews.
- **Activity** lists every run with its output; of each task the last 20 scheduled ones are kept. When one fails, you get an [alert](monitoring.md).

## By hand

```sh
vessel run web cleanup              # a task, now
vessel run web -- npm run seed      # any command
vessel tasks web                    # what there is
```

The exit code is 1 when the command failed. It has no input, and its output comes at the end.

## How such a command runs

In a new container of the release that runs, with the same image, variables, secrets, volume, network and memory limit, but without the address of the app. The image's entrypoint stays, as with `command`. The container is removed afterwards, so keep results in the volume or a database. Values of secrets are replaced by `***` in the output.

## Follow the log

```sh
vessel logs web --follow
```

In the panel, press **Show the log**. New lines appear every second or two, and it goes on when a deploy replaces the container.

## Open a terminal

```sh
vessel terminal web
```

This is a shell inside the running container, `bash` if it is there and `sh` otherwise. What you change there is gone with the next deploy, except in the volume. Type `exit` to leave.

- An image without a shell, as many small ones are, has no terminal.
- The panel shows text only. For programs that draw the whole screen, such as `vim` or `top`, use the command line.
- On Windows, `vessel terminal` does not work yet; use the panel.
- When the connection breaks, the shell is ended after a minute, at the next request to the server.

## Who may do this

Running commands and opening terminals shows everything that the app knows, including its secrets. So it takes the role `administrator`, or `deployment_agent` outside of production; in the panel, production also asks for the name of the app. Every use is in the [audit log](daemon-rpc.md), with the first word of the command and not the rest. What is typed in a terminal is not recorded. Observers see that a task ran, but not what it wrote.
