# dsh-plugins

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件集合。目录结构沿用官方仓库：源码按 `packages/<分组>/<包名>/` 分组，每个插件是一个独立的 npm bundle：TypeScript 编写，构建产物 `lib/` 随源码提交，自带 `cordis.patch.yml`、`locale/` 与图标；发行包统一输出到 `dist/npm/`。

## 插件

分组表示本仓库的维护状态，不代表 DSH 官方认证，也不影响插件是否启用。分组与源码目录一致。

### experimental/ —— 实验插件

供试用、反馈和开发验证，功能、配置或接口可能调整；晋级后移动到对应的功能分组，包名不变。实验状态不降低工程质量要求。

| 插件 | 说明 | 实测 DSH |
|---|---|---|
| [dsh-hello](packages/experimental/dsh-hello/) | 示例 bundle：加载和卸载时各写一行宿主日志，用于验证开发环境 | `0.3.0-rc.4` |
| [dsh-english-assist](packages/experimental/dsh-english-assist/) | 对话中的翻译辅助：输入框草稿译成英文、划词翻译、消息译文/英文版，结果可填回输入框或让 AI 讲解 | `0.3.0-rc.4` |

### 其他功能分组

`host/`、`client/`、`extensions/` 等按功能划分的分组在出现对应插件时创建，不预建空目录。

## 前提

- Node.js ≥ 22 与 pnpm（版本见根 `package.json` 的 `packageManager`）
- 运行中的 DSH（桌面版，或 `dsh web`）

## 安装插件

**桌面版**：**Plugins → Add plugin**，选择插件目录（如 `packages/experimental/dsh-hello`）。

**命令行**（`dsh` 在 PATH 上时；`<name>` 为 profile 名，桌面版是 `desktop`）：

```sh
# 本地目录（link：改代码后重载 profile 即生效）
dsh plugin --profile <name> add ./packages/experimental/dsh-hello

# 从 GitHub 安装；仓库根不是包，必须带 path: 片段
dsh plugin --profile <name> add "github:kaygod411043/dsh-plugins#path:/packages/experimental/dsh-hello"

# 锁定到某个提交
dsh plugin --profile <name> add "git+https://github.com/kaygod411043/dsh-plugins.git#<commit>&path:/packages/experimental/dsh-hello"

# 从本地归档包安装（pnpm run release:pack 的产物）
dsh plugin --profile <name> add "G:\path\to\dsh-plugins\dist\npm\dsh-hello-0.1.0.tgz"
```

## 开发

### 使用 DSH 创造模式

在 DSH 中打开**本仓库根目录**作为工作区，选择**创造模式**，直接描述需求。例如：

> 创建一个名为 dsh-example 的插件，功能是……。按仓库约定开发，检查通过后从本地安装并验证，先不要提交或推送。

插件源码保存在 `packages/<分组>/<包名>/`，无需再复制到别处存档。目录约定只在本工作区生效，不会改变其他工作区的默认位置。**本地安装链接到插件源码目录**，移动或删除仓库可能让已安装的插件失效；插件晋级移动目录后需重新安装。换设备时，先克隆仓库，再从新位置安装所需插件。

### 本地检查

```sh
pnpm install
pnpm check                       # lint + typecheck + test + build，覆盖全部插件
pnpm --filter dsh-hello test     # 单个插件
pnpm run release:pack            # 构建 + 打包，各插件的 .tgz 输出到 dist/npm/
```

手动新建 Host 插件可参考 [dsh-hello](packages/experimental/dsh-hello/)。分组、晋级、开发、验证和提交约定见 [AGENTS.md](AGENTS.md)。

## 仓库结构

```text
dsh-plugins/
├── package.json / pnpm-workspace.yaml / tsconfig.base.json / eslint.config.js
├── .github/workflows/ci.yml
├── AGENTS.md                 # 仓库约定（面向协作者与 AI 代理）
├── packages/<分组>/<包名>/   # 按功能分组；experimental/ 为实验插件
│   ├── package.json          # name 与目录名一致；dsh.bundle.patch、engines.dsh
│   ├── cordis.patch.yml      # 安装时插入 profile 的 loader entry
│   ├── src/  →  lib/         # TypeScript 源码；lib/ 为提交的构建产物
│   ├── test/                 # 离线测试：不启动 DSH，不读写 $DSH_HOME
│   ├── locale/{en,zh}.json   # 插件页标题与描述
│   ├── icon.svg
│   └── README.md             # 该插件的权威说明：安装、配置、实测 DSH 版本
└── dist/npm/                 # release:pack 的输出，不入库，可随时删除重建
```

## 版本与发布

- 兼容范围写在每个插件的 `engines.dsh`；插件 README 记录实测通过的 DSH 版本。DSH 仍在预发布阶段，每个版本都可能有破坏性变更，升级后先跑 `pnpm check`。
- 单个插件发版打 tag `<包名>@X.Y.Z`（官方插件索引生成器识别此格式）；`dist/npm/*.tgz` 可作为该版本的归档包。

## 许可

[MIT](LICENSE)
