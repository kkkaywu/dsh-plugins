# AGENTS.md

本文件面向修改本仓库的人和在本仓库工作的 AI 代理。

## 创造模式工作流

1. 在本仓库开发 DSH 插件时，先查当前安装版本的 `dsh-doc` 技能和相关参考文档，用 `cordis_inspect` 的 `Runtime.getVersion` 核对运行版本。不要把示例插件的实测版本当作当前版本。
2. 直接在 `packages/<分组>/<包名>/` 创建或修改插件，新插件默认进 `experimental` 组。这里是源码的唯一维护位置；不在临时目录、其他项目或 `$DSH_HOME` 中另建副本。已有本地安装可能链接到这里，移动、重命名或删除目录前先确认受影响的安装。
3. 更新插件说明和根目录插件列表，运行 `pnpm check`。用户要求安装或调试时，按下文的安装方式操作，验证实际功能；仅通过离线检查不算实测通过。
4. 交付时说明插件目录、验证结果和未验证项。仅在用户明确要求时提交或推送，不默认发布。

## 插件分组

- 沿用官方做法：源码按 `packages/<分组>/<包名>/` 物理分组，`experimental/` 存放评估中的能力，其余分组按功能划分（如 `host/`、`client/`、`extensions/`），按需创建，不预建空目录。分组与插件清单同步维护在[根 README](README.md#插件)。
- 包名不体现成熟度，不加 `experimental` 前缀；晋级时只移动目录，包名、行 id 不变。
- 实验状态不降低工程质量：测试、文档、显示清单和安全要求与正式插件相同。
- 正式插件不得在运行时依赖实验插件；实验插件可以依赖正式插件。
- 从 `experimental/` 晋级前，须通过 `pnpm check`，在目标 DSH 版本实测安装、核心功能和停用后的清理行为，记录实测版本、用法及已知限制，并由维护者确认。移动目录后，已链接该插件的本地安装需重新安装。打标签或发布版本不会自动晋级。

## 仓库形状

- 本仓库自行开发多个 DSH 插件。每个插件是 `packages/<分组>/<包名>/` 下独立的 npm 包，目录名与 `package.json` 的 `name` 一致。
- 根目录只放工具链和仓库级文档，不是可发布的包（`private: true`）。
- 插件之间不共享运行时依赖；需要复用的代码先各自复制，出现第三份重复再抽包。

## 插件清单约定

- 必须声明 `"dsh": { "bundle": { "patch": "./cordis.patch.yml" } }`；patch 只插入 loader entry（`id` + `name`），插件自身的配置留给使用者的 profile patch 层，不写死进包。
- `engines.dsh` 写 SemVer 范围，下界取开发时运行的 DSH 版本（含预发布后缀，如 `^0.3.0-rc.2`）。
- DSH 提供的包（`@deepseek-ai/cordis` 等）放 `peerDependencies` 并标 `optional: true`，同时镜像到 `devDependencies` 供类型检查；只有 `import type` 的不要放进 `dependencies`。真正的运行时第三方依赖才放 `dependencies`。
- `exports` 至少导出 `.`、`./package.json`、`./cordis.patch.yml`、`./locale/*.json`；图标用顶层 `"icon"` 字段，`files` 列全 `lib`、patch、`locale`、图标、README。
- 每个 bundle 在安装前完成显示清单：`locale/en.json` 与 `locale/zh.json` 的 `meta.title`、`meta.description`（英文 sentence case，以句号结尾）；原创或可再分发的图标（36×36 viewBox，无文字/脚本/样式）。

## 构建产物

- `src/` 是 TypeScript，`tsc` 逐文件转译到 `lib/`（不打包、不内联依赖），`lib/` 随源码提交。
- 改了 `src/` 必须重新 `pnpm build` 并一起提交；CI 用 `git diff` 校验 `lib/` 与构建一致，并拒绝未跟踪的 `lib/` 文件。
- 发行时运行 `pnpm run release:pack`，把各插件的 `.tgz` 统一输出到 `dist/npm/`（不入库，可随时删除重建）。`dist/` 只是发行产物，不承担本地安装；本地开发始终链接源码目录。
- 相对导入写显式 `.js` 扩展名（NodeNext ESM）。

## 测试与验证

- 优先写离线测试（`test/`，`node:test`）：伪造服务对象直接调用 `apply`，不启动 DSH、不依赖正在运行的 GUI、不读写 `$DSH_HOME`。
- 需要端到端验证时用临时 `DSH_HOME` 和独立端口；重启使用者正在运行的 GUI 进程需要事先确认。
- 用 `cordis_inspect`（若有）核对 Service / Event / Slot / Config 的真实签名，不凭记忆写 API；`Config.listConfigs` 可确认某条 row 是否已挂载。
- 验证插件页显示时，安装后分别用英文和中文确认标题、描述和图标。

## DSH 版本

- 插件针对具体 DSH 版本开发；README 只写实测通过的版本，不写测试步骤。
- DSH 处于预发布阶段，内部接口会变。依赖非公开字段时，形状不符要在加载期抛错，不能静默回退旧行为。
- 升级 DSH 后重跑 `pnpm check`，只为实际验证通过的插件更新实测版本。
- 引用上游实现时用 `dsh-v<版本>` tag 的 permalink，不用 `master`。

## 安装方式

- 使用者从 GitHub 安装单个插件必须带 pnpm 的 `path:` 片段，因为仓库根不是包：`github:<owner>/dsh-plugins#path:/packages/<分组>/<包名>`。
- 本地首次安装由 Agent 调用 `plugin_manager install_bundle`，`target` 为插件包目录的绝对路径，不是仓库根目录或 `lib/`。不要手改 profile；工具不可用时，告知用户从插件页选择该目录安装。
- 已链接插件改动后先构建。启用 HMR 时，用 `set_plugin` 对已启用的目标条目设置 `enabled: true` 触发重载，不要重复安装。核对返回的 `application`、`warnings` 并验证功能，不把保存成功当作已生效。
- 已安装的包不能直接换来源：`install_bundle` 对同名包返回 `already-installed`，需先 `remove_bundle` 再 `install_bundle`。`plugin_manager` 的可选参数不要传空字符串，`registry: ""` 会被判为无效 URL。
- `dist/npm/*.tgz` 的绝对路径也是合法的安装来源（安装器按 `.tgz`/`.tar.gz` 后缀识别），可用于安装某个已归档版本；它不随源码更新，日常开发仍用源码目录。
- 不把插件发布到 npm，除非明确决定要让 `dsh plugin add <包名>` 直接可用。

## 文档

- 每个插件的 `README.md` 是该插件的权威说明，面向使用者：安装、配置、排障、实测 DSH 版本。根 README 维护插件列表和仓库级使用说明。
- 只写已实现并验证过的行为；未验证的写明"未验证"。
- 同一条规则只维护一份完整定义，其他位置链接过去。

## 提交

- 提交信息用 `type: 摘要`（`feat` / `fix` / `docs` / `chore` / `test` / `refactor`）。
- 一个提交对应一件可独立回滚的事；格式化、重构与功能改动分开提交。
- 提交前确认没有把 `$DSH_HOME` 下的凭据、启动 URL、token 或会话日志带进仓库。
