# dsh-vision-gateway

DeepSeek Harness 提供方插件：注册一条 **OpenAI 兼容的视觉网关路由**（provider `vision-gateway`），其模型目录里每个模型**声明自己接受的输入模态**。配置了 `inputModalities: ["text", "image"]` 的模型，会让 harness 的图像链路对路由到它的会话放行：

- `read_image` 工具门卫（`packages/fs/tool-fs`）检查的就是 `resolveModelInfo(...).inputModalities` 是否包含 `'image'`
- 宿主上传预检（apiproxy）检查同一声明

图像字节经持久附件服务解析为 base64 data URI，以 OpenAI `image_url` content part 发送到 `{baseURL}/chat/completions`。

## 为什么需要它

核心包的 DeepSeek 路由（`llm-deepseek`）是刻意的纯文本端到端：目录无模态字段、序列化器拒绝图像块、门卫因此永远拒绝。本插件不改任何核心包，用公开扩展点（`LlmAdapter` + `registerAdapter` + `registerConfigurableProviders`）补上"可选视觉路由"这一能力——网关后面跑什么视觉模型（vLLM / OpenRouter / 本地 Qwen-VL 等）都行。

设计记录见 [Agent Note](../.agents/notes/proposed/feature/2026-08-22-vision-gateway-provider-plugin.md)。

## 装配

包内声明 `dsh.bundle`：作为 bundle 装入 profile 时，自带的 `cordis.patch.yml` 自动插入 `vision-gateway` 条目（依赖由插件自身的 `inject: ['llm']` 声明）。条目配置全部有缺省，可随后被同名设置节（见下节）或更晚的 patch 层按 id 覆写。

## 配置

cordis 装配项 config 或 Web Models 页的 `vision-gateway` 设置节（热更新，改完下一个请求生效）：

```yaml
apiKeyEnv: VISION_GATEWAY_API_KEY   # 凭证引用名，默认即此
baseURL: https://your-gateway/v1    # 缺省为占位端点 *.invalid（装好即可加载，请求会 TRANSPORT 失败直到改掉）
models:                             # 缺省含一个示例视觉模型
  - id: qwen2.5-vl-72b-instruct
    name: Qwen2.5-VL-72B
    inputModalities: ["text", "image"]   # ← 识图开关；缺省即为 ["text","image"]
    contextWindow: 32768
  - id: text-only-model
    inputModalities: ["text"]            # 显式纯文本：read_image 对它仍拒绝
maxTokens: 16384                    # 默认输出上限
defaultContextWindow: 131072        # 模型未声明 contextWindow 时的兜底
streamIdleTimeoutMs: 300000         # 流空闲看门狗
retryPolicy:                        # 可选，同 dsh-llm RetryPolicySchema
```

校验规则（fail loud）：`baseURL` 必须是合法 http(s) URL；目录非空且 id 唯一；`inputModalities` 只能含 `'text'/'image'` 且必须含 `'text'`。无效的设置节快照会保留上一代好配置并记日志。

API key 通过凭证服务按 `apiKeyEnv` 解析（Web Models 页在 "Vision Gateway" 下写入，或预先存入同名环境变量引用）。

## 图像在线格式

- 纯文本消息保持字符串 `content`；带图消息变为 part 数组：text 在前、`image_url` 在后
- **工具结果里的图**（如 `read_image` 输出）→ `role:'tool'` 消息只带文字信封，图片统一放到其后的一条 user 消息中——tool role 的 image part 并非各兼容端点都支持
- 未编目的模型 id 一律按 `['text']` 声明（unknown 绝不视作视觉能力）；请求含图但模型未声明 → `UNSUPPORTED_CONTENT` fail loud

## Known Limitations and Deferred Work

- 不发送 DeepSeek thinking 字段（`thinking`/`reasoning_effort`），也不回传 assistant `reasoning_content`——通用 OpenAI 兼容端点没有该约定；若指向 DeepSeek 端点请用核心 `llm-deepseek` 路由
- 工具结果图片编码为后续 user 消息（见上），与逐字节内联在 tool 消息中的实现语义略有差异
- 不发送匿名用户遥测头；仅带 session-id 自定义头
- 目录为静态声明，不做 `/models` 探测

## Model Experience

- 图像以 base64 进入每轮请求历史，随会话长度重复计费 token 与 KV cache；大图会显著放大上下文占用，`contextWindow` 请如实填写
- `inputModalities` 是模型可见行为的一部分：切换到纯文本路由时宿主会拒绝继续携带既有图片的会话（apiproxy 预检）

## 测试

```sh
cd dsh-vision-gateway && pnpm exec vitest run   # 45 个单测：序列化/SSE 翻译/连接校验/adapter 门卫与传输
```
