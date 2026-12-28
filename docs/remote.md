# From your computer

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Log in to a server once, then deploy, look at logs and change variables from your own computer with short commands. It goes over SSH: there is no port to open and no password to make up.

## Let yourself in

On the server, give each person a name, a role and their public key:

```sh
sudo vessel access add ann --role administrator < ann.pub
```

`ann.pub` is the content of a file such as `~/.ssh/id_ed25519.pub` on Ann's computer. If the key is only there, send it along:

```sh
ssh you@server sudo vessel access add ann --role administrator < ~/.ssh/id_ed25519.pub
```

The [roles](daemon-rpc.md#roles-and-capabilities) are the ones of agents: `observer` can only look, `deployment_agent` cannot deploy to production.

This makes a user `vessel-u-ann` whose key can talk to Vessel and do nothing else: no shell, no terminal, no forwarding. `sudo vessel access list` shows who has access; `sudo vessel access remove ann` takes it away at once.

## Log in

You need `vessel` and `ssh` on your computer. On Linux, [install it](deployment.md#set-up-a-server) without running `vessel setup`. There are no ready binaries for macOS and Windows yet; [build it from source](development.md) there.

```sh
vessel login vessel-u-ann@shop.example.com
vessel ps
```

- The server gets the first part of its address as name, here `shop`. Choose another with `vessel login main vessel-u-ann@shop.example.com`.
- `ssh` uses your own keys and `~/.ssh/config`, so a `Host` from there works as well. For another port: `--port 2222`.
- With more servers, `vessel use main` changes the one that commands go to, and `--on main` does it for one command. `vessel logins` lists them; `vessel logout main` forgets one.
- What is saved, in `~/.config/vessel/logins.json`, is only where the servers are. `VESSEL_LOGINS` names another file.

## Commands

| Command | What it does |
|---|---|
| `vessel ps` | your apps, how the last deploy ended, what they use, and their addresses |
| `vessel up shop.json` | does what a [manifest](manifest.md) says: plans, applies, and deploys what changed. `--dry-run` only shows the plan. Takes a [Compose file](compose.md) as well |
| `vessel deploy web IMAGE` | deploys an image. Without one, the image that runs now, for example to bring new variables |
| `vessel build web` | [builds](builds.md) it from its repository and deploys it. `--commit`, `--no-cache` |
| `vessel rollback web` | back to the release before. `vessel rollback web 12` for a certain one from `vessel history web` |
| `vessel logs web` | the last lines that it wrote. `--lines 500` for more, `--follow` to [go on](tasks.md#follow-the-log) |
| `vessel run web -- npm run seed` | runs a [command or a task](tasks.md#by-hand) of the app. `vessel tasks web` lists its tasks |
| `vessel terminal web` | a [shell](tasks.md#open-a-terminal) in its container |
| `vessel restart web`, `stop`, `start` | |
| `vessel env web` | its variables, and the names of its secrets |
| `vessel env set web COLOR=red SIZE=2` | changes variables. `vessel env unset web COLOR` removes one |
| `vessel env secret web TOKEN < token.txt` | sets a [secret](deployment.md#variables-and-secrets) from standard input, so that it is not in your shell's history |
| `vessel remove web --yes` | removes the app and its addresses, and keeps its volume. `--delete-data` deletes that too, with its variables and secrets |
| `vessel usage`, `vessel jobs`, `vessel jobs 41`, `vessel whoami` | |

**Names:** `web` is enough while there is one. Otherwise write `shop/web`, `web@staging` or `shop/web@staging`, or use `--project` and `--env`. Vessel never guesses: it lists what you could mean.

**In scripts:** `--json` prints JSON. The exit code is `0` when it worked, `1` when a deploy or another job failed, and `2` when the command was refused or the server could not be reached.

## On the server itself

`vessel login` without an address uses the daemon of the machine that you are on. Your user needs a role for that:

```sh
sudo usermod -aG vessel "$USER"
sudo -u vessel vessel --db /var/lib/vessel/vessel.db principal add "$USER" --role administrator --uid "$(id -u)"
```

Sign in to the machine again, then run `vessel login`.

## Together with the other commands

`deploy`, `build`, `rollback`, `stop`, `start`, `remove`, `logs`, `history` and `usage` existed before, for a database on the same machine. They still do that with `--db` or `--server`, and as long as nobody logged in. The [CLI reference](cli.md) describes them.
