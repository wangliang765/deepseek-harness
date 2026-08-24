// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DeepSeekModelsEditor } from '../src/client/DeepSeekModelsEditor.tsx'
import type { DeepSeekModelsEditorProps } from '../src/client/DeepSeekModelsEditor.tsx'
import { ModelListEditor } from '../src/client/ModelListEditor.tsx'
import type { ModelListEditorProps } from '../src/client/ModelListEditor.tsx'
import { en } from '../src/client/locales.ts'

afterEach(() => { cleanup() })

/** The single row of the latest onChange payload, for field-level asserts. */
function lastChangedRow(onChange: ReturnType<typeof vi.fn>): Record<string, unknown> {
  expect(onChange).toHaveBeenCalled()
  const models = onChange.mock.lastCall?.[0] as Array<Record<string, unknown>>
  return models[0]!
}

const LABEL = en.modelVision
const ADVANCED = en.modelAdvanced

function expandFirstRow(): void {
  fireEvent.click(screen.getByTitle(ADVANCED))
}

describe('DeepSeekModelsEditor vision toggle', () => {
  function renderEditor(models: readonly Record<string, unknown>[], disabled = false): { onChange: ReturnType<typeof vi.fn> } {
    const onChange = vi.fn()
    const props: DeepSeekModelsEditorProps = {
      models,
      overridden: true,
      defaultContextWindow: undefined,
      defaultMaxTokens: undefined,
      t: key => en[key],
      disabled,
      onChange,
      onReset: vi.fn(),
    }
    render(<DeepSeekModelsEditor {...props} />)
    expandFirstRow()
    return { onChange }
  }

  it('renders checked when the row declares image input', () => {
    renderEditor([{ id: 'm1', inputModalities: ['text', 'image'] }])
    const box = screen.getByLabelText(LABEL)
    expect(box).toHaveProperty('disabled', false)
    expect(box).toHaveProperty('checked', true)
  })

  it('renders unchecked when the row omits modalities', () => {
    renderEditor([{ id: 'm1' }])
    expect(screen.getByLabelText(LABEL)).toHaveProperty('checked', false)
  })

  it('checking stores the image-capable modality array', () => {
    const { onChange } = renderEditor([{ id: 'm1' }])
    fireEvent.click(screen.getByLabelText(LABEL))
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ inputModalities: ['text', 'image'] })])
  })

  it('unchecking removes the field so the adapter default applies', () => {
    const { onChange } = renderEditor([{ id: 'm1', inputModalities: ['text', 'image'] }])
    fireEvent.click(screen.getByLabelText(LABEL))
    expect(lastChangedRow(onChange)).not.toHaveProperty('inputModalities')
  })

  it('follows the row-level disabled state', () => {
    renderEditor([{ id: 'm1' }], true)
    expect(screen.getByLabelText(LABEL)).toHaveProperty('disabled', true)
  })
})

describe('ModelListEditor vision toggle (custom providers)', () => {
  function renderList(models: readonly Record<string, unknown>[], disabled = false): { onChange: ReturnType<typeof vi.fn> } {
    const onChange = vi.fn()
    const props: ModelListEditorProps = {
      models,
      overridden: true,
      onChange,
      onReset: vi.fn(),
      probe: { settingsNs: 'llm-pi-ai' },
      api: {} as ModelListEditorProps['api'],
      t: key => en[key],
      disabled,
    }
    render(<ModelListEditor {...props} />)
    expandFirstRow()
    return { onChange }
  }

  it('renders checked when the profile declares image input', () => {
    renderList([{ id: 'm1', input: ['text', 'image'] }])
    expect(screen.getByLabelText(LABEL)).toHaveProperty('checked', true)
  })

  it('checking writes the pi-ai input array', () => {
    const { onChange } = renderList([{ id: 'm1' }])
    fireEvent.click(screen.getByLabelText(LABEL))
    expect(onChange).toHaveBeenCalledWith([expect.objectContaining({ input: ['text', 'image'] })])
  })

  it('unchecking drops the field so route defaults apply', () => {
    const { onChange } = renderList([{ id: 'm1', input: ['text', 'image'] }])
    fireEvent.click(screen.getByLabelText(LABEL))
    expect(lastChangedRow(onChange)).not.toHaveProperty('input')
  })

  it('keeps unrelated fields an editor does not edit', () => {
    const { onChange } = renderList([{ id: 'm1', reasoningEffort: 'high' }])
    fireEvent.click(screen.getByLabelText(LABEL))
    const row = lastChangedRow(onChange)
    expect(row['reasoningEffort']).toBe('high')
    expect(row['input']).toEqual(['text', 'image'])
  })

  it('follows the card disabled state', () => {
    renderList([{ id: 'm1' }], true)
    expect(screen.getByLabelText(LABEL)).toHaveProperty('disabled', true)
  })
})
