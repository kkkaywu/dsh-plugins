# dsh-hello

Minimal example [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH) bundle. It exists to prove this repository's toolchain end to end: a TypeScript plugin built to a committed `lib/`, a `cordis.patch.yml` layer, locale metadata, and an icon.

## What it does

When the profile applies the `dsh-hello` row, the host writes `[dsh-hello] loaded` to its log, and `[dsh-hello] unloaded` when the row is removed, overridden, or hot-reloaded. Nothing appears in the chat UI.

## Where to find it

**Plugins** → the **Hello plugin** card. The bundle needs no configuration.

## Install

- Desktop: **Plugins → Add plugin**, then pick this directory (`packages/experimental/dsh-hello`).
- CLI, from this checkout: `dsh plugin --profile <name> add ./packages/experimental/dsh-hello`
- CLI, from GitHub (the repository root is not a package, so `path:` is required):

  ```sh
  dsh plugin --profile <name> add "github:kaygod411043/dsh-plugins#path:/packages/experimental/dsh-hello"
  ```

## Compatibility

| DSH | Status |
|---|---|
| `0.3.0-rc.2` | Verified on Desktop: installs, row mounts in the live Loader, Plugins page title/description/icon shown in English and Chinese |
| `0.3.0-rc.4` | Verified on Desktop: installs from `packages/experimental/dsh-hello`, row mounts in the live Loader |

Declared as `engines.dsh` in `package.json`.
