# Agent Note：Models 页上的网关兼容开关

Status: implemented

[English](2026-08-25-models-page-gateway-compat-switches.md) | 中文

## 问题

[[2026-08-24-pi-ai-model-thinking-level-editor]] 让按模型声明思考等级只差一次勾选——而第一个对着 OpenAI 兼容网关这样做的部署，随后每个请求都以 `400: developer is not one of ['system', 'assistant', 'user', 'tool', 'function']` 失败。链路是：声明的档位把模型物化为具备推理能力，pi-ai 的 openai-completions 适配器对不认识的 baseURL 会当作 OpenAI 官方来回答（`supportsDeveloperRole` 默认为 true），于是系统提示词以 `developer` 角色发出，而网关的角色校验器拒绝了这个角色。修复一直都在——`compat.supportsDeveloperRole: false`，以及针对档位字段的 `compat.supportsReasoningEffort: false`——但两者都只在 `settings.yaml` 里，只能靠错误文本自己去发现。

## 决策

**只浮出这两个与思考相关的开关，且只作为关闭覆盖项。** pi-ai 编辑器折叠区与创建卡片为 `supportsDeveloperRole` 和 `supportsReasoningEffort` 各渲染一个勾选框；勾选存入 `false`，取消则删除该键（清空的 `compat` 字典整个删除，因为缺席与空声明的是同一个请求）。页面绝不提供肯定命题：对 pi-ai 认识的端点，检测早已给出正确答案，手勾一个「支持」只会把它重述一遍。适用性镜像 llm-pi-ai 自己的门槛表——角色开关在 completions 与三个 Responses 协议上，effort 开关仅在 completions 上；对不指名协议的路由（catalog 路由）只有角色开关，因为它的读者正是 OpenAI 家族模型。两张卡片的可见性都从当前所选协议推导，因此切走协议后绝不可能写出适配器会跳过的字段。

编辑器的写入仍是路径 op：`compat` 内部有任何变化时整体一条 set，最后一个覆盖项被撤回时整体一条 unset，与 `models` 数组已有的移动方式一致。手写的存储值 `true` 渲染为未勾选，而不是冒充本页面的勾选状态。

## 已考虑的替代方案

**暴露完整的 compat 表。** 二十来个线上词汇字段（`thinkingFormat`、`maxTokensField`、缓存约定）属于读过提供方文档的操作者，不属于设置页；把它们全部精选出来，等于用浏览器文案复述一遍 llm-pi-ai 的 schema，却没有任何分辨手段。浮出的两个开关恰恰是声明思考等级可能激活的那两个。

**把未知网关的检测默认值改为 `false`。** 在既有定论的高度上被否决：[[2026-08-18-pi-ai-wire-compat-surface]] 已认定这些开关必须可显式陈述，因为没有东西能推断它们；悄悄翻转默认只是把一种错误的猜测（OpenAI 形状）换成另一种（非 developer 形状），并且会弄坏真正偏好该角色的 OpenAI 形状代理。

**只改文档。** 失败信息点不出字段名——一条关于消息角色的 400 不会指向 `compat.supportsDeveloperRole`——所以仅凭文档，发现的代价原封不动。

## 后果

网关交互从此在它被发现的地方就能处理完：声明档位、撞上拒绝的网关、勾选点名的开关、应用——不再需要 yaml 往返。[[2026-08-24-pi-ai-model-thinking-level-editor]] 与 [[2026-08-12-pi-ai-route-default-input-modalities]] 中「留给 settings 文档的还有 `compat`……」的过期表述已就地更正；其余 compat 字段、`thinkingBudgets` 与 `headers` 仍保持手写。
