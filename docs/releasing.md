# Release checklist

Build from a clean checkout of the public, reviewed revision. Keep all personal libraries, exports, credentials, environment files and mockups outside the checkout. Use a public contributor email. Check the staged file list, history and release files for secrets before publication.

## Test

Use Node.js 24 or newer. CI exercises Node.js 24 and 26, the three desktop launchers and Docker Compose. The tests use synthetic accounts and temporary data directories.

```sh
npm ci --ignore-scripts
npm run typecheck
npm test
node scripts/smoke.ts
npm run build:site
npm run check:site
```

Update the version in the package manifest, lockfile, Dockerfile, pinned install commands, checksums and release notes together. Keep the sample date and its five covers consistent across the demo, cards and social preview. The landing page uses local Newsreader and Inter variable fonts distributed under the OFL in `site/fonts`.

## Portable downloads

Run on macOS or Linux with curl, tar, zip and unzip available.

```sh
npm run package:local
```

The packer targets x64 and arm64 for macOS, Windows and Linux. It fetches official runtimes from nodejs.org and verifies the archives against `release/node-checksums.txt`. Review upstream checksums and signatures when updating Node. The packer includes Node’s license, app source, launchers, documentation and local artwork. It excludes the working database. Set `LEIDO_PACK_CACHE` to reuse verified downloads.

For one target use, for example, `npm run package:local -- macos-arm64`. Extract the download and run `node scripts/smoke.ts /path/to/Leido` on its target platform. Test a fresh launch, the in-memory demo and an update in a temporary profile. Do not instruct users to disable operating-system safeguards.

## Container images

Check the Docker base digest and use a builder that supports both platforms. On an isolated test machine with Docker Buildx, load and save one platform at a time. Use a shell with pipeline error checking.

```bash
set -euo pipefail
version=$(node -p "require('./package.json').version")
mkdir -p dist-release
for arch in arm64 amd64; do
  docker buildx build --platform "linux/$arch" --load -t "leido:$version" .
  docker image save --platform "linux/$arch" "leido:$version" | gzip -n > "dist-release/leido-$version-docker-$arch.tar.gz"
done
```

Verify both files with `docker load` on a clean test host. Confirm the image architecture, the non-root user, loopback-only host publishing, setup and health route. Recreate a Compose container with the original named volume and verify persistence.

## Release and website

Use a fresh output directory with exactly six desktop archives and two container archives. Produce a checksum file from that directory and verify each entry.

```sh
cd dist-release
shasum -a 256 leido-*.zip leido-*.tar.gz > SHA256SUMS
shasum -a 256 -c SHA256SUMS
```

Tag the tested revision with `v` followed by the package version. Publish the eight archives and `SHA256SUMS` in a GitHub prerelease. Verify the nine download links without authentication.

The site build calls the actual tracker with sample data in memory on an ephemeral loopback port. Its output uses no live API. Only deploy the generated `dist-site` directory. Run the file and link checks before a dry run with `wrangler deploy --dry-run`. The project’s `wrangler.jsonc` declares its custom domain. Use the correct account and domain before `wrangler deploy`.

Verify both languages, mobile and desktop sizes, the widget controls, all gallery cards, the social preview, security headers and a real 404. On the public domain `/setup`, `/api/dashboard`, `/mcp`, `/.env` and `/data/leido.db` must not exist. Keep the last working static deployment available for rollback.
