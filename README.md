# Easynews for Ether

Ether source plugin that searches Easynews and returns direct video streams for movies and TV episodes.

- **Plugin ID:** `community.easynews`
- **Current version:** `1.0.8`
- **Ether:** hosted plugin using Easynews 3.0 search

## Install

Install through Ether's Plugins → Marketplace when this plugin is listed in the Ether community catalogue. Configure your Easynews username and password in Ether; credentials are stored by Ether and are not part of this repository.

## Development

This plugin runs in Ether's hosted QuickJS runtime. It has no Node.js dependencies. Validate and package it with the Ether SDK/CLI:

```sh
ether plugin check .
ether plugin pack -o community.easynews-1.0.8.etherpkg .
```

See the [Ether plugin author guide](https://github.com/braedonsaunders/ether/blob/main/sdk/AGENTS.md) and [community catalogue submission instructions](https://github.com/braedonsaunders/ether-plugins#submit-a-plugin).

## License

MIT. See [LICENSE](LICENSE).
