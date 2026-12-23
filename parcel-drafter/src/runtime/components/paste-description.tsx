/** Paste a legal description: a text box, a Read button and a review table.
 *  Nothing is added to the traverse until the person presses Add, and a course
 *  the reader could not make out is listed but cannot be ticked.
 *  Accessibility: the text box and every tick box have names, the result count is
 *  announced (role=status), status is given in words as well as color, and the
 *  table is a real table with header cells (WCAG 1.3.1, 1.4.1, 3.3.2, 4.1.3). */
/** @jsx jsx */
import { React, jsx, css } from 'jimu-core'
import { Button, Checkbox, TextArea } from 'jimu-ui'
import {
  parseLegalDescription, summarize, toEntryValues,
  type ParsedCourse, type ParsedDescription, type CourseNote
} from '../lib/legal-parser'
import { type PlanSettings } from '../lib/bearing-utils'

export interface AcceptedCourse {
  bearing: string
  distance: string
  radius: string
  isTie: boolean
}

interface Props {
  planSettings: PlanSettings
  /** Translator for runtime strings: (key, values) => text. */
  t: (id: string, values?: { [key: string]: any }) => string
  onAdd: (courses: AcceptedCourse[], statedArea: ParsedDescription['statedArea']) => void
  onCancel: () => void
}

const NOTE_KEY: { [K in CourseNote]: string } = {
  cardinal: 'pasteNoteCardinal',
  unitAssumed: 'pasteNoteUnitAssumed',
  multipleDistances: 'pasteNoteMultipleDistances',
  moreOrLess: 'pasteNoteMoreOrLess',
  decimalSeconds: 'pasteNoteDecimalSeconds',
  chordComputed: 'pasteNoteChordComputed',
  arcComputed: 'pasteNoteArcComputed',
  chordBearingComputed: 'pasteNoteChordBearingComputed',
  directionInferred: 'pasteNoteDirectionInferred',
  noBearing: 'pasteNoteNoBearing',
  noDistance: 'pasteNoteNoDistance',
  noRadius: 'pasteNoteNoRadius',
  noDirection: 'pasteNoteNoDirection',
  badAngle: 'pasteNoteBadAngle',
  curveTooShort: 'pasteNoteCurveTooShort'
}

const style = css`
  margin: 8px 0;
  padding: 8px;
  border: 1px solid var(--sys-color-divider-secondary, var(--ref-palette-neutral-500));
  border-radius: 2px;
  background: var(--sys-color-surface-paper, transparent);
  .pd-paste-title { font-weight: 600; font-size: 13px; margin: 0 0 4px 0; }
  .pd-paste-hint { font-size: 12px; margin: 0 0 6px 0; color: var(--sys-color-surface-paper-text); }
  textarea { width: 100%; min-height: 96px; font-size: 12px; }
  .pd-paste-actions { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }
  .pd-paste-summary { font-size: 12px; margin: 8px 0 4px 0; }
  .pd-paste-scroll { max-height: 260px; overflow: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { text-align: left; vertical-align: top; padding: 4px 6px 4px 0; border-bottom: 1px solid var(--sys-color-divider-tertiary, var(--ref-palette-neutral-400)); }
  th { font-weight: 600; white-space: nowrap; }
  td.pd-paste-num { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .pd-paste-status { font-weight: 600; white-space: nowrap; }
  .pd-paste-status.ok { color: var(--sys-color-success-dark, var(--sys-color-success-main)); }
  .pd-paste-status.check { color: var(--sys-color-warning-dark, var(--sys-color-warning-main)); }
  .pd-paste-status.manual { color: var(--sys-color-error-dark, var(--sys-color-error-main)); }
  /* Notes sit on their own full-width row under the course, so they do not wrap a word at a time. */
  tr.pd-paste-has-detail > td { border-bottom: 0; padding-bottom: 0; }
  tr.pd-paste-detail > td { padding-top: 0; }
  .pd-paste-notes { margin: 2px 0 0 0; padding-left: 16px; }
  .pd-paste-raw { margin-top: 2px; font-style: italic; overflow-wrap: anywhere; }
`

