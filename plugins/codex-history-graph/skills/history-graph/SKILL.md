---
name: history-graph
description: Open the local Codex conversation graph in its floating macOS window. Use for History Graph, conversation graph, session overview, and graph navigation requests.
---

Run `node <plugin-root>/launch.mjs --float` using the plugin root two directories above this file. Node.js 24+, a signed-in Codex CLI, and the Swift command-line tools are required. The launcher reads CODEX_THREAD_ID. Use `--thread=<thread-id>` for a requested conversation or `--all` for the project overview. Use `--demo` on its own for explicitly requested browser samples.

Resize the floating window by dragging its edges. Use the menu bar icon or ⌥⌘G to toggle visibility. Choose Follow Codex conversations in the menu bar menu and grant macOS Accessibility access to follow identifiable conversations with branches.

G toggles the session overview. Click a project to fold it, a session to expand its turns, or a turn to open its native chat.

Right-click a turn and choose Pin to top to pin it independently of favorites. Pins appear across active sessions in up to three rows. Press P to toggle them. Drag to reorder and use Go to turn to focus a turn in the graph without opening the native chat.

Related active chats share a tree. The Awaiting follow-up marker reopens a fork without new turns. Use Open branch if navigation is uncertain. Right-click empty space for Repair branch projects, preview the changes and confirm with the user before applying them.

Right-click a completed turn to fork at that exact boundary, then type in Codex. Clicking a turn only opens the containing conversation. Use Copy search excerpt and search in the native chat for the exact text. A file check on old turns never restores files and may report an unknown baseline. Never create branches, change history, or send prompts merely to open the graph.

When the user asks to stop or uninstall, run `node <plugin-root>/launch.mjs --stop` and `node <plugin-root>/launch.mjs --demo --stop` and `node <plugin-root>/launch.mjs --remove-autostart` before removing the plugin. The menu bar helper has a separate Quit floating window command. Keep user data unless the user explicitly requests deletion.
