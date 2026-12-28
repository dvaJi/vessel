# Panel

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

`vessel panel run` serves a web page where people sign in and look after the apps of one or more servers. It is optional. The command line and agents work the same with or without it.

![An app in the panel: running containers, address, releases, variables and secrets](img/panel-app.png)

| Page | What you do there |
|---|---|
| Apps | see every app of every server, start a new one from an image, a [GitHub repository](builds.md), a [Compose file](compose.md) or a [template](apps.md) |
| An app | build, deploy, roll back, stop, start, restart, change variables and secrets, read its output, [change its address, ports, volume or repository](#change-an-app), [remove it](#stop-and-remove) |
| An app's previews | set up [previews](previews.md) of pull requests, allow a commit of a fork, remove one, change their variables and secrets |
| Databases | create a database, connect an app to it, set up a bucket, back up, schedule and [restore](databases.md), also apps that use SQLite. A database has the page of an app, so it is stopped and removed there |
| Activity | follow everything that ran: builds, deploys, restarts, removals, backups and restores |
| Servers | add and check servers, connect them to GitHub, and the domains for new apps |
| People | invite people, change what they may do, remove them |
| Log | who did what, per server and in the panel itself |

Containers under **Running now** are asked from Docker each time. This differs from [`vessel ui`](ui.md), which shows what Vessel recorded.

**Not in the panel:** what a [manifest](manifest.md) can say beyond the fields above, such as the command, replicas, or several addresses for one app.

## Start it

`sudo vessel setup` [does all of this](deployment.md#set-up-a-server) and prints the link for the first person. By hand:

The panel needs `ssh`, `ssh-keygen` and `curl`, and a user of its own. It does not need Docker or the control database. On a server that already runs the [daemon](daemon-rpc.md#host-wiring):

```sh
useradd --system --create-home --home-dir /var/lib/vessel-panel --shell /usr/sbin/nologin --groups vessel vessel-panel
runuser -u vessel -- vessel --db /var/lib/vessel/vessel.db principal add panel --role panel --uid "$(id -u vessel-panel)"

# the first person; prints a link
runuser -u vessel-panel -- vessel panel user add alice --role administrator --dir /var/lib/vessel-panel/data
```

Run them as root. `runuser` matters: a database file made by root would stop the daemon.

```ini
# /etc/systemd/system/vessel-panel.service
[Unit]
Description=Vessel panel
After=network-online.target vessel.service
Wants=network-online.target

[Service]
User=vessel-panel
UMask=0077
ExecStart=/usr/local/bin/vessel panel run --dir /var/lib/vessel-panel/data
Restart=on-failure
NoNewPrivileges=yes
ProtectSystem=strict
ReadWritePaths=/var/lib/vessel-panel

[Install]
WantedBy=multi-user.target
```

The panel listens on `127.0.0.1:7781` and has no option for another address. Reach it from your computer through SSH:

```sh
ssh -N -L 7781:127.0.0.1:7781 you@server
```

Then open the link that `user add` or `setup` printed and choose a password. Without `setup`, add **This machine** on the Servers page.

To use it without a tunnel, put [Cloudflare Access](#cloudflare-access) in front. The panel does not serve HTTPS itself.

## Who may do what

| Role | In the panel | May |
|---|---|---|
| `observer` | Viewer | look at apps, activity and variables; not at the output of apps |
| `deployment_agent` | Developer | also build, deploy, roll back, stop, start, restart, read output, change variables and secrets, connect databases, and back them up on a schedule or now, **except in production** |
| `administrator` | Administrator | everything, also production, new apps and databases, changing and removing them, buckets, restores, GitHub, servers and people |

Each server's daemon applies the role, not only the page. In production, a build, deploy, rollback, stop, start, restart or new database also needs its name typed in. A restore and a removal always do. The panel checks that; it protects against slips, not against an administrator.

**Variables are open to every role.** Put passwords in secrets.

### Links and passwords

- A new person gets a link that works once, within 24 hours. The panel stores only its hash. "New link" does the same for a forgotten password and ends that person's sessions.
- Without anybody left to do it: `vessel panel user reset NAME --dir …` on the machine.
- A session ends after 12 hours without use and after 7 days at the latest. A changed role or a removed person counts from the next request.
- After 10 wrong passwords for one name in 15 minutes, that name has to wait. After 200 in total, everybody does. **Somebody who can reach the page can lock a name out this way**; people who are signed in stay signed in.

## More servers

Each server keeps its own daemon, database and log. The panel reaches it over SSH with one key, which may do nothing but talk to that daemon. At most 4 requests wait for one server at a time, so a few silent servers do not hold up the others.

Choose **Add a server** on the Servers page. There are two ways:

### With its password

Give the address and the password of `root`, or of a user who may use `sudo`. The panel then installs Vessel on that server, and Docker if there is none, and shows the log. It takes a few minutes, most of them for Docker.

- The password is used to sign in for this and stored nowhere: not in the panel's database, a file or a log. The page forgets it when you close the dialog.
- The work goes on when the connection breaks or you close the page. Add the server again to see how far it is.
- It works on systems with systemd and apt or dnf. We tested it on Ubuntu 24.04.
- What is there already stays: Docker, apps, and a Vessel that `vessel setup` made. A Vessel that is too old has to be [updated](deployment.md) first.
- Afterwards the panel uses its own key. You can change the password, or turn passwords off for SSH.

### With a command

Many servers take only keys. Then sign in there as you usually do and paste the line that the panel shows:

```sh
curl -fsSL https://vesselops.dev/install.sh | sudo sh && sudo vessel setup --install --panel-key 'ssh-ed25519 AAAA…'
```

### What the server gets

The same services as with [`vessel setup`](deployment.md#set-up-a-server), but no panel. A user `vessel-remote` has the panel's key, bound so that it can talk to the daemon and do nothing else. The user cannot change that. To shut the panel out: `sudo userdel vessel-remote`.

### The server's key

The panel shows the server's key before it trusts it. Compare it with what the server says:

```sh
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

From then on only that key is accepted. The panel refuses a server where its own key opens a shell, because the `restrict,command=…` part is missing there.

Every server needs a Vessel version that knows the role `panel`. Older ones answer `unknown role 'panel'` and do nothing.

**Reach it through Cloudflare Access** uses `cloudflared access ssh` on the panel's machine, for servers without an open SSH port. We have not tested it against Cloudflare.

## Cloudflare Access

With this, people sign in at Cloudflare and need no password here:

1. Point a hostname of your tunnel at `http://127.0.0.1:7781`.
2. In Cloudflare Zero Trust, add a self-hosted application for that hostname with a policy for your people. Copy its **Application Audience (AUD) tag**.
3. Start the panel with the address, your team name and the tag:

   ```sh
   vessel panel run --dir /var/lib/vessel-panel/data --public-url https://panel.example.com --access-team your-team --access-aud AUD_TAG
   ```

4. Give each person the email address they have at Cloudflare: `vessel panel user add alice --role administrator --email alice@example.com`, or on the People page. They only open the address; they need no link.

The panel checks Cloudflare's signature on every request, so a second way into the same tunnel without Access leads nowhere. An address that belongs to nobody here is refused. Passwords do not work on the public address. They still work on `127.0.0.1`, for the day Cloudflare is down. The link that comes with a new person is for such a password, so it leads to `127.0.0.1`.

Without `--access-team`, `--public-url` puts the password page on the internet. We advise against it: Blood's `http` package is pre-alpha.

**Browsers may get `431`.** The panel's HTTP server takes at most 32 headers and 8 KiB of them per request, and Blood 0.0.23 has no setting for that. The next Blood version has one ([anomalyco/blood#314](https://github.com/anomalyco/blood/issues/314)). By our count Chrome through Access sends 28 to 29. Leave Cloudflare's "Add visitor location headers" off for this hostname, and keep other cookies away from it.

We tested the signature check with tokens we signed ourselves, not against a real Cloudflare account.

## What it means when something is stolen

| Stolen | Then |
|---|---|
| The panel's machine, its user or `data` | **Administrator on every server**, because the panel tells the daemons who is asking. Remove the user `vessel-remote` on every server and the role with it. |
| A person's session | What that person may do, until it ends. Remove the person or make a new link. |
| A backup of `panel.db` | Names, roles, addresses of servers, and password hashes (Argon2id). Not the SSH key, which is a file beside it. |

So run the panel where you would keep an SSH key for all servers. A daemon notes everything done through it as `panel/NAME`, but that name is what the panel said.

Back up the whole `data` directory. Without it, add the people and servers again; the servers and apps keep running.

## Change an app

**Change** is for administrators. It sets the address, ports, health check, memory limit, volume and, for an app from GitHub, the repository. You see the plan first. Then Vessel starts the present release again with it, or builds when the repository changed. A stopped app stays stopped and uses it with its next deploy.

- **Address:** the new DNS record is made first, then the old one goes, **before** the app starts again. Add the rule in `cloudflared` first, or nobody reaches the app meanwhile. If the old record cannot be removed, the change still counts and the panel says so; open **Change** again and apply it as it is to try once more. The old Access application stays.
- **Who may open it** cannot change for an address that exists. Give the app another address.
- **Without a [connection to Cloudflare](domains.md), `cloudflared` is yours:** a new address or port on the server needs a rule there, best before you press **Change**. Vessel shows which one.
- **Volume:** another name is another volume, which starts empty. The old one stays on the server; Vessel does not move data.
- **Databases:** only the memory limit. An app with several addresses keeps them; change those with a [manifest](manifest.md).
- A rollback brings the old port on the server back too, so `cloudflared` has to follow. It does not bring an old address back. It uses the present health check, also for an old release.
- A rollback also goes back to the volume of that release. Backups, restores and **Remove** always use the volume that the running release has.

## Stop and remove

**Stop** ends the containers of an app and keeps everything else. The app stays stopped, also when the server restarts, until somebody starts or deploys it. Meanwhile new commits are not built, and a database is not backed up. A deploy or rollback that fails leaves it stopped.

**Remove** is for administrators and cannot be undone.

| Goes | Stays |
|---|---|
| containers, releases, images that Vessel built | the volume, and the app's own variables and secrets, unless you tick **Also delete its data** |
| the DNS record of each address | an Access application and the rule in `cloudflared`: remove them at Cloudflare and on the server |
| the backup schedule of a database, and the [previews](previews.md) of an app | backups in your bucket, and jobs and events in the log |

- When the data stays, the app gets 30 seconds to shut down first, so that a database writes down what it has.
- What stays goes to the next app with the same server, project, environment and name. A database needs that: its files only open with its old password.
- A volume that another app of the project uses is never deleted.
- An app that used a removed database still has its address as a secret. Remove or replace it there.
- If a removal fails, the app stays in the list as `removing` and can do nothing else. **Remove again** finishes it.

## Restart has a gap

**Restart** stops the container and starts it again, so the app does not answer for a few seconds. To start fresh [without a gap](deployment.md#updates-without-a-gap), deploy the same image again.
