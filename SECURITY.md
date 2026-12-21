# Security and privacy

## Reporting a problem

[Report a vulnerability privately](https://github.com/pablosalme/leido-app/security/advisories/new). Include the version, platform, expected behaviour and a reproduction with synthetic data. Never attach credentials, sign-in or setup URLs, codes, your SQLite database, real Amazon responses or reading exports.

## What the public website contains

The website and demo at leido.pabsalme.com are static. They have no Amazon account connection, upload, reading API, administration or database. They use sample books and local assets. The web host handles requests for the site, and GitHub handles downloads. Connect your Kindle only in a local installation you control.

## Running Leído

- **Access** is local by default. Local applications and other users of that computer can reach the dashboard. Use an account and machine you trust. Keep the default Docker mapping to `127.0.0.1` and use a dedicated network. Do not publish a private container on all interfaces.
- **Setup** requires a random code from the terminal. Each start generates a new one. Setup closes after sign-in and locks after ten wrong codes until restart. Keep the entire setup link, return address, terminal and container logs private. Enter your Amazon password and verification codes only on Amazon.
- **Device credentials** live in the SQLite database alongside the reading history. The data folder is not encrypted by Leído. Use private storage and protect backups, database sidecars and any exported files. The app requests owner-only permissions on supported filesystems. Anyone with a copy of the credentials may be able to access the account as that device.
- **External services** include Amazon for sign-in, library data, positions and covers. `LEIDO_COVER_LOOKUP=on` additionally sends book titles and author information to Open Library to look for missing artwork. It is off by default.
- **Public sharing** is opt-in. `LEIDO_PUBLIC=1` exposes the dashboard, books, documents, progress, activity, API, covers, cards, widget and enabled open MCP tools to anyone who can reach the server. It is a publishing switch. Neither the admin token nor the MCP token protects the reading API.
- **Administration** stays local and requires `LEIDO_ADMIN_TOKEN`. Browser setup and the private retry action also require local requests and their own codes. Do not forward setup or admin routes through a proxy. Use HTTPS for any published content and preserve forwarding headers. Keep the internal Docker flag confined to Docker.
- **MCP** is read-only. Adding an allowed browser origin trusts that website with your data. A token can restrict HTTP MCP access. Disable the endpoint with `LEIDO_MCP=off` if you do not need it. An assistant can pass data to its own provider.
- **Hidden books** are filtered from reading outputs. Previously downloaded files, caches, screenshots, exports and others’ copies can persist.

## Disconnecting and recovery

Stop the tracker and run the [logout command](docs/getting-started.md#disconnect-or-change-account) for the correct data folder. This removes local credentials and cancels pending registration. It retains history but stops serving it. To revoke access at Amazon, remove the registered device (normally named `leido`) in your Amazon device settings. Do this promptly if credentials may have leaked. Replace any exposed admin or MCP tokens and review copies of the database.

Use a separate data folder for each account. Leído stores a fingerprint of a stable Amazon customer identifier when available. It refuses to attach a different reader to known history. When ownership cannot be checked, only approve reuse if the entire saved history is yours. A rejected registration may still have created a device at Amazon. Remove that device there.

To erase the retained local history, first stop Leído and other clients, run `logout`, then `delete-history --confirm` in the same profile. This removes local reading records. It cannot revoke devices, remove backups or guarantee physical erasure from the storage medium.
