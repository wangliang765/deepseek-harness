# Agent Note: 模型目录的视觉开关

Status: implemented

[English](2026-08-24-model-catalog-vision-toggle.md) | 中文

## Problem

上游已为两类提供方实现了按模型的输入模态声明——DeepSeek 直连目录用 `inputModalities`，pi-ai 档案用 `input` 加路由级 `defaultInput`——且所有图像链路（`read_image`、宿主上传预检）都以该声明为门卫。但两个目录编辑器都只写 id、名称与两个容量字段：保存过自定义目录的部署根本无法声明视觉，而从默认值复制来的条目会静默丢失声明。0.1.1 升级后本 profile 的存储段里 `deepseek-v4-flash-vision-exp` 就没带模态字段，直到在 `settings.yaml` 手工补上，`read_image` 一直在拒绝。

## Decision

一个共享的 `VisionToggle` 渲染进两个编辑器的高级展开区——`DeepSeekModelsEditor` 写 `inputModalities`，`ModelListEditor`（所有自定义 pi-ai 档案）写 `input`。勾选存 `['text', 'image']`；取消则删除字段，让该行回落到适配器默认。开关经由各卡片既有的草稿-保存通道写入，不新增任何写入路径。

## Alternatives considered

**仿照 dsh-plugin-toggle 的浏览器嫁接插件**——注入脚本向渲染出的行追加勾选框，经新建宿主路由访问设置服务。否决其作为长期形态：槽位制不给外部插件在他包组件内部留孔，嫁接只能锚定本地化的 `aria-label` 文本（上游改文案即碎），还会与编辑器的暂存保存竞态——卡片随后的保存会用打开时的快照覆盖直接写入。

**交给手改 `settings.yaml`。** 可行，但动机里的失败形态不可见：模型出现在选择器里，没有任何标记指出缺了声明，只有涉及图像时才以拒绝的形式暴露。

## Consequences

视觉声明从此可以在拥有目录行其余字段的那一页完成，官方路由与每个自定义供应商一致生效。编辑器保持结构开放草稿，其他工具写入的模态值在后续编辑中存活。锚点脆弱性与暂存竞态在这里不存在，因为控件本就是组件自身状态流的一部分。
