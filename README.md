# Codex History Graph

[Installation](docs/installation.md) · [Controls](docs/usage.md) · [Privacy](docs/privacy.md) · [Changelog](CHANGELOG.md)

Find a past turn, fork the conversation there, and keep typing in Codex. History Graph puts a map of your local chats beside the native composer. Each node represents one question and its answer.

*The images and animation use a fictional notes app. They illustrate the workflow. The previews use Catppuccin Latte. The live graph uses English and follows the system appearance with Catppuccin Latte and Mocha.*

## Install

Use macOS, Git, Node.js **24+**, and a signed-in Codex desktop app and CLI with plugin support. The floating window also requires the Xcode Command Line Tools. No npm install is required.

Run these commands in Terminal.

```sh
codex plugin marketplace add guozheng-git/codex-history-graph
codex plugin add codex-history-graph@history-graph
```

For an extracted ZIP or this checkout, follow the [local installation steps](docs/installation.md#zip). Restart the desktop app. In a local chat, ask **“Use $history-graph to open the floating conversation graph.”**

**Try sample data first** from the root of an unzipped release or a Git checkout. Open the full local link printed by the first command. Keep it private. Use the second command when finished.

```sh
node plugins/codex-history-graph/launch.mjs --demo
node plugins/codex-history-graph/launch.mjs --demo --stop
```

## Branch without losing your place

Press **G** to see sessions grouped by working directory. Click a session to explore its turns. Right-click a completed turn and choose **Fork here** (Fork here). Ask the follow-up in the new Codex chat. The first new turn replaces the pending marker.

![Illustrated walkthrough of zooming out to all sessions, opening a chat, forking at the title index and asking about fuzzy matching](docs/images/walkthrough.gif)

| Action | Gesture |
| --- | --- |
| Show all sessions or return to a conversation | G |
| Zoom, pan, fit | Pinch or Ctrl-scroll, drag or scroll, double-click empty space |
| Open the containing chat | Click a turn |
| Find the original question | Right-click → Copy search excerpt, then ⌘F in the chat |
| Search projects, paths, chats and saved turn titles | ⌘K or Ctrl+K |
| Browse archived chats | Right-click empty space → Switch conversation |
| Manage labels, favorites and references | Right-click a turn |

Search a custom turn title from any graph or the overview. Selecting a match focuses that turn in the graph and opens its active conversation. Question and answer excerpts are searchable only in the current graph.

## Pin a turn

Right-click a turn and choose **Pin to top**. Pins stay at the top across chats, with up to three independently scrolling rows. Drag to reorder, hover to preview, or click to locate the turn and open its chat. Press **P** to hide or show the pins. No pins means no extra space. Pinning and favorites are independent.

## Conversation trees

Open any active branch to see the whole recognized tree. An empty fork is labeled **Awaiting follow-up** until its first new turn. If the desktop app does not confirm a switch, choose **Open branch** to reopen that chat. Right-click the canvas and select **Repair branch projects** to preview unassigned forks before confirming a project repair.

## Keep the graph in view

On macOS, while the History Graph service is running, an open graph follows newly detected forks. Detection checks the local conversation catalog every five seconds. Starting the plugin starts the service when Codex initializes its MCP connection. Opening History Graph also starts it.


Drag the edges to resize the floating window. It remembers its size and position. To follow branched conversations selected in Codex, right-click the History Graph menu bar icon, choose **Follow Codex conversations**, and grant macOS Accessibility access. History Graph uses the conversation ID when available or an exact, unique window-title match. Use the menu bar icon or **⌥⌘G** to toggle it while the helper is running and the shortcut is available.

![Illustration of a narrow floating conversation graph beside Codex](docs/images/floating.png)

## What changes and what stays local

- Click a node to open its conversation. Use Copy search excerpt to locate the exact message.
- Forking, renaming a conversation and archiving affect real Codex history. Labels, favorites and dotted references are local. References never merge model context.
- Choosing an older turn checks later file-change records and available file fingerprints. An unknown baseline stays unknown. The plugin never rolls files back.
- Scope is the local Codex account and host. The overview uses Codex project names, matching older sessions to the most specific project root and falling back to the working directory. The [privacy notes](docs/privacy.md) explain the listener, storage, scan limits and cleanup.

## Development

```sh
node --test test/*.test.mjs
node scripts/verify-tree.mjs
node scripts/verify-install.mjs
```

The installation check requires Git, the Codex CLI, a committed checkout and loopback access. It creates a disposable user profile and a local Git mirror. See [release verification](docs/releasing.md) for the macOS build and ZIP checks.

Independent community project. [MIT license](LICENSE).
