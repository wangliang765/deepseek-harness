// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { VisionBridgeCard } from '../src/client/VisionBridgeCard.tsx'
import type { VisionBridgeCardProps } from '../src/client/VisionBridgeCard.tsx'
import type { VisionBridgeCardState } from '../src/client/vision-bridge-controller.ts'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-runtime/client'
import { en, type VisionBridgeLocaleKey } from '../src/client/locales.ts'

afterEach(() => { cleanup() })

function state(over: Partial<VisionBridgeCardState> = {}): VisionBridgeCardState {
  return {
    loaded: true,
    writable: true,
    backendProvider: { value: '', overridden: false },
    backendModel: { value: 'my-model', overridden: true },
    prompt: { value: '', overridden: false },
    ...over,
  }
}

function renderCard(state: VisionBridgeCardState, commit = vi.fn()) {
  const store = { getSnapshot: () => state, subscribe: () => () => {} } as unknown as SnapshotStore<VisionBridgeCardState>
  const props = {
    useVisionBridge: bindSnapshotSelector(store),
    t: (key: VisionBridgeLocaleKey) => en[key],
    actions: { commit },
    entryKey: 'dsh-vision-bridge',
  }
  render(<VisionBridgeCard {...(props as unknown as VisionBridgeCardProps)} />)
  return { commit }
}

describe('VisionBridgeCard', () => {
  it('shows inherited values as placeholders and overrides as values', () => {
    renderCard(state())
    expect((screen.getByLabelText(en.backendModel) as HTMLInputElement).value).toBe('my-model')
    expect((screen.getByLabelText(en.backendProvider) as HTMLInputElement).value).toBe('')
    expect(screen.getByLabelText(en.backendProvider)).toHaveProperty('placeholder', '')
  })

  it('renders nothing until the Host has answered', () => {
    renderCard(state({ loaded: false }))
    expect(screen.queryByLabelText(en.backendModel)).toBeNull()
  })

  it('commits a typed field on blur', () => {
    const commit = vi.fn()
    renderCard(state(), commit)
    const input = screen.getByLabelText(en.backendProvider)
    fireEvent.change(input, { target: { value: ' my-route ' } })
    fireEvent.blur(input)
    expect(commit).toHaveBeenCalledWith('backendProvider', ' my-route ')
  })

  it('disables every field when the deployment is read-only', () => {
    renderCard(state({ writable: false }))
    for (const label of [en.backendProvider, en.backendModel, en.prompt]) {
      expect(screen.getByLabelText(label)).toHaveProperty('disabled', true)
    }
  })
})
