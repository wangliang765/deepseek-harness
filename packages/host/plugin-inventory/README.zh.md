# @deepseek-ai/dsh-host-plugin-inventory

[English](README.md) | 中文

当前 Cordis Loader 树的 Host 投影与热启用/停用控制。`PluginInventoryGateway` 注册 `pluginInventory` 服务，并发布两个由 Typert 生成的直接 Remote：`pluginInventory/list` 与 `pluginInventory/setEnabled`。

`list` 每次调用都直接读取 `ctx.loader.entries()`，跳过结构性的 group 行，再按 Loader 顺序返回其余条目，并且只包含 Loader 条目 id、模块标识、有效启用状态、当前根 Fiber 阶段，以及该条目是否被部署保护、不允许切换。阶段为 `pending`、`loading`、`active`、`failed` 或 `unloading`；条目没有存活的根 Fiber 时则为 `null`。该快照只表示调用当下：Loader 仍是唯一的生命周期权威，本包不拥有缓存、历史、来源模型或事件流。

`setEnabled` 通过 Loader 的热重载原语（`Entry.update({ disabled })`）立即应用某个条目的启用状态，然后把该决定写入受管理的开关文档 `plugin-toggles.json`：它写在 profile 根配置（`ctx.baseUrl`）旁边，以 boot 补丁层所定位的行 id 为键（回退到完整条目 id）。运行时的状态迁移才是提交点：文档在 update 成功之后才被重写，写入失败会被报告，但不会回滚已生效的运行时状态。文档不可读时按空文档处理，损坏的文件不会卡死网关；下一次成功的切换会重写它。与当前状态一致的请求会跳过 Loader 调用，只做持久化。

`Config.protected` 列出 `setEnabled` 拒绝切换的行 id 或完整条目 id；profile 树在 include 载体下组合，完整条目 id 会带上树前缀（如 `include:webserver`），匹配同时接受两种形式。web-app bundle 保护其 Web 界面提供服务所必需的插件。拒绝时抛出带稳定错误码的 `PluginInventoryError`：`PLUGIN_ENTRY_NOT_FOUND`、`PLUGIN_PROTECTED` 或 `PLUGIN_TOGGLE_FAILED`。

启动时，[`app-boot`](../../boot/app-boot/README.md) 读取开关文档，并把它作为一个补丁层组合在 profile 的 `cordis.patch.yml` 之后、home 级补丁文件之前，因此记录的开关在重启后仍然生效，而显式的 home 覆盖仍然优先。

公开 payload 类型位于 `./types`，Typert 生成由 `./typert` 与 `./remote` 导出的 Host 和 Client Remote 产物。该服务仅供 Remote 使用，不声明同进程 Cordis `Context` merge；Client 包通过显式的 [`api-remotes`](../../api/remotes/README.md) 组合消费它，而不导入 Host 实现。

## 模型体验

无：这个仅限 Host 的清单不注册提示词、工具、消息或提供方请求。

#### KV Cache 影响

无；本包从不组装模型输入。

## 已知限制与暂缓事项

- **仅表示调用当下** —— 结果不包含持久的失败历史或订阅；只要不存在存活的根 Fiber，就会报告 `null`，而不区分其原因。
- **无来源信息** —— 服务不识别条目由哪个 bundle、profile 或 override 引入。
- **开关在启动时生效** —— 网关不监视 `plugin-toggles.json`；手工修改在下一次启动或用户补丁重组时生效。