export function PasteDescription (props: Props): React.ReactElement {
  const { t, planSettings } = props
  const [text, setText] = React.useState('')
  const [result, setResult] = React.useState<ParsedDescription | null>(null)
  const [picked, setPicked] = React.useState<boolean[]>([])
  const uid = React.useId()

  const read = (): void => {
    const parsed = parseLegalDescription(text)
    setResult(parsed)
    // Courses that read cleanly or with a note start ticked; the rest cannot be ticked.
    setPicked(parsed.courses.map(c => c.status !== 'manual'))
  }

  const courses: ParsedCourse[] = result?.courses ?? []
  const counts = summarize(courses)
  const pickedCount = picked.filter((on, i) => on && courses[i]?.status !== 'manual').length

  const add = (): void => {
    const out: AcceptedCourse[] = []
    courses.forEach((c, i) => {
      if (!picked[i]) return
      const v = toEntryValues(c, planSettings.distanceAndLengthUnits, planSettings.circularCurveParameters)
      if (v) out.push({ ...v, isTie: c.isTie })
    })
    props.onAdd(out, result?.statedArea ?? null)
  }

  const lengthCell = (c: ParsedCourse): string => {
    const v = toEntryValues(c, planSettings.distanceAndLengthUnits, planSettings.circularCurveParameters)
    return v ? v.distance : ''
  }
  const radiusCell = (c: ParsedCourse): string => {
    const v = toEntryValues(c, planSettings.distanceAndLengthUnits, planSettings.circularCurveParameters)
    return v ? v.radius : ''
  }

  return (
    <div css={style} role='group' aria-labelledby={`${uid}-title`}>
      <h3 className='pd-paste-title' id={`${uid}-title`}>{t('pasteTitle')}</h3>
      <p className='pd-paste-hint' id={`${uid}-hint`}>{t('pasteHint')}</p>
      <TextArea
        value={text}
        aria-label={t('pasteBoxLabel')}
        aria-describedby={`${uid}-hint`}
        placeholder={t('pastePlaceholder')}
        spellCheck={false}
        onChange={(evt: any) => { setText(evt.target.value) }}
      />
      <div className='pd-paste-actions'>
        <Button size='sm' type='primary' disabled={text.trim() === ''} onClick={read}>{t('pasteRead')}</Button>
        <Button size='sm' type='secondary' onClick={props.onCancel}>{t('pasteClose')}</Button>
      </div>

      <div className='pd-paste-summary' role='status' aria-live='polite'>
        {result && courses.length === 0 && t('pasteNoneFound')}
        {result && courses.length > 0 && t('pasteSummary', { total: counts.total, ok: counts.ok, check: counts.check, manual: counts.manual })}
        {result?.truncated && ' ' + t('pasteTruncated')}
      </div>

      {courses.length > 0 && (
        <div>
          <div className='pd-paste-scroll'>
            <table>
              <caption className='sr-only'>{t('pasteTableCaption')}</caption>
              <thead>
                <tr>
                  <th scope='col'><span className='sr-only'>{t('pasteColAdd')}</span></th>
                  <th scope='col'>{t('pasteColNumber')}</th>
                  <th scope='col'>{t('pasteColBearing')}</th>
                  <th scope='col'>{t('pasteColLength')}</th>
                  <th scope='col'>{t('pasteColRadius')}</th>
                  <th scope='col'>{t('pasteColStatus')}</th>
                </tr>
              </thead>
              <tbody>
                {courses.map((c, i) => {
                  const hasDetail = c.notes.length > 0 || c.status !== 'ok'
                  return (
                  <React.Fragment key={i}>
                  <tr className={hasDetail ? 'pd-paste-has-detail' : undefined}>
                    <td>
                      <Checkbox
                        checked={!!picked[i] && c.status !== 'manual'}
                        disabled={c.status === 'manual'}
                        aria-label={t('pasteAddCourse', { number: i + 1 })}
                        onChange={(evt: any) => {
                          const next = picked.slice()
                          next[i] = evt.target.checked
                          setPicked(next)
                        }}
                      />
                    </td>
                    <td className='pd-paste-num'>{i + 1}{c.isTie ? ` (${t('pasteTie')})` : ''}</td>
                    <td className='pd-paste-num'>{c.bearing}</td>
                    <td className='pd-paste-num'>{lengthCell(c)}</td>
                    <td className='pd-paste-num'>{radiusCell(c)}</td>
                    <td>
                      <span className={`pd-paste-status ${c.status}`}>
                        {c.status === 'ok' ? t('pasteStatusOk') : c.status === 'check' ? t('pasteStatusCheck') : t('pasteStatusManual')}
                      </span>
                    </td>
                  </tr>
                  {hasDetail && (
                    <tr className='pd-paste-detail'>
                      <td />
                      <td colSpan={5}>
                        {c.notes.length > 0 && (
                          <ul className='pd-paste-notes'>
                            {c.notes.map(n => <li key={n}>{t(NOTE_KEY[n])}</li>)}
                          </ul>
                        )}
                        {c.status !== 'ok' && <div className='pd-paste-raw'>{c.raw}</div>}
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className='pd-paste-actions'>
            <Button size='sm' type='primary' disabled={pickedCount === 0} onClick={add}>
              {t('pasteAdd', { count: pickedCount })}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
