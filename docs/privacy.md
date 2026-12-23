# Privacy and storage

## What is read

While the macOS service runs, a fork watcher polls recent conversation metadata every five seconds and reads the parent ID of newly created conversations. An open graph can follow a detected fork.

History Graph uses the local Codex app-server to list chats for the current account and resolve project names from project IDs and root paths. Search uses these details and saved node titles without fetching every chat’s messages. It reads chat metadata to resolve missing fork parents and caches shortened turn summaries for the selected tree in memory. Project repair updates native project assignments only after confirmation. For file checks it reads the selected conversation's turn records, including tool events. The UI receives shortened questions and answer excerpts. It excludes private reasoning items. Demo mode uses a separate in-memory conversation fixture and its own metadata database.

Pins store ordered node IDs and a visibility preference. To show previews, the local service reads turn summaries from active chats with pins and caches the pinned excerpts in memory. Hiding the shelf skips these extra reads.

## Where data lives

| Platform | Default location |
| --- | --- |
| macOS | `~/Library/Application Support/Codex History Graph/` |
| Linux | `$XDG_DATA_HOME/codex-history-graph/` or `~/.local/share/codex-history-graph/` |
| Windows | `%LOCALAPPDATA%\Codex History Graph\` |

Only macOS supports the complete window integration. Set `CODEX_GRAPH_DATA` to an absolute private directory to override the default. Keep this directory outside checkouts and shared drives. The v0.3.0 developer copy used a project-local directory. This release does not import or erase it.

SQLite stores local turn titles, favorites, references, fork IDs, file paths, and fingerprints. The data directory can also contain logs, listener credentials, the last opened conversation ID, the panel executable, and the Swift build cache. macOS stores window preferences separately.

On macOS, the optional automatic-start service keeps the local server available after login and restarts it if it exits. Stop the server with `launch.mjs --stop` and remove automatic startup with `launch.mjs --remove-autostart`. The browser server listens only on 127.0.0.1. It stores its port and private token in the data directory so restored graph tabs can reconnect after a restart. Set `CODEX_GRAPH_PORT` to choose a port. The graph stores the token in browser storage and removes it from the address bar. Treat the complete URL, logs and data directory as private. No bundled analytics or external asset requests. Codex and its host still have their own network and data handling policies.

## File checks

Selecting an old turn or requesting a check compares later recorded changes and observed SHA-256 fingerprints. In Git it checks tracked files and non-ignored untracked files. In other directories it walks the working directory. A scan is limited to 4,000 files, 2 MiB each and 64 MiB total. It skips common build directories and symbolic links. Shell commands can change files without an explicit file event. The graph stores fingerprints and leaves workspace files intact. Without a completion-time baseline, an unchanged observation cannot prove historical consistency.

## Cleanup

Follow [the stop and uninstall steps](installation.md). Removing the plugin leaves its data directory in place. If you also want to erase local labels, favorites, references, fingerprints and caches, first check the configured location and back up anything you need, then move only that directory to the Trash. This does not undo real Codex forks, renames or archives.
