# Using the graph

[Home](../README.md) · [Installation](installation.md)

## First branch

1. **Open the graph** in a local conversation by asking Codex to use `$history-graph`. Press G to see projects, then click a chat.
2. **Find a turn** by hovering over the nodes. Right-click a completed turn and choose **Fork here**.
3. **Ask a follow-up in Codex**. The fork includes the chosen turn. It initially shares the existing nodes. A new node appears when the branch adds a turn.
4. **Compare paths**. Use G to return to the overview. The floating panel can follow navigation initiated from the graph. It does not infer focus from background chat activity.

![Illustrated example](images/walkthrough.gif)

## Controls

| Command | Result |
| --- | --- |
| P | Toggle pinned turns |
| G | Toggle the project overview |
| Scroll | Pan the graph vertically or horizontally |
| Pinch or Ctrl-scroll | Zoom the tree. Use G for the overview |
| Drag | Pan the graph |
| Double-click empty space or 0 | Fit the graph |
| + / − or ⌘+ / ⌘− | Zoom the graph |
| ↑ / ↓ and Enter | Move the selection and open it |
| ⌘K or right-click → Switch conversation | Search local chats and current turns |
| Esc | Close a menu or cancel a pending reference |
| ⌥⌘G | Toggle the macOS panel while registered |

Give the graph focus before using keyboard shortcuts. When the host handles a shortcut, use the right-click menu.

## Pins

- Right-click a turn and select **Pin to top**. Drag pins to reorder or choose **Move earlier / Move later**.
- Click to locate the turn and request its chat in Codex. **Go to turn** only focuses the graph.
- **Rename turn** updates the same local label in both places. **Unpin** keeps the favorite.
- **P** or the canvas menu toggles visibility. Adding a pin reveals the shelf. The graph saves pin order and visibility locally. Pins on archived conversations reappear when you restore the conversation.

## Node menu

- **Copy search excerpt** copies a phrase from the selected question. Click the original chat and search with ⌘F.
- **View file changes** shows later edits and fingerprint coverage. A warm-colored dot indicates a change. A muted dot indicates uncertainty. See [file checks](privacy.md#file-checks).
- **Favorite turn / Rename turn / Collapse descendants** organize the graph. Titles and favorites persist locally.
- **Link to another turn** creates a visual link. Cycles are rejected.
- **Rename conversation / Archive conversation / Restore conversation** update the real Codex conversation.

## macOS panel

Right-click the blank canvas and choose **Open floating window**. Move the panel by its title strip and resize by its edges. Use **Zoom window** in the panel or menu bar menu to maximize or restore it. Use the graph controls to zoom or fit the graph. Closing the window hides it. Use the menu bar icon to show it again. To exit the helper, choose **Quit floating window**. The graph service can continue running. When the panel is set to show only with Codex, it stays above Codex. Its menu offers **Always on top** (always on top), **Snap to nearby windows** (snap near accessible window edges) and **Show only when Codex is active** (show while Codex or the panel is active).

## Branches

- Related active chats share one tree. The highlighted path follows your selection. Zoom, pan and folds are kept per tree while the panel stays open. Press **0** to fit the entire tree.
- **Open branch** reopens the same ID. An accepted navigation request does not prove the desktop has switched chats. **Verify again** checks the saved fork without creating another.
- New forks use the parent project when available. If both chats share the same directory and it exactly matches a unique project root, that project can fill a missing assignment. Existing forks need explicit confirmation via **Repair branch projects** on the blank canvas. The preview expires in five minutes.

## Limits

The graph shows up to 4,000 turns per conversation. When a historical branch point is unknown, the path may appear separately.
