/** Section copy for the vision-bridge settings card. */
export const en = {
  section: 'Vision bridge',
  backendProvider: 'Backend route',
  backendModel: 'Vision model',
  prompt: 'Baseline prompt',
  promptPlaceholder: 'Used when analyze_image is called without a specific question.',
} as const

export type VisionBridgeLocaleKey = keyof typeof en

export const zh: { [Key in VisionBridgeLocaleKey]: string } = {
  section: '视觉桥接',
  backendProvider: '后端路由',
  backendModel: '视觉模型',
  prompt: '基线提问',
  promptPlaceholder: 'analyze_image 未带具体问题时使用。',
}
