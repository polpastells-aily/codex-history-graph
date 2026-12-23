# Release checklist

This repository is a single-plugin marketplace. The plugin lives in `plugins/codex-history-graph`. Runtime files belong there. Tests, previews and docs live at the repository root. No build step generates a marketplace folder.

## Verify the committed revision

Run from a committed Git checkout with Node.js 24+, Git and a Codex CLI that supports plugins.

```sh
node --test test/*.test.mjs
node scripts/verify-tree.mjs
node scripts/verify-install.mjs --swift
node scripts/verify-install.mjs --local
```

The tree check uses a temporary home, synthetic local turns and a real Codex app-server. It creates no account chats and sends no prompts.

The install script checks **HEAD**, creates a temporary bare origin and rewrites only its own example GitHub owner to that local mirror. Git transport is limited to local files. Both HOME and CODEX_HOME are temporary. It checks a fresh clone, plugin registration, installation, startup from the cache after moving the source, a demo branch, persistence across restarts, and the installed MCP service against an empty local account. It then stops the test listeners and removes the temporary plugin and marketplace. The macOS-only `--swift` flag compiles and verifies the helper without launching it. The `--local` flag checks local marketplace registration instead of the simulated remote.

The check cannot establish that a future GitHub URL is reachable, that a desktop client displays a particular button, or that an authenticated user's private threads are visible. Test those separately if needed. The GitHub Actions workflow runs unit and HTTP tests plus a macOS Swift type check. The full install check is a local maintainer task.

## Publish

1. Put the repository in its own GitHub project. Keep the hidden `.agents` and `.github` directories. Confirm the copyright notice in LICENSE and check the repository name in both READMEs and the installation guide.
2. Inspect `git ls-files` and release contents for secrets and personal paths. The poster and animation use only synthetic data. Regenerate them on macOS with `swift scripts/render-demo.swift`.
3. Confirm the plugin, package manifests, MCP versions, native version and changelog agree. Tag the verified commit. Publish the branch and tag to the intended GitHub project, then create a release from the tag.
4. Produce a source ZIP with the marketplace manifest at the expected location.

```sh
git archive --format=zip --prefix=codex-history-graph-0.5.1/ -o ../codex-history-graph-v0.5.1.zip v0.5.1
```

5. Try the published command with the actual repository owner in a separate profile. Make sure the user can open the graph and that the fallback skill works.
