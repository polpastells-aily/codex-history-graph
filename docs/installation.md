# Installation

[Home](../README.md) · [Controls](usage.md)

## Requirements

```sh
git --version
node --version
codex --version
codex plugin add --help
```

Use Node.js 24+ and a recent Codex CLI. Sign in to the account whose local conversations you want to see. The macOS build was tested with Node 24.22.3 and Codex CLI 0.177.1. The native opener and floating window target macOS. Linux CI exercises the Node code only. Run `xcode-select -p` to check for the Command Line Tools. Install them with `xcode-select --install` if needed.

## GitHub

Keep `--ref v0.5.1` to install that release. Omit it to track the default branch.

```sh
codex plugin marketplace add guozheng-git/codex-history-graph --ref v0.5.1
codex plugin add codex-history-graph@history-graph
codex plugin list --marketplace history-graph --json
```

<a id="zip"></a>
## ZIP

Extract the entire archive, including the hidden `.agents` directory. Keep the extracted folder in a stable location. In Terminal, change to the directory containing this repository's README, then run the commands below. The working directory matters.

```sh
codex plugin marketplace add "$PWD"
codex plugin add codex-history-graph@history-graph
codex plugin list --marketplace history-graph --json
```

## First launch

Check that the plugin list shows `installed: true` and `enabled: true`. Restart the desktop app, open a local conversation, and ask it to use `$history-graph` to open the floating graph.

| Goal | Command |
| --- | --- |
| Sample data | `node plugins/codex-history-graph/launch.mjs --demo` |
| All sessions | `node plugins/codex-history-graph/launch.mjs --all` |
| Floating window | `node plugins/codex-history-graph/launch.mjs --float` |
| Specific chat | `node plugins/codex-history-graph/launch.mjs --thread=THREAD_ID` |

## Updating

Quit the floating helper and stop the service first. For a Git marketplace following the default branch, refresh it and install the updated plugin. For ZIP installations, replace the extracted source in the same location and run the install command again. A pinned tag stays pinned. To change tags, remove the old registration as shown below, then register the desired tag.

```sh
codex plugin marketplace upgrade history-graph
codex plugin add codex-history-graph@history-graph
```

## Stopping and uninstalling

Right-click the menu bar icon and choose **Quit floating window**. Ask the installed skill to stop both listeners before removal, or run the first two commands from a checkout. The third command removes the macOS automatic-start service. The last two commands remove the plugin and its marketplace. Local user data is retained. See [Privacy](privacy.md) for cleanup.

```sh
node plugins/codex-history-graph/launch.mjs --stop
node plugins/codex-history-graph/launch.mjs --demo --stop
node plugins/codex-history-graph/launch.mjs --remove-autostart
codex plugin remove codex-history-graph@history-graph
codex plugin marketplace remove history-graph
```

## Troubleshooting

- **No sessions** — Check the CLI account and local host. Archived conversations have a separate picker.
- **Command not found** — The process launching the plugin needs Node and Codex on PATH. Set `CODEX_BIN` to the CLI executable if needed.
- **Link expired** — Reopen from the skill to get a new authenticated URL.
- **No floating panel** — Check Swift and codesign on macOS. The first build may take a minute.
- **Restricted environments** — Local listeners, subprocesses and desktop integration depend on host permissions. Follow the host's prompts. The plugin leaves sandbox settings intact.

[Codex plugin packaging](https://developers.openai.com/plugins/build/plugins) · [Desktop-only plugins](https://developers.openai.com/plugins/deploy/desktop-only)
