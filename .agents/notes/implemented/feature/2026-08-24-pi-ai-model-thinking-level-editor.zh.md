# Agent Note: 模型编辑器中的按模型思考强度

Status: implemented

[English](2026-08-24-pi-ai-model-thinking-level-editor.md) | 中文

## 问题

[[2026-08-08-pi-ai-per-model-reasoning-declarations]] 给每个自定义提供方模型补全了推理能力——但只能通过手写 `settings.yaml`：`reasoningEfforts` 没有浏览器入口，按模型默认档位同样没有。从模型页保存过自定义 catalog 的部署完全够不到对话框的推理等级选择器，与自带该能力的 DeepSeek 官方路由一对比，就成了「自定义供应商不支持思考强度」。

Host schema 里也不存在按模型默认值：唯一的默认旋钮是路由级 `reasoning`，而这正是 [[2026-08-08-pi-ai-per-model-reasoning-declarations]] 记载过的错误高度（#1860——同一提供方下各模型接受的档位并不一致）。

## 决策

**Host：条目级默认档位。** `models` 条目与 `modelOverrides` 的值可以命名 `reasoning`，取值集合与路由字段相同。解析时把显式配置的条目收进每条路由的 `configuredReasoning` 映射——形状与 `configuredMaxTokens` 相同、理由也相同：默认值是部署的选择，不是从 catalog 继承的能力。优先级为请求 → 模型 → 路由，镜像 `compat`「模型胜过路由」的解析方式。描述时只有确切模型支持该级别才把它报告为 `defaultEffort`（沿用既有 `describableReasoningLevel` 约定），因此编辑档位后遗留的默认值会退化为「无默认」，而不是让 catalog 失败；请求路径仍会以 `UNSUPPORTED_REASONING_EFFORT` 拒绝。

**客户端：行上的一组字段。** `ReasoningEffortField` 渲染在 `ModelListEditor` 的行内展开区、`VisionToggle` 旁边：七个规范档位各一个勾选框，写入该行的 `reasoningEfforts`（勾选的档位以自身为键；`off` 以无值的「发送即不带」拼写存储）；**默认档位**下拉只提供已勾选的档位，写入该行的 `reasoning`。手写的线上拼写保留到对应档位被取消为止；取消最后一个档位会删除整个字段，因为解析拒绝空声明；取消的正是默认档位时会在同一次 patch 里一并清除。编辑器保持精选且结构开放——它不展示的字段在保存后仍然存活。

## 落选方案

**卡片上的供应商级默认控件。** 两次都是错误高度：上游自己的卡片注释写明了原因（档位是**每模型**能力，一个值必须同时 fits 意见不一的各模型），而且它会复现 #1860 的故障形态——部分模型接不住的路由默认会让发往它们的请求失败。

**浏览器嫁接式插件**（dsh-plugin-toggle 那种）。因 [[2026-08-24-model-catalog-vision-toggle]] 记录的理由否决：槽位系统没有给外部插件留进入其他包组件内部的孔，嫁接只能锚在脆弱的本地化文案上，而直写又会和编辑器的暂存保存相互竞态。

**继续交给 `settings.yaml`。** 动机本身就是可发现性缺失：没有任何页面说明这个能力存在，它的唯一暴露方式是一个永远不出现的选择器。

## 后果

思考强度从此可以在模型页一站式配完：声明档位、选定默认，下一次加载时对话框的推理等级选择器随之出现，Host 侧除 schema 扩展外零改动。遗留的默认值按设计静默退化——描述退化、请求拒绝——因此调整档位列表绝不会困死一条路由。[[2026-08-12-pi-ai-route-default-input-modalities]] 中「没有配置界面编辑 profile 扩展字段」的立场进一步收窄：`input`、`reasoningEfforts`、`reasoning` 如今都有了精选编辑器，[[2026-08-25-models-page-gateway-compat-switches]] 也精选了两个与思考相关的 `compat` 开关，settings 文档领域只剩其余的 `compat` 字段、`thinkingBudgets` 与 `headers`。
