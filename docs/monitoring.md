# Use and alerts

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Vessel measures the server and every app once a minute, and can send a message when something is wrong. There is nothing to install.

## Get told about problems

In the [panel](panel.md), open **Servers** and press **Add a channel** under Alerts. Or on the server:

```sh
alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'
v alerts set team --kind discord < address.txt
v alerts test team
```

| `--kind` | What to give |
|---|---|
| `discord` | the URL of a webhook: channel settings, Integrations, Webhooks |
| `slack` | the URL of an incoming webhook |
| `telegram` | the token from BotFather, and `--chat ID`. The bot has to be in that chat |
| `ntfy` | the URL of a topic, such as `https://ntfy.sh/a-long-secret-topic` |
| `webhook` | any address. It gets `{"event", "server", "title", "text", "at"}` as JSON; `event` is `problem`, `solved`, `failed` or `test` |

The address has to begin with `https://`, or with `http://127.0.0.1:` for something on the server itself. It is stored encrypted, like [every secret](deployment.md#variables-and-secrets), because whoever has it can write to your channel. There is no email.

## What you get a message for

| Problem | When |
|---|---|
| An app does not run properly | it is gone, restarts again and again, or its health check fails, twice in a row, so after one to two minutes |
| A job failed | a deploy, rollback, build, backup or restore, whoever started it |
| The disk is full | 90% or more, of the fullest of `/`, Docker's and Vessel's |
| The memory is full | 95% or more |
| Docker does not answer | |
| `cloudflared` is not connected | only on a server that is [connected to Cloudflare](domains.md) |

- There is one message when a problem begins and one when it is over, not one every minute.
- An app that somebody stopped or removed is no problem. [Previews](previews.md) are never reported.
- If the chat service does not answer, the message waits and is tried again every minute, for a day.

**A server that is off cannot tell you so.** For that you need something outside of it that looks at one of your addresses.

## See what is used

The panel shows processor and memory of every app on **Apps**, and the last day as a chart on the page of an app and on **Servers**. On the command line, `v usage` prints the newest numbers and what is wrong right now.

- Processor is in cores: `0.50` is half of one core. The charts show the highest number of every five minutes.
- Memory of an app is what Docker reports for it, without the file cache.
- Vessel keeps one day. For more, run [Grafana](apps.md) or another monitoring tool.
