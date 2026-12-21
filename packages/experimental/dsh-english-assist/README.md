# dsh-english-assist

[DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件：在正常对话里随手翻译——把输入框里的中文草稿译成英文、划词翻译、给整条消息加译文——结果直接填回输入框，或让当前 agent 讲解。

## 功能

- **输入框「译」按钮**：输入框工具栏 Send 前多一个按钮，把当前草稿译成英文；译文显示在输入框上方的预览条里，可 **替换草稿**、**插入到光标处**、复制，或 **让 AI 讲解**（把英文以引用形式放进输入框，接一句讲解请求）。
- **划词「翻译」**：选中对话里的文字，浮动条里的 Quote 旁边多一个「翻译」，译文出现在输入框上方的预览条。
- **消息动作**：AI 回复的动作行多一个「译文」（按段落中英对照显示）；自己的消息多一个「英文版」，可用它替换草稿后重新发送。
- **`/en <文字>` 命令**：直接在输入框里敲，中文译英、英文译中（自动判断方向），结果作为命令行显示在对话里。可用 `--to <tag>` 指定目标语言。

所有翻译都经过宿主里已挂载的 `ctx.translator`（`@deepseek-ai/dsh-experimental-translator`）：默认走 Bing 匿名端点，不需要登录或 API key；也可以在该插件的配置里改成 Google 或 DeepSeek 路由。带 Session 的翻译结果会按会话持久缓存，同一段文字再次翻译不再请求网络。

## 配置

本插件没有自己的配置。翻译提供商在 `@deepseek-ai/dsh-experimental-translator` 这一行的 `config` 里设置（`provider`、`maxTextChars` 等），见该插件 README。

## 前提

- DSH 已挂载 `@deepseek-ai/dsh-experimental-translator`（提供 `ctx.translator`）。没有它时本插件的行会激活失败并在插件页显示原因。
- 超过 `maxTextChars`（默认 4000）的长文本会按空行切段依次翻译后再拼回，段落数对得上时按段落对照显示。

## 安装

- 桌面版：**Plugins → Add plugin**，选择本目录（`packages/experimental/dsh-english-assist`）。
- 命令行（`dsh` 在 PATH 上）：

  ```sh
  dsh plugin --profile <name> add ./packages/experimental/dsh-english-assist
  dsh plugin --profile <name> add "github:kaygod411043/dsh-plugins#path:/packages/experimental/dsh-english-assist"
  ```

## 已知限制

- 浏览器端没有直接调用翻译服务的 Remote，所有请求都走 `/en` 命令，因此每次点击都会在会话日志里留下一对 `command/run` / `command/done` 记录（模型看不到它们，Chat 里由本插件的自定义命令行渲染——按钮触发的静默请求不显示，手敲的 `/en` 显示译文卡片）。
- 右键菜单目前没有"选中文本"这一类目标，所以划词走的是 DSH 自带的浮动条而不是右键菜单。
- 匿名翻译端点无官方保证，可能限流或不可用。在当前开发网络（中国大陆）实测 `0.3.0-rc.4`：`bing` 可用（三次请求约 1.5 秒，段落结构保留），`google` 全部 `TRANSLATION_TIMEOUT`。翻译失败时预览条会显示 `TRANSLATION_*` 错误码，可在 translator 那一行换 `provider`。

## 排障

- 插件页里本插件的行显示 `ctx.translator is unavailable`：profile 没有挂载 `@deepseek-ai/dsh-experimental-translator`，先启用它。
- 预览条显示 `TRANSLATION_TIMEOUT` / `TRANSLATION_HTTP_ERROR`：当前网络到不了所配置的端点，换 `provider`。
- 点了按钮没有任何反应：打开浏览器控制台看 `[dsh-english-assist]` 开头的报错。

## 兼容性

| DSH | 状态 |
|---|---|
| `0.3.0-rc.4` | 桌面版实测：从 `packages/experimental/dsh-english-assist` 安装，Host 行激活（`/en` 已注册，`ctx.translator` 可用）；页面里六个 slot 全部注册并激活，输入框工具栏出现「把草稿译成英文」按钮，每条 AI 回复的动作行出现「译文」、每条用户消息出现「英文版」。`/en` 处理器用真实 `Translator` 加网络实测：Bing 中→英、英→中（两段结构保留）、手敲纯文本模式均成功；Google 超时。页面上的点击流程（浏览器 → `/en` → 预览条、划词「翻译」、`/en` 卡片）尚未人工点击验证 |

声明为 `engines.dsh`。
