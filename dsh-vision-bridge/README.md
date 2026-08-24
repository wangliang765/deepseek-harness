# dsh-vision-bridge

DeepSeek Harness 工具插件：给**纯文本模型一双眼睛**。注册 `analyze_image(file_path, prompt?)` 工具——把图片文件交给配置的视觉路由做一次性分析，**只把文字结论写回上下文**。

文本模型的工作流由此变为：发现需要看图 → 调 `analyze_image` 附带具体问题 → 拿到文字描述继续推理。会话日志里不产生任何图像块，纯文本路由零风险。

## 与原生视觉的区别

- 原生方式（目录勾视觉 / 选官方视觉模型）：模型直接看图，适合"这个会话本来就要多模态"
- 本插件：主脑保持文本模型不动，按需单张委托，适合"偶尔碰到截图/图表"

## 后端配置

默认指向官方视觉路由（`deepseek-official` / `deepseek-v4-flash-vision-exp`），**零配置可用**——前提是该模型在 Models 页勾了视觉（或用默认目录自带的声明）。

可在 `dsh-vision-bridge` 设置节热切换任意已注册路由：

```yaml
backendProvider: deepseek-official
backendModel: deepseek-v4-flash-vision-exp
prompt: 请描述这张图片的关键内容。
```

## 已知边界

- 只接受磁盘路径（PNG/JPEG/WebP/GIF）；聊天框粘贴的图片走附件通道，暂不在参数范围内
- 分析质量取决于所选后端；后端未声明视觉时工具以 `UNSUPPORTED_CONTENT` 明确拒绝并指路 Models 页
