# Rive MCP Server

stdio MCP server for **Rive** `.riv` files and legacy **Flare** `.flr` JSON exports. Agents use it to discover assets in a repo, read artboard structure (animations, state machines, inputs where present), compare two files, or pull JSON for a single artboard—without opening the Rive editor. `.flr` inspection is metadata-only (no WASM playback timing).

## Quick setup

```sh
npx -y rive-vscode-mcp-server
```

In a TTY, setup asks which editors to configure. Use flags when you already know the target:

```sh
npx -y rive-vscode-mcp-server setup --cursor
npx -y rive-vscode-mcp-server setup --only=vscode,claude-code
npx -y rive-vscode-mcp-server setup --all
RIVE_MCP_PROVIDERS=cursor npx -y rive-vscode-mcp-server setup
```

**List** or **uninstall** managed entries:

```sh
npx -y rive-vscode-mcp-server list
npx -y rive-vscode-mcp-server uninstall --cursor
```

Providers: `vscode`, `cursor`, `claude-code`, `claude-desktop`, `antigravity`, `codex` (Codex CLI and the ChatGPT desktop app share `~/.codex/config.toml`).

Managed `rive` entries installed by this package are upgraded automatically. Custom commands or a non-default `RIVE_MCP_ROOT` on an existing entry are left as-is. Restart editors after setup.

### Manual client config

```json
{
  "mcpServers": {
    "rive": {
      "command": "npx",
      "args": ["-y", "rive-vscode-mcp-server@1.1.2"],
      "env": { "RIVE_MCP_ROOT": "/path/to/your/project" }
    }
  }
}
```

- **Root:** `RIVE_MCP_ROOT` or process `cwd`; relative paths resolve from this root, and absolute paths are accepted when they remain inside it (symlinks resolved). For global editor configs, set `RIVE_MCP_ROOT` to the project directory; the standalone server cannot infer the active editor workspace.
- **Limit:** 100 MiB per file.
- **Cache:** repeated inspects of unchanged files reuse in-memory results.

## Tools

| Tool | Description |
| --- | --- |
| `list_rive_files` | Glob under root (default `**/*.{riv,flr}`) |
| `inspect_rive_file` | Metadata for one file; optional `artboardName`, `summary` |
| `export_rive_artboard` | One artboard, full JSON (`artboardName` required) |
| `compare_rive_files` | Diff two files by artboard / animation / state machine |

Successful calls return a short text line in `content` and the full payload in `structuredContent`.

### Finding a file

`list_rive_files` searches under the configured root. Its text response includes up to 10 root-relative paths; for larger results, narrow the search with a root-relative glob, such as `**/*booster*.riv`. Pass a returned `filePath` directly to `inspect_rive_file`.

### `inspect_rive_file` parameters

| Parameter | Default | Purpose |
| --- | --- | --- |
| `filePath` | required | `.riv` or `.flr` path relative to root or absolute path inside root |
| `artboardName` | — | Return one artboard |
| `includeAnimations` | `true` | Animation names |
| `includeAnimationDetails` | `false` | Timing fields (`durationFrames`, `framesPerSecond`, `durationSeconds`, `workStart`, `workEnd`, `loopType`) |
| `includeStateMachines` | `true` | Machines and inputs |
| `summary` | `false` | Names, sizes, and counts only |

## VS Code extension

The [Rive VS Code MCP](https://marketplace.visualstudio.com/items?itemName=kushkansal.rive-vscode-mcp) extension ships this server, provides the interactive preview, and can set `RIVE_MCP_ROOT` to the workspace folder.