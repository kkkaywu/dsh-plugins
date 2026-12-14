# AGENTS.md

本文件面向修改本仓库的人和在本仓库工作的 AI 代理。

## 仓库形状

- 本仓库自行开发多个 DSH 插件。每个插件是 `plugins/<包名>/` 下独立的 npm 包，目录名与 `package.json` 的 `name` 一致。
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
- 改了 `src/` 必须重新 `pnpm build` 并一起提交；CI 用 `git diff` 校验 `lib/` 与构建一致。
- 相对导入写显式 `.js` 扩展名（NodeNext ESM）。

## 测试与验证

- 优先写离线测试（`test/`，`node:test`）：伪造服务对象直接调用 `apply`，不启动 DSH、不依赖正在运行的 GUI、不读写 `$DSH_HOME`。
- 需要端到端验证时用临时 `DSH_HOME` 和独立端口；重启使用者正在运行的 GUI 进程需要事先确认。
- 用 `cordis_inspect`（若有）核对 Service / Event / Slot / Config 的真实签名，不凭记忆写 API；`Config.listConfigs` 可确认某条 row 是否已挂载。
- 验证插件页显示时，安装后分别用英文和中文确认标题、描述和图标。

## DSH 版本

- 插件针对具体 DSH 版本开发；README 只写实测通过的版本，不写测试步骤。
- DSH 处于预发布阶段，内部接口会变。依赖非公开字段时，形状不符要在加载期抛错，不能静默回退旧行为。
- 升级 DSH 后重跑 `pnpm check`，再更新各插件 README 的版本声明。
- 引用上游实现时用 `dsh-v<版本>` tag 的 permalink，不用 `master`。

## 安装方式

- 使用者从 GitHub 安装单个插件必须带 pnpm 的 `path:` 片段，因为仓库根不是包：`github:<owner>/dsh-plugins#path:/plugins/<包名>`。
- 本地开发用 `link:`（`add ./plugins/<包名>`）；`file:` 会拷贝成快照，改代码不生效。
- 不把插件发布到 npm，除非明确决定要让 `dsh plugin add <包名>` 直接可用。

## 文档

- 每个插件的 `README.md` 是该插件的权威说明，面向使用者：安装、配置、排障、实测 DSH 版本。根 README 只放插件列表、前提、安装方法和仓库结构。
- 只写已实现并验证过的行为；未验证的写明"未验证"。
- 同一条规则只维护一份完整定义，其他位置链接过去。

## 提交

- 提交信息用 `type: 摘要`（`feat` / `fix` / `docs` / `chore` / `test` / `refactor`）。
- 一个提交对应一件可独立回滚的事；格式化、重构与功能改动分开提交。
- 提交前确认没有把 `$DSH_HOME` 下的凭据、启动 URL、token 或会话日志带进仓库。
