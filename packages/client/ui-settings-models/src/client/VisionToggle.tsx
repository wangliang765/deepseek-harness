/**
 * The per-row vision switch shared by both model-catalog editors: one labeled
 * checkbox that declares image input for a single catalog row. Checking stores
 * the image-capable modality array under the editor's own field name;
 * unchecking removes the field so the row falls back to its provider's
 * default — text-only on every shipped route today.
 *
 * @module dsh-client-ui-settings-models/VisionToggle
 */

import type { ReactNode } from 'react'
import styles from './ModelsSection.module.css'

/**
 * Whether a row's stored modality value declares image input. Absent or
 * malformed values read as text-only, matching every adapter's undeclared
 * default.
 * @param value - the row's stored modality field value.
 * @returns whether image input is declared.
 */
export function declaresVision(value: unknown): boolean {
  return Array.isArray(value) && (value as unknown[]).includes('image')
}

/** Props of {@link VisionToggle}. */
export interface VisionToggleProps {
  /** Whether image input is declared for this row. */
  vision: boolean
  /** Disable the control alongside the rest of the row. */
  disabled: boolean
  /** Row copy naming the control; also its accessible name. */
  label: string
  /** Row copy explaining what checking does; the control's tooltip. */
  hint: string
  /** Declare or withdraw image input for this row. */
  onToggle(next: boolean): void
}

/**
 * Render one labeled checkbox declaring image input for a catalog row.
 * @param props - the row's current state and its toggle callback.
 * @returns the checkbox field.
 */
export function VisionToggle(props: VisionToggleProps): ReactNode {
  return (
    <label className={styles['modelField']} title={props.hint}>
      <span className={styles['modelFieldLabel']}>{props.label}</span>
      <input
        type="checkbox"
        checked={props.vision}
        disabled={props.disabled}
        aria-label={props.label}
        onChange={(event) => { props.onToggle(event.target.checked) }}
      />
    </label>
  )
}
