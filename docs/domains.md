# Domains with Cloudflare

> **Vessel docs:** [Index](index.md) · [Architecture](architecture.md) · [CLI](cli.md) · [Manifests](manifest.md) · [Ready-made apps](apps.md) · [Databases](databases.md) · [Builds](builds.md) · [Previews](previews.md) · [Domains](domains.md) · [Alerts](monitoring.md) · [From your computer](remote.md) · [Tasks and logs](tasks.md) · [Compose files](compose.md) · [Daemon & RPC](daemon-rpc.md) · [Panel](panel.md) · [Deployment](deployment.md) · [Development](development.md) · [Troubleshooting](troubleshooting.md) · [Escape path](escape.md)

Connect a server to Cloudflare once, and from then on a domain is just a name you type. Vessel makes a tunnel for the server, runs `cloudflared` for it, and keeps the tunnel's rules and the DNS records in step with your apps. Cloudflare takes care of the certificates. **No port has to be open.**

Your domain has to be [active at Cloudflare](https://developers.cloudflare.com/fundamentals/manage-domains/add-site/); the free plan is enough.

## Connect a server

1. [Create a custom token](https://dash.cloudflare.com/profile/api-tokens) at Cloudflare with these permissions:

   | | | |
   |---|---|---|
   | Account | Cloudflare Tunnel | Edit |
   | Zone | Zone | Read |
   | Zone | DNS | Edit |
   | Account | Access: Apps and Policies | Edit, only for addresses with the exposure `access` |

   Under **Zone Resources**, choose only the domains that this server may use. Apps can get addresses in all of them.

2. In the [panel](panel.md), open **Servers**, press **Connect** under Cloudflare and paste the token. Or on the server:

   ```sh
   alias v='sudo -u vessel vessel --db /var/lib/vessel/vessel.db --state-dir /var/lib/vessel/state'
   v cloudflare connect --server hel-1 < token.txt
   ```

   The panel lists the domains of a connected server under **Domains** by itself.

That is all. A new app needs no Cloudflare ids in its [inventory](manifest.md#inventory-vessel-inventoryjson), and no `--provider`:

```json
{"name": "web", "port": 8080, "routes": [{"host": "shop.example.com", "exposure": "public"}]}
```

**Stay one level below your domain,** as in `shop.example.com`. Cloudflare's free certificate does not cover `api.shop.example.com`.

- You added a domain at Cloudflare later? Press **Look for new domains**, or run `v cloudflare connect < /dev/null`. This uses the stored token. The token has to reach the new domain.
- `v cloudflare status` says whether `cloudflared` is connected. If not, see `docker logs vessel-tunnel`.

## What Vessel does at Cloudflare

| When | What |
|---|---|
| you connect | makes a tunnel `vessel-NAME`, named after the server |
| an app gets an address | adds a rule to the tunnel, then a proxied DNS record |
| its port on the server changes | changes the rule. The address leads to the new port from then on, so nobody reaches the app until it was deployed again |
| the address or the app goes | removes the DNS record, then the rule |
| you disconnect | deletes the tunnel, if Vessel made it and nobody else has rules in it |

- **Other rules stay.** Vessel only changes rules of its own addresses, and never one that leads to another machine. If a name leads somewhere else already, `apply` stops with `conflict` and undoes its steps.
- Cloudflare only takes all rules of a tunnel at once. If you change rules in the dashboard in the very second in which Vessel does, one of the two changes can get lost.
- [Previews](previews.md) get a rule each. They need no wildcard rule.

## How it runs

`cloudflared` runs in the container `vessel-tunnel`, from the official image in a fixed version. It starts with Docker, runs as the user of the daemon without any rights, and shows its state only on `127.0.0.1:20240`. After an update of Vessel, connect once more to get a newer version: visitors are cut off for some seconds then. Otherwise connecting again changes nothing that runs.

The token is stored encrypted, like [every secret](deployment.md#variables-and-secrets), and never appears in an argument, a plan or a log. The key of the tunnel is a file in `STATE_DIR/tunnel` that only the daemon's user can read.

## A tunnel that you have already

- **Vessel makes a new one next to it.** Addresses from before stay with the old tunnel, and you go on looking after its rules. To move one, take it away from the app, apply, and add it again.
- To use a tunnel that is managed in Cloudflare's dashboard: `--tunnel ID`, or the field in the panel. Its rules stay. No other machine may run it: two machines on one tunnel get each other's visitors.
- A tunnel with its rules in a file on the server cannot be used this way. It works with [`--provider cloudflare`](deployment.md#cloudflare-edge-provider), as before.
- An inventory or a server in the panel that names another `tunnel_id` is refused for new addresses. Take the id out.

## Disconnect

```sh
v cloudflare disconnect
```

This is refused as long as an address needs the tunnel. The token stays valid until you delete it at Cloudflare.

## What we tested

`scripts/e2e-cloudflare.py` runs all of this in CI with real Docker and the real `cloudflared`, against a stand-in for Cloudflare's API that we wrote from its documentation. **It has not been tried with a real Cloudflare account yet.**
