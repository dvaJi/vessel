# MCP server for assistants

`vessel mcp` lets an assistant such as Claude Code look at your servers and deploy to them. It speaks the [Model Context Protocol](https://modelcontextprotocol.io) on standard input and output. The assistant's program starts it; there is no port and no extra service.

```sh
vessel mcp [--socket /run/vessel/daemon.sock] [--read-only]
```

It is a client of the [daemon socket](daemon-rpc.md), like `vessel rpc`, and never opens the database. The daemon sees the OS user who runs it and applies that user's role, so that user must be a registered principal. Every change lands in the audit trail under that name.

## Set it up

**Give the assistant its own OS user and role**, so that you can tell its changes from yours. `observer` can only look. `deployment_agent` can also plan, deploy, roll back and set variables, but not in production.

```sh
sudo useradd --create-home --groups vessel assistant
sudo vessel --db /var/lib/vessel/vessel.db principal add assistant --role deployment_agent --uid "$(id -u assistant)"
```

### From your computer, over SSH

Give the assistant an SSH key of its own, which can do nothing but start the MCP server. In `~assistant/.ssh/authorized_keys` on the server:

```text
command="/usr/local/bin/vessel mcp",no-port-forwarding,no-X11-forwarding,no-pty,no-user-rc ssh-ed25519 AAAA...
```

Then register it in Claude Code:

```sh
claude mcp add vessel -- ssh -T -o BatchMode=yes -i ~/.ssh/vessel-assistant assistant@host
```

Other clients take the same command in their settings file:

```json
{
  "mcpServers": {
    "vessel": {
      "command": "ssh",
      "args": ["-T", "-o", "BatchMode=yes", "-i", "/home/me/.ssh/vessel-assistant", "assistant@host"]
    }
  }
}
```

Connect once by hand first, so that the server's host key is known. Your computer can run Windows: only the server needs `vessel`. Each server has its own daemon, so add one entry per server.

### On the server itself

```sh
claude mcp add vessel -- vessel mcp --read-only
```

This runs with **your** role. `--read-only` leaves out everything that changes something, which is useful when you are an administrator.

## Tools

The list only has what the role may do. The daemon checks every call again.

| Tool | Does | Role |
|---|---|---|
| `whoami`, `status` | name and role; counts | everyone |
| `list_servers`, `list_placements`, `list_routes` | what runs where, and who can reach it | everyone |
| `list_jobs`, `get_job`, `workload_jobs` | deploys, rollbacks and restarts with their output | everyone |
| `release_history`, `list_settings` | releases; variables, and secrets without their value | everyone |
| `list_apps`, `app_manifest` | [ready-made apps](apps.md); builds a manifest, writes nothing | everyone |
| `create_plan` | compares a manifest with what runs | deployment_agent, edge_operator |
| `apply_plan` | sets up placements and routes | edge_operator |
| `deploy`, `rollback` | queue a job; `get_job` follows it | deployment_agent, production_ci |
| `set_variables`, `unset_settings` | change settings | deployment_agent |
| `list_audit_events` | who changed what | administrator |

Administrators may do everything. `deployment_agent` is limited to environments other than production; see [Roles](daemon-rpc.md#roles-and-capabilities).

## What protects you

- **No secret values.** No tool returns one, and `set_variables` refuses secrets, because their value would pass through the assistant. Set them yourself with `vessel secrets set`.
- **No silent production.** Tools that change a workload need the environment spelled out, although the CLI falls back to production.
- **No guessing.** Unknown arguments are refused, so a typo cannot turn into a default.
- **Hints for your client.** Each tool says if it only reads or can replace something. Clients use this to decide when to ask you. It is a hint, not a lock: the lock is the role.

**Job output is text from the software you deploy.** An assistant that reads it can be misled by it. The server tells the assistant to treat it as data, but only the role limits what can happen.

`workload_jobs` is the output of deploys, not the log of the running app. There is no tool yet for app logs, live container state or restarts: use the [panel](panel.md).

## Protocol

It supports revision `2026-07-28`, and `2025-11-25` back to `2024-11-05` for clients that start with `initialize`. Only tools are offered: no resources, prompts or subscriptions. Requests are answered one after another. A message can be up to 1 MiB, but what goes to the daemon has to fit in 64 KiB, which limits the manifest and inventory in `create_plan`.

Tried with the official TypeScript clients, `@modelcontextprotocol/sdk` 1.32 and `@modelcontextprotocol/client` 2.6. The server uses about 4 MB of memory while it runs.

| You see | Reason |
|---|---|
| `storage: cannot connect to daemon socket` | the daemon is not running, or the user is not in the group `vessel` |
| `forbidden: no principal for local uid` | the user is not registered: `vessel principal add` |
| a tool is missing | the role may not use it, or the server runs with `--read-only` |
| `vessel mcp requires Linux or macOS` | on Windows, use the SSH setup above |

---

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)
