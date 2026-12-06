# Easynews for Ether

Ether source plugin that searches Easynews and returns direct video streams for movies and TV episodes.

- **Plugin ID:** `community.easynews`
- **Current version:** `1.0.12`
- **Ether:** hosted plugin using Easynews 3.0 search

## Install

You need an Easynews account.

1. Download `community.easynews-<version>.etherpkg` from this repository's GitHub Releases page.
2. In Ether's admin UI open Plugins → Add and upload the `.etherpkg` file. Review the permissions it asks for and confirm.
3. Open the plugin's settings and enter your Easynews username and password. Ether stores them; they are not part of this repository.
4. Press Test. It reports whether Easynews accepted the login and shows a sample search.

If Easynews rejects the login later, the plugin reports an attention status with that reason until a search or Test succeeds again.

If this plugin is listed in Ether's Plugins → Marketplace, you can install it from there instead.

## Development

This plugin runs in Ether's hosted QuickJS runtime. It has no Node.js dependencies. Validate and package it with the Ether SDK/CLI. `ether plugin pack` has no ignore list (it only skips `.git` and `node_modules`), so pack a staged copy without `tests/`, as the release workflow does:

```sh
stage=$(mktemp -d)
tar --exclude=.git --exclude=.github --exclude=node_modules --exclude=dist --exclude=tests -cf - . | tar -xf - -C "$stage"
ether plugin check "$stage"
ether plugin pack -o community.easynews-1.0.12.etherpkg "$stage"
```

### Tests

```sh
node tests/run.mjs
```

This needs Node 22.18 or newer, or an older Node 22 with `--experimental-strip-types` (the runner adds the flag by itself). The tests are offline: they replace Ether's host calls (`ether.http`, `ether.kv`, settings and secrets) with an in-memory fake and never contact Easynews. They run in Node, not in QuickJS, so they check the plugin's logic and not the host runtime. The runner fails when no test runs, which a plain `node --test` does not. CI runs the tests on every pull request and push, and a release is only published when they pass.

## Releases

GitHub Actions runs the tests, then checks and packs the plugin, on every pull request and every push to `main`. To release, bump `version` in `manifest.json` (and the version above) and merge that to `main`. The workflow then tags `v<version>` and publishes a GitHub release with `community.easynews-<version>.etherpkg` attached and notes generated from the merged pull requests. Pushes to `main` that keep an already released version publish nothing.

See the [Ether plugin author guide](https://github.com/braedonsaunders/ether/blob/main/sdk/AGENTS.md) and [community catalogue submission instructions](https://github.com/braedonsaunders/ether-plugins#submit-a-plugin).

## License

MIT. See [LICENSE](LICENSE).
