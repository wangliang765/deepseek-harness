# @deepseek-ai/dsh-client-ui-vision-bridge

[English](README.md) | 中文

`dsh-vision-bridge` 委托工具的设置卡片：插件页在该工具自己的设置命名空间（`dsh-vision-bridge`）下渲染一张卡片，部署方在此选择 `analyze_image` 使用哪条已注册路由与模型作为视觉后端，以及未带具体问题的调用所收到的基线提问。

卡片认领 `settings.plugin.item` 槽位的 `dsh-vision-bridge` 键，仅当宿主服务该命名空间时才被分发——装配了工具插件卡片才会出现，摘除后不留痕迹。字段逐键暂存、失焦即经绑定的设置 scope 提交，写入自带 revision 栅栏；清空字段会删除它，使该分节回落到组合层的值。

## Model Experience

无——本包只渲染配置界面，不触及任何模型请求。

#### KV Cache effect

无。

## Known Limitations and Deferred Work

- **卡片仅编辑三个扁平字符串**：`backendProvider`、`backendModel` 与 `prompt`。委托工具在调用时自行校验所选后端是否声明图像输入；写错路由或模型 ID 会以点名后端的 `analyze_image` 错误暴露，而不是表单拒绝。
