# dsh-plugins

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件集合。每个插件是 `plugins/<包名>/` 下一个独立的 npm bundle：TypeScript 编写，构建产物 `lib/` 随源码提交，自带 `cordis.patch.yml`、`locale/` 与图标。

## 插件

| 插件 | 说明 | 实测 DSH |
|---|---|---|
| [dsh-hello](plugins/dsh-hello/) | 示例 bundle：加载和卸载时各写一行宿主日志 | `0.3.0-rc.2` |

## 前提

- Node.js ≥ 22 与 pnpm（版本见根 `package.json` 的 `packageManager`）
- 运行中的 DSH（桌面版，或 `dsh web`）

## 安装插件

**桌面版**：**Plugins → Add plugin**，选择插件目录（如 `plugins/dsh-hello`）。

**命令行**（`dsh` 在 PATH 上时；`<name>` 为 profile 名，桌面版是 `desktop`）：

```sh
# 本地目录（link：改代码后重载 profile 即生效）
dsh plugin --profile <name> add ./plugins/dsh-hello

# 从 GitHub 安装；仓库根不是包，必须带 path: 片段
dsh plugin --profile <name> add "github:kaygod411043/dsh-plugins#path:/plugins/dsh-hello"

# 锁定到某个提交
dsh plugin --profile <name> add "git+https://github.com/kaygod411043/dsh-plugins.git#<commit>&path:/plugins/dsh-hello"
```

## 开发

```sh
pnpm install
pnpm check                       # lint + typecheck + test + build，覆盖全部插件
pnpm --filter dsh-hello test     # 单个插件
```

新建插件：复制 `plugins/dsh-hello/`，改包名、`engines.dsh`、locale 与图标，在根 README 的表格加一行。`lib/` 必须与 `src/` 同步提交，CI 会检查两者一致。

## 仓库结构

```text
dsh-plugins/
├── package.json / pnpm-workspace.yaml / tsconfig.base.json / eslint.config.js
├── .github/workflows/ci.yml
├── AGENTS.md                 # 仓库约定（面向协作者与 AI 代理）
└── plugins/<包名>/
    ├── package.json          # name 与目录名一致；dsh.bundle.patch、engines.dsh
    ├── cordis.patch.yml      # 安装时插入 profile 的 loader entry
    ├── src/  →  lib/         # TypeScript 源码；lib/ 为提交的构建产物
    ├── test/                 # 离线测试：不启动 DSH，不读写 $DSH_HOME
    ├── locale/{en,zh}.json   # 插件页标题与描述
    ├── icon.svg
    └── README.md             # 该插件的权威说明：安装、配置、实测 DSH 版本
```

## 版本与发布

- 兼容范围写在每个插件的 `engines.dsh`；插件 README 记录实测通过的 DSH 版本。DSH 仍在预发布阶段，每个版本都可能有破坏性变更，升级后先跑 `pnpm check`。
- 单个插件发版打 tag `<包名>@X.Y.Z`（官方插件索引生成器识别此格式）。

## 约定

见 [AGENTS.md](AGENTS.md)。

## 许可

[MIT](LICENSE)
