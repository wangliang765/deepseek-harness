# Agent Note: 面向图像能力路由的视觉网关提供方插件

[English](2026-08-22-vision-gateway-provider-plugin.md) | 中文

Status: proposed

## Problem

当前所有已交付的 LLM 路由都端到端拒绝图像：DeepSeek 适配器无条件声明 `inputModalities: ['text']` 并在序列化器中拒绝图像块；pi-ai 路由仅在目录模型显式声明时才携带图像输入，而组装一条 pi-ai 档案需要相应配置。网关若以普通 chat completions 提供 OpenAI 兼容的视觉模型，部署方没有任何可选路由，`read_image` 与宿主上传预检对所有会话一律拒绝。[Web 多模态输入记录](../implemented/feature/2026-07-22-web-multimodal-image-input-and-durable-attachments.zh.md)已把模型模态声明定为权威门卫，并把提供方组合留作扩展点；但针对通用网关，这个扩展点没有轻量的使用方式。

只给 DeepSeek 目录加一个 `inputModalities` 字段是不诚实的：其序列化器仍会拒绝门卫放进持久会话历史的图像，导致这些会话后续每一轮全部失败。

## Proposal

交付 `dsh-vision-gateway` 函数插件：仅通过公开接缝（`LlmAdapter`、`registerAdapter`、`registerConfigurableProviders`、设置节）注册可配置提供方 `vision-gateway`。目录中每个模型声明接受的输入模态；`'image'` 成员身份就是打开 harness 图像链路的开关。图像字节经持久附件服务解析，以 OpenAI `image_url` data URI 上请求。`packages/` 下零改动；插件今日即可从仓库根目录的 `dsh-vision-gateway/` 组装进部署，待有发布对象时再晋升为 `packages/llm/llm-openai-vision`。

本地已有可用实现：`dsh-vision-gateway/`（adapter、多模态序列化、SSE 翻译、连接解析），45 个 vitest 单测覆盖模态透出、两道门卫、线上编码与错误映射。

### 线上契约要点

- 纯文本消息保持字符串 `content`；带图 user 消息变为 part 数组（`text` 在前、`image_url` 在后）。
- 工具结果中的图片移到该批 `role: 'tool'` 条目之后的一条 user 消息——tool 角色的 image part 并非各兼容端点都可移植。
- 未编目模型 id 一律声明 `['text']`；unknown 绝不视作视觉能力。
- 带图请求打到纯文本声明模型时在任何 I/O 之前以 `UNSUPPORTED_CONTENT` 失败，与 pi-ai 门卫一致。
- 不发送 DeepSeek thinking 字段，不回传 assistant `reasoning_content`；目标是通用端点。

## Alternatives considered

**给 DeepSeek 目录配置加 `inputModalities`。** 否决：该路由背后的传输今天确实只支持文本，声明会撒谎，而序列化器会拒绝已被放行的图像——正是[移除图像块记录](../implemented/simplification/2026-07-04-drop-image-content-block.zh.md)从词汇表中清除的静默丢失形态。

**在 llm-deepseek 内实现完整多模态序列化。** 这是字段级改动的诚实版本，也是 DeepSeek 自家端点支持视觉时的正确做法；但它改动核心包、wire 测试与快照，影响面大，而通用网关已经暴露同样能力。插件以零核心改动交付相同的用户结果。

**经 llm-pi-ai 档案组合视觉模型。** 今天就可行、零代码，档案合适时仍是推荐路径。当部署只讲裸 OpenAI 兼容 chat completions、需要自定义目录元数据，或运营方希望目录与密钥由一个小而专的设置节处理时，它不适用。

## Acceptance criteria

- 路由到声明 `['text', 'image']` 的目录模型时，`read_image` 路由门卫与宿主上传预检放行；路由到 `['text']` 模型或未编目 id 时两者仍拒绝。
- 带图请求把附件服务解析出的 `image_url` data URI 编码上线；工具结果图片落在其工具条目之后的 user 消息中。
- 非法配置（缺 baseURL、空目录、未知模态成员、缺 `'text'`）在加载时 fail loud；无效的实时设置节保留上一代好配置并记一次日志。
- 提供方出现在 Models 页目录并带可编辑设置节；端点/目录/密钥变更无需重启即达下一个请求，进行中的流保持其起始事实。

## Risks

- 工具角色图片重定位与逐字节内联设计相比轻微改变消息相邻性；禁止在两个工具批次之间插入 user 消息的严格校验器属于未验证区域。
- base64 图像随每一轮后续请求重放，放大 token 与 KV cache 成本；运营方必须如实填写 `contextWindow`。
- 占位缺省端点让裸装配可以加载，但在填入真实连接事实前每个请求都以 `TRANSPORT` 失败；这是用启动安全换取"先安装后配置"的人机工学。
