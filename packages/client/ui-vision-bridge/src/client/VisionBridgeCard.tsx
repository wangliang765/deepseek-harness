/**
 * The vision-bridge settings card: three fields over the delegation tool's
 * backend route. Blank means inherit — the composition layer's value shows as
 * the placeholder until the user types an override, and clearing a field
 * returns it to that default through the scope's unset path.
 *
 * @module dsh-client-ui-vision-bridge/VisionBridgeCard
 */

import { useState } from 'react'
import type { ReactNode } from 'react'
import type {
  InjectFace,
  PropsLocale,
  PropsRuntime,
} from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the keyed slot's SlotMap row and owner-params contract.
import type {} from '@deepseek-ai/dsh-client-ui-settings-plugins/client'
import type {
  VisionBridgeFieldState,
  VisionBridgeInjectFace,
} from './vision-bridge-controller.ts'
import styles from './VisionBridgeCard.module.css'

type FieldName = 'backendProvider' | 'backendModel' | 'prompt'

/** Props of {@link VisionBridgeCard}, derived per the slot contract. */
export interface VisionBridgeCardProps extends
  PropsRuntime<'settings.plugin.item'>,
  PropsLocale<'dsh-vision-bridge'>,
  InjectFace<VisionBridgeInjectFace> {}

/** One committed-or-inherited text row with its own staged keystrokes. */
function field(
  name: FieldName,
  state: VisionBridgeFieldState,
  editing: ReadonlyMap<string, string>,
  label: string,
  placeholder: string,
  disabled: boolean,
  commit: (field: FieldName, text: string) => void,
  stage: (field: FieldName, text: string) => void,
): ReactNode {
  const typed = editing.get(name)
  return (
    <label className={styles['field']}>
      <span className={styles['fieldLabel']}>{label}</span>
      <input
        className={styles['input']}
        type="text"
        value={typed ?? (state.overridden ? state.value : '')}
        placeholder={state.overridden ? '' : state.value || placeholder}
        aria-label={label}
        disabled={disabled}
        onChange={(event) => { stage(name, event.target.value) }}
        onBlur={(event) => { commit(name, event.target.value) }}
      />
    </label>
  )
}

/**
 * Render the delegation backend form.
 * @param props - runtime seat, section copy, and the card's inject face.
 * @returns the settings card.
 */
export function VisionBridgeCard(props: VisionBridgeCardProps): ReactNode {
  const snap = props.useVisionBridge(snapshot => snapshot)
  const [editing, setEditing] = useState<ReadonlyMap<string, string>>(() => new Map())

  if (!snap.loaded) return null

  const stage = (name: FieldName, text: string): void => {
    setEditing(current => new Map(current).set(name, text))
  }
  const commit = (name: FieldName, text: string): void => {
    setEditing((current) => {
      const next = new Map(current)
      next.delete(name)
      return next
    })
    props.actions.commit(name, text)
  }

  return (
    <section className={styles['card']} aria-label={props.t('section')}>
      {field('backendProvider', snap.backendProvider, editing, props.t('backendProvider'), '', !snap.writable, commit, stage)}
      {field('backendModel', snap.backendModel, editing, props.t('backendModel'), '', !snap.writable, commit, stage)}
      {field('prompt', snap.prompt, editing, props.t('prompt'), props.t('promptPlaceholder'), !snap.writable, commit, stage)}
    </section>
  )
}
