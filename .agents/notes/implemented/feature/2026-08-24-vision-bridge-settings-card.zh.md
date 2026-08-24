# Agent Note: 视觉桥接的设置卡片

[English](2026-08-24-vision-bridge-settings-card.md) | 中文

Status: implemented

## Problem

`dsh-vision-bridge` 委托工具的分析后端（`backendProvider`、`backendModel`、基线 `prompt`）只存在于没有任何浏览器界面的设置命名空间里：插件页的可配置标签页只为"有插件认领的命名空间"分发卡片，而这个工具没带浏览器半身。换后端意味着手改 `settings.yaml`。

## Decision

`@deepseek-ai/dsh-client-ui-vision-bridge` 以 `dsh-vision-bridge` 为键，向插件页可配置标签页贡献一张卡片——沿用了明确欢迎仓外贡献者的槽位契约：注册宿主服务的命名空间和一张认领它的卡片，标签页即可配对两者，无需理解命名空间的含义。三个文本字段——后端路由、视觉模型、基线提问——逐键暂存、失焦经绑定的设置 scope 提交；清空字段即 unset，回落到组合层的值。

卡片以静态 web-app bundle 行交付，而不是根目录工具插件内部的动态客户端包：静态组合让构建留在仓库标准聚合里，而标签页的"服务∩认领"交集规则保证未装配该工具的部署什么也不渲染——插件缺席时不会留下死卡片。

## Alternatives considered

**在根目录插件目录内做动态客户端包。** 否决：它会让构建脱离标准包骨架（聚合、覆盖率门、发布检查），为省一条 patch 行去手搓模块表条目，用全部仓库保障换一个目录。

**在 `ui-settings-models` 里加第三张精选编辑器。** 错误的表面——委托工具不是模型提供方；它的家在插件区，与其他宿主面配置卡片并列。

**继续手改 `settings.yaml`。** 最初的缺口正是可发现性：任何页面都没有说明工具当前用哪条路由，也没说明它可以改。

## Consequences

后端选择从此可以在插件页完成：暂存式编辑、revision 栅栏写入、下一次 `analyze_image` 调用即热生效。标签页的交集规则让未装配工具的部署保持干净，卡片的字段集也如实反映工具真正读取的内容——其余仍是 `settings.yaml` 的领地。
