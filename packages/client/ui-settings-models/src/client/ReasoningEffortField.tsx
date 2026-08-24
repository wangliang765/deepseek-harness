/**
 * The per-row thinking-level editor shared by the pi-ai model-catalog editors:
 * one checkbox per canonical pi-ai level plus a default-level select. Checking
 * levels writes the row's `reasoningEfforts` map — each checked level keyed by
 * its own name, so the wire spelling equals the level unless a hand-edited
 * `settings.yaml` said otherwise, which the editor preserves. Unchecking the
 * last level removes the whole field, because an empty declaration is refused
 * by resolution; unchecking the level named as the default clears that default
 * with it.
 *
 * @module dsh-client-ui-settings-models/ReasoningEffortField
 */

import type { ReactNode } from 'react'
import styles from './ModelsSection.module.css'

/**
 * The canonical pi-ai thinking levels in escalation order, `off` first as the
 * explicit "do not think" choice. Mirrors llm-pi-ai's `THINKING_LEVELS`; the
 * wire spellings stay inside the adapter, and this list only names what the
 * settings document may store.
 */
const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

/** One canonical level id. */
type ThinkingLevel = (typeof THINKING_LEVELS)[number]

/** The stored effort dict when it is an object rather than `false` or absent. */
function effortMap(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

/** Whether one level is offered by the stored value. */
export function offersLevel(efforts: unknown, level: ThinkingLevel): boolean {
  return effortMap(efforts)?.[level] !== undefined
}

/** Props of {@link ReasoningEffortField}. */
export interface ReasoningEffortFieldProps {
  /** The row's stored `reasoningEfforts` value: a dict, `false`, or absent. */
  efforts: unknown
  /** The row's stored default level, when one is set. */
  defaultLevel: string | undefined
  /** Disable every control alongside the rest of the row. */
  disabled: boolean
  /** Copy naming the group; also its accessible name. */
  label: string
  /** Copy explaining what checking does; the group's tooltip. */
  hint: string
  /** Copy naming the default select. */
  defaultLabel: string
  /**
   * Patch the row with both fields this editor owns, in one call. An entry
   * whose value is `undefined` clears that field from the profile — the same
   * convention the surrounding editor's patch applies.
   */
  onPatch(next: Record<string, unknown>): void
}

/**
 * Render the thinking-level checkboxes and the default-level select for one
 * catalog row.
 * @param props - the row's stored values and their replacement callback.
 * @returns the field group.
 */
export function ReasoningEffortField(props: ReasoningEffortFieldProps): ReactNode {
  const { efforts, defaultLevel, disabled, label, hint, defaultLabel } = props

  /** Add or remove one level, dropping an emptied map to "field removed". */
  const toggleLevel = (level: ThinkingLevel, next: boolean): void => {
    const current = effortMap(efforts)
    if (!next) {
      const remaining = Object.fromEntries(
        Object.entries(current ?? {}).filter(([key]) => key !== level),
      )
      // One patch carries both effects: two callbacks would each read the
      // same pre-toggle rows and the second write would drop the first's.
      props.onPatch({
        reasoningEfforts: Object.keys(remaining).length > 0 ? remaining : undefined,
        ...defaultLevel === level ? { reasoning: undefined } : {},
      })
      return
    }
    // A newly checked level maps to itself — except `off`, whose absence of a
    // value is the spelling that sends nothing (and disables thinking on the
    // deepseek dialect), which is what a picker user choosing Off means.
    const added = current ?? {}
    props.onPatch({ reasoningEfforts: { ...added, [level]: level === 'off' && added[level] === undefined ? null : level } })
  }

  const offered = THINKING_LEVELS.filter(level => offersLevel(efforts, level))

  return (
    <>
      <div className={styles['modelField']} role="group" aria-label={label} title={hint}>
        <span className={styles['modelFieldLabel']}>{label}</span>
        <div className={styles['effortChips']}>
          {THINKING_LEVELS.map(level => (
            <label key={level} className={styles['effortChip']}>
              <input
                type="checkbox"
                checked={offered.includes(level)}
                disabled={disabled}
                onChange={(event) => { toggleLevel(level, event.target.checked) }}
              />
              <span>{level}</span>
            </label>
          ))}
        </div>
      </div>
      <label className={styles['modelField']}>
        <span className={styles['modelFieldLabel']}>{defaultLabel}</span>
        <select
          className={`${styles['input']} ${styles['selectInput']}`}
          value={defaultLevel !== undefined && offered.includes(defaultLevel as ThinkingLevel) ? defaultLevel : ''}
          aria-label={defaultLabel}
          disabled={disabled}
          onChange={(event) => { props.onPatch({ reasoning: event.target.value === '' ? undefined : event.target.value }) }}
        >
          <option value="">—</option>
          {/* Only offered levels are selectable: resolution reports a default
              the exact model cannot take as no default at all, so writing one
              here would be a value nothing reads. */}
          {offered.map(level => <option key={level} value={level}>{level}</option>)}
        </select>
      </label>
    </>
  )
}
