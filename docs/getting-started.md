# Getting started

[Online demo](https://leido.pabsalme.com/demo/?lang=en) · [Download](https://leido.pabsalme.com/?lang=en#install) · [Español](inicio.md)

The website is a sample. To track your own books, run Leído on a computer you control. Sign in only on Amazon. Leído uses private interfaces. Review Amazon’s terms before connecting. The integration has been tried with one real Amazon.es account. Other stores are experimental.

## 1. Run Leído

### Portable download

[Choose a download](https://leido.pabsalme.com/?lang=en#install) and extract the **whole folder**. Each archive includes Node.js and the application. Open the launcher and keep its window open.

| System | Architecture | Launcher | Default data location |
| --- | --- | --- | --- |
| macOS | Apple silicon for M-series chips, Intel for earlier Macs | `Leido.command` | `~/Library/Application Support/Leido` |
| Windows | x64 for most PCs, ARM64 on Windows on Arm | `Leido.cmd` | `%LOCALAPPDATA%\Leido` |
| Linux with glibc | x64 on Intel or AMD, ARM64 on 64-bit ARM | `./Leido.sh` | `$XDG_DATA_HOME/leido` or `~/.local/share/leido` |

These beta launchers are unsigned. If your system blocks a launcher, keep system protections enabled and use the source instructions below. To check a download, compare its hash with `SHA256SUMS` from the [release](https://github.com/pablosalme/leido-app/releases/tag/v0.1.0-beta.2). Use `shasum -a 256 <file>` on macOS, `Get-FileHash <file>` in PowerShell or `sha256sum <file>` on Linux.

Press **Ctrl+C** to stop. Open the same launcher again to resume. To upgrade, stop the old copy, back up your data privately and open the new release. Your profile lives outside the extracted folder. Leído does not install a background service.

### From source

Install [Node.js](https://nodejs.org/) 24 or newer. In a private directory, use Git to check out the beta.

```sh
git clone --branch v0.1.0-beta.2 --depth 1 https://github.com/pablosalme/leido-app.git
cd leido-app
npm start
```

The source version stores data in `./data` by default. To explore five sample books without signing in, run `npm run demo` instead of `npm start`. This opens a local demo in memory. It ignores the configured data directory and sharing settings. Nothing is written to your profile.

### Docker

Use the Git checkout above and run `docker compose up` instead of `npm start`. Use a recent Docker Compose v2 with support for optional environment files. The default mapping is `127.0.0.1:8787:8787`. Keep the named volume `leido-data` to preserve the database between upgrades. To run in the background, use `docker compose up -d` and read the private link with `docker compose logs leido`.

You can also [download a prebuilt image](https://github.com/pablosalme/leido-app/releases/tag/v0.1.0-beta.2). Pick AMD64 for Intel or AMD, or ARM64 for 64-bit ARM. Check the hash and load only the matching image. For example, on an AMD64 host run

```sh
docker load -i leido-0.1.0-beta.2-docker-amd64.tar.gz
docker run --name leido --restart unless-stopped -p 127.0.0.1:8787:8787 -v leido-data:/data leido:0.1.0-beta.2
```

Use a dedicated Docker network with trusted workloads. The server listens inside the container so Docker can forward the host’s loopback port. Binding Docker’s host port to all interfaces can expose your local service. When changing ports, use the same internal and external port and set `LEIDO_PORT` accordingly.

On a remote host, use `ssh -N -L 8787:127.0.0.1:8787 user@host` and open the localhost setup URL on your own computer. Keep the port private. With Compose you can also stop the service, run `docker compose run --rm leido login`, and start the service again. The terminal prompts for the return address. Avoid putting it in your shell history.

## 2. Connect Kindle

1. Open the private link printed by Leído if it did not open automatically. It starts with `http://localhost:8787/setup#code=`. The code changes on restart.
2. Select the store where you buy Kindle books. Your browser supplies the time zone.
3. Sign in on Amazon and complete any verification there. Leído never asks for your password or Amazon verification code.
4. You might reach a page that says it cannot be found. Copy the full address from your browser’s address bar and paste it into your own local Leído setup. The return address contains a temporary authorization. Keep it private.
5. Open your reading dashboard. The initial scan may take a few minutes. The first observation records where you are. Later synced changes build the history.

While Leído runs it checks progress about every ten minutes, more often during active reading. The computer must be awake and your Kindle must sync. When you start again after a break, a jump in position cannot tell Leído how many separate sessions you had. [See how estimates work](how-it-works.md).

## 3. Check what works

Run the following commands in the application folder. Use the same launcher and profile you used to connect.

| Installation | Example command |
| --- | --- |
| macOS | `./Leido.command probe` |
| PowerShell | `.\Leido.cmd probe` |
| Linux | `./Leido.sh probe` |
| Source | `node src/cli.ts probe` |
| Running Compose service | `docker compose exec leido node src/cli.ts probe` |

Replace `probe` with any command below. The probe checks which interfaces respond and prints counts or availability. It does contact Amazon.

- **Verification requested** pauses automatic sync, including across restarts. Complete the check on Amazon. In private mode, enter the separate Leído retry code shown in your terminal into the local dashboard. You can also run `poll` to try once. A successful poll resumes automatic updates. Never paste an Amazon code into this field.
- **Rate limit** means Amazon has asked Leído to wait. It respects the requested delay, with an hour as the fallback. A manual poll also waits.
- **Sign-in required** means you should reopen the local setup link. Restart Leído to generate a fresh one.
- **No books** can mean the wrong Amazon store or account, a disabled sync setting, a USB-only file, or that the first scan is still running. Check the latest sync time and run `probe` once if needed.
- **Port already in use** usually means another copy is running. Stop it or set another `LEIDO_PORT`.

[Report a problem](https://github.com/pablosalme/leido-app/issues) with your OS, version and store. Do not include real reading data, credentials, codes, URLs from sign-in, container logs or database files.

## 4. Import your history

For previous sessions, request your Kindle data from Amazon’s data export service. Unzip the export and run `import "path to the export folder"` using the command style above. Only import data from this same account. Existing sessions are skipped on repeat imports. In Docker, mount the export read-only and use its path inside the container. Amazon may have earlier records that cannot be reconstructed from current positions.

## Disconnect or change account

1. Stop the tracker. In the same profile, run `logout` to remove local credentials and cancel pending sign-in. Saved reading history becomes unavailable through the app.
2. To revoke the device at Amazon, remove the device named `leido` (or your chosen name) under *Manage Your Content and Devices*. This is a separate step.
3. For another account, choose an empty `LEIDO_DATA_DIR` or a different Docker volume. Use a separate profile per reader.
4. To permanently erase the retained local history, first stop every client using the database, run `logout`, then `delete-history --confirm`. Backups, shared copies and Amazon’s own data are unaffected.

With Compose, use `docker compose stop`, then `docker compose run --rm leido logout`. For intentional deletion only, run `docker compose run --rm leido delete-history --confirm` while the service is stopped. For a container started with `docker run`, stop it and run a one-off container with the **same volume** and command, for example `docker run --rm -v leido-data:/data leido:0.1.0-beta.2 logout`.

A known history cannot be attached to a different or unidentified reader. If an older history has no reader identifier, confirm ownership in local setup or use `login --reuse-history` only if you know it belongs to that account. A failed account switch may have left an extra device in Amazon. Remove that device manually.

## Sharing a snapshot

Choose **Share your reading** in the dashboard. The [demo](https://leido.pabsalme.com/demo/?lang=en#share) lets you try the controls with five sample books. On X, download the PNG and attach it yourself. For GitHub or a static website, save the PNG next to your README or HTML file and paste the generated Markdown or HTML. Replace the image to update it.

Downloads are rendered in your browser. Review the visible titles and activity on the card before posting it. No public server is needed to share a still image.

## Optional public sharing

A saved SVG image can be shared without enabling access to your server. To publish live reading data, review [security](../SECURITY.md), hide any private books, and explicitly set `LEIDO_PUBLIC=1`. This makes all remaining reading content accessible to anyone who can reach the server, including personal documents, titles, progress, activity and times. The REST API does not require a key.

Use HTTPS through a proxy or tunnel. Preserve forwarding headers, keep setup and administration local, and block `/setup`, `/api/setup/*` and `/api/admin/*` at the proxy. The native public server listens on all IPv4 interfaces. Restrict its network access. Compose keeps the host port on loopback. Restart after changing settings. Use your own address in [widgets and cards](embedding.md) and [MCP tools](mcp.md).

## Command reference

| Command | Purpose |
| --- | --- |
| `serve` or no argument | Run the dashboard, setup, enabled API endpoints and tracker |
| `demo` | Run an isolated in-memory sample dashboard |
| `login` | Connect interactively in the terminal |
| `probe` | Check available Amazon interfaces |
| `poll` | Explicitly retry or check for progress once |
| `import <path>` | Import Kindle reading sessions |
| `calibrate <title> <percent>` | Set a known progress point for a personal document |
| `mcp` | Local stdio server for a connected account |
| `logout` | Disconnect locally and retain history privately |
| `delete-history --confirm` | Permanently remove local reading records after logout |
