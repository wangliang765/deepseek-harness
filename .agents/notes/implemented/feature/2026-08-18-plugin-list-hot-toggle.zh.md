# Agent Note: 插件列表热启用/停用

Status: implemented

[English](2026-08-18-plugin-list-hot-toggle.md) | 中文

## 问题

Web 设置的**插件列表**标签页把每个 Loader 条目的启停状态显示为只读标签。要改变它，只能手工编辑 profile 的 `cordis.patch.yml` 再重启——尽管 Cordis Loader 早已提供一等公民的热重载原语 `Entry.update({ disabled })`，可以在不影响相邻条目的前提下 dispose 或重新挂载单个条目的 fiber。部署方也没有办法保护那些一旦被移除、执行切换的界面本身就会随之损坏的条目。

## 决策

plugin-inventory 网关从只读投影扩展为切换权威，每个决定都以受管理的组合层持久化。

**`pluginInventory.setEnabled(entryId, enabled)` 立即应用状态迁移。** 该 Remote 找到指名的非 group Loader 条目，拒绝未知 id（`PLUGIN_ENTRY_NOT_FOUND`）与受保护条目（`PLUGIN_PROTECTED`），否则调用 `Entry.update({ disabled: true })` 停用、或 `Entry.update({ disabled: null })` 启用——`null` 会删除该键，因此重新启用会重新导入并启动插件，其组合配置保持完整。与当前启停状态一致的请求跳过 Loader 调用。Loader 的拒绝被包装为 `PLUGIN_TOGGLE_FAILED`；运行时的状态迁移是提交点，其后的文档写入失败只会被报告，而不会回滚已生效的运行时状态。

**保护列表是经过校验的 `Config`，由界面自行拥有。** `PluginInventoryGateway.Config.protected` 列出 Remote 拒绝切换的行 id 或完整条目 id；匹配同时接受两种形式，因为在 include 载体下组合的条目带有树前缀（`include:webserver`），而补丁以裸行 id 为目标。web-app 组合包行保护 Web 界面提供服务所必需的十个插件：`webserver`、`web-startup`、`web-runtime`、`api-gateway`、`connection`、`api-remotes`、`modules`、`client-runtime`、`cordis-host-runner`、`cordis-client-runner`。部署方通过自己的补丁层扩大或收窄该列表。

**决定以 `plugin-toggles.json` 持久化，由机器写入 profile 根配置旁边。** 文档把行 id 映射到显式的启用布尔值，在每次成功切换后重写；文档不可读时按空文档处理，损坏的文件不会卡死网关，下一次成功的切换会重写它。

**启动时把开关组合为独立的补丁层。** app-boot 的 `loadTogglesPatches` 把文档读取为按 id 定位、携带 `disabled` 的补丁，应用在 profile 的 `cordis.patch.yml` 之后、home 级补丁文件与 `--patch` overlay 之前，因此记录的开关优先于 profile 补丁层，而显式的用户覆盖仍然优先。用户补丁的实时重组会重新读取同一层，`--dump-config` 也会渲染它。文档缺失或不可读时不贡献任何补丁，至多输出一条警告；它绝不能把启动锁死。

**插件列表标签页为每个条目渲染一个开关。** 切换通过既有的 Remote 组合调用 `setEnabled`，成功后就地更新已挂载快照中的对应条目，失败时显示通用失败状态，其重试会重新读取列表。受保护条目显示本地化标签，且开关不可用。

## 考虑过的替代方案

**用 settings 命名空间表示启停。** [Web 插件配置 seam](2026-08-10-web-plugin-configuration.md) 编辑的是插件的 `config` 值；`disabled` 是 Loader 条目元数据，决定插件是否挂载。命名空间由插件自己的 fiber 注册，而停用的条目已经失去了自己的 fiber——插件无法拥有移除它自己的那个开关。条目状态还横跨整棵 Loader 树，而命名空间只是单个插件的文档。

**直接改写用户的 `cordis.patch.yml`。** 用户层归用户所有：响亮失败的解析（空文件会抛错）、HMR 重组、整体替换配置的语义都假定作者是人。机器写入会与这些设定逐一冲突，而且开关要想位于显式 home 覆盖之上，只能靠破坏层次顺序。独立的受管理文档保持所有权清晰，并且在构造上就组合在用户覆盖之下。

**在运行时监视 `plugin-toggles.json`。** 网关已经通过 `Entry.update` 拥有实时真相；文件监视器会让文档成为第二个生命周期权威，并与写入它的那次切换本身竞争。手工修改在下一次启动或用户补丁重组时生效——这正是组合层合法的生效时机。

**删除行而不是停用它。** 停用保留行的身份、配置与位置，重新启用时恢复的正是部署组合出的内容。删除则需要重新插入原始行，而对由组合包 `insert` 引入的条目，网关无法重构出该行。

## 后果

Web 设置用户可以用一个开关停用或重新启用任何不受保护的插件；改动立即生效、在重启后保留，`--dump-config` 会显示承载它的开关层。

各错误码（`PLUGIN_PROTECTED` 及其同类）到达浏览器时表现为普通的载体失败：消息会传播，但 api-proxy 层尚未把这些错误码映射为类型化的客户端错误，因此标签页对它们统一报告一种通用失败状态。

开关层是又一个组合来源：当某个条目的开关与 home 覆盖不一致时，结果取覆盖值——用户的显式文件凭借层次顺序（而非时间戳）优先于受管理文档。

## 测试

网关 spec 固化停用/重新启用往返、幂等性、受保护与未知条目的拒绝、以行 id 为键的持久化以及错误类型。app-boot spec 固化 `loadTogglesPatches`：文件缺失、到 `disabled` 补丁的投影、非布尔值跳过、文档不可读时的警告。组件 spec 固化开关往返、受保护标签与不可用控件，以及重新读取列表的失败重试。组装后的浏览器验证由 web e2e 通道与 PR 录制的 GIF 承担。
