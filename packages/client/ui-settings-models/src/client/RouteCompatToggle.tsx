/**
 * One route-level gateway-compatibility switch shared by the pi-ai editor and
 * creation cards: a labeled checkbox whose checked state stores an explicit
 * `false`. Unchecked stores nothing at all, leaving pi-ai's own endpoint
 * detection in force — the page never asserts the affirmative claim, because
 * the only switch a deployment ever needs by hand is the disabling one.
 *
 * @module dsh-client-ui-settings-models/RouteCompatToggle
 */

import type { ReactNode } from 'react'
import styles from './ModelsSection.module.css'

/** Props of {@link RouteCompatToggle}. */
export interface RouteCompatToggleProps {
  /** Whether the disabling override is stored for this switch. */
  off: boolean
  /** Disable the control alongside the rest of the card. */
  disabled: boolean
  /** Card copy naming the switch; also its accessible name. */
  label: string
  /** Card copy explaining what checking does; the control's tooltip. */
  hint: string
  /** Store or withdraw the override for this switch. */
  onToggle(next: boolean): void
}

/**
 * Render one labeled checkbox storing a `false` wire-compatibility override.
 * @param props - the switch's current state and its toggle callback.
 * @returns the checkbox field.
 */
export function RouteCompatToggle(props: RouteCompatToggleProps): ReactNode {
  return (
    <label className={styles['modelField']} title={props.hint}>
      <span className={styles['modelFieldLabel']}>{props.label}</span>
      <input
        type="checkbox"
        checked={props.off}
        disabled={props.disabled}
        aria-label={props.label}
        onChange={(event) => { props.onToggle(event.target.checked) }}
      />
    </label>
  )
}
