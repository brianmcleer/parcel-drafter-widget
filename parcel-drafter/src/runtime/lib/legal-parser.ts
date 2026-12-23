/**
 * Reads a pasted metes and bounds description into traverse courses.
 *
 * Pure text work: no Experience Builder or Maps SDK imports, so it is unit
 * tested with the node --test loader (tests/legal-parser.test.cjs).
 *
 * The reader is deliberately cautious. It never guesses silently: every
 * assumption it makes is recorded as a note on the course, and a course it
 * cannot read is returned as 'manual' with the original words so a person can
 * type it by hand. Nothing here draws or saves; the widget shows the result in
 * a review table first.
 */

export type CourseStatus = 'ok' | 'check' | 'manual'

/** Why a course needs a second look. Each code has a translated sentence in the widget. */
export type CourseNote =
  | 'cardinal'          // "thence North 100 feet": bearing taken as due N/S/E/W
  | 'unitAssumed'       // no unit after the distance: the plan unit is used
  | 'multipleDistances' // more than one distance in the call: the first is used
  | 'moreOrLess'        // "more or less"
  | 'decimalSeconds'    // seconds had decimals: entered as decimal degrees
  | 'chordComputed'     // chord length worked out from radius and arc (or central angle)
  | 'arcComputed'       // arc length worked out from radius and chord (or central angle)
  | 'chordBearingComputed' // no chord bearing given: worked out as a tangent curve
  | 'directionInferred' // no "to the right/left": taken from the turn of the chord
  | 'noBearing'         // no bearing found
  | 'noDistance'        // no distance found
  | 'noRadius'          // a curve with no radius
  | 'noDirection'       // a curve whose side could not be worked out
  | 'badAngle'          // degrees, minutes or seconds out of range
  | 'curveTooShort'     // chord longer than the diameter

export type DeedUnit = 'ft' | 'm' | 'ch' | 'rd' | 'lk' | 'va' | ''

export interface ParsedCourse {
  /** The words this course was read from, trimmed. */
  raw: string
  kind: 'line' | 'curve'
  status: CourseStatus
  notes: CourseNote[]
  /** True for calls between "Commencing" and the Point of Beginning. */
  isTie: boolean
  /** Bearing in the widget's own entry format (N45-30-00E or N45.508333E). For a curve this is the chord bearing. */
  bearing: string
  /** North azimuth in decimal degrees, or null when no bearing was read. */
  azimuth: number | null
  /** Line length, in `unit`. For a curve see chord and arc. */
  distance: number | null
  /** Unit the deed used. '' means none was written and the plan unit applies. */
  unit: DeedUnit
  /** Curves only. Positive is a curve to the right, negative to the left (the widget's convention). */
  radius: number | null
  chord: number | null
  arc: number | null
}

export interface ParsedDescription {
  courses: ParsedCourse[]
  /** "containing 1.25 acres": the number and the unit word as written, when found. */
  statedArea: { value: number, unit: string } | null
  /** True when the text says "Commencing" and a Point of Beginning was found after it. */
  hasTie: boolean
  /** True when the input was cut at MAX_INPUT characters. */
  truncated: boolean
}

export const MAX_INPUT = 60000

// ------------------------------------------------------------------ text prep

/** Curly quotes, primes and odd spaces become their plain forms so one set of patterns reads every source. */
export function normalizeText (raw: string): string {
  return String(raw ?? '')
    .replace(/[\u2018\u2019\u2032\u00B4`]/g, "'")
    .replace(/[\u201C\u201D\u2033]/g, '"')
    .replace(/''/g, '"')
    .replace(/[\u00BA\u02DA]/g, '\u00B0')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u00A0\u2007\u202F\t\r\n]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim()
}

const NUM = '(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?|\\.\\d+)'
const UNIT = "(feet|foot|ft\\.?|'|meters?|metres?|m\\.?(?![a-z])|chains?|chs?\\.?(?![a-z])|rods?|rds?\\.?(?![a-z])|poles?|perch(?:es)?|links?|lks?\\.?(?![a-z])|varas?|vrs?\\.?(?![a-z]))"

function toNumber (s: string): number {
  return Number(String(s).replace(/,/g, ''))
}

function unitOf (word: string | undefined): DeedUnit {
  if (!word) return ''
  const w = word.toLowerCase().replace(/\./g, '')
  if (w === "'" || w === 'feet' || w === 'foot' || w === 'ft') return 'ft'
  if (w === 'm' || w.startsWith('met')) return 'm'
  if (w.startsWith('ch')) return 'ch'
  if (w.startsWith('rod') || w.startsWith('rd') || w.startsWith('pole') || w.startsWith('perch')) return 'rd'
  if (w.startsWith('link') || w.startsWith('lk')) return 'lk'
  if (w.startsWith('vara') || w.startsWith('vr')) return 'va'
  return ''
}

// ------------------------------------------------------------------- bearings

interface FoundBearing { azimuth: number, text: string, index: number, length: number, decimalSeconds: boolean, bad: boolean }

// N 45°30'15" E, North 45 degrees 30 minutes East, N45-30-15E, S. 0°02' W., N 45.5° E
const BEARING_RE = new RegExp(
  '\\b(n|s|north|south)\\.?\\s*' +
  '(\\d{1,3}(?:\\.\\d+)?)\\s*(?:\\u00B0|deg(?:rees?)?\\.?|-|\\s)\\s*' +
  "(?:(\\d{1,2})\\s*(?:'|min(?:utes?)?\\.?|-|\\s)\\s*)?" +
  '(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:"|sec(?:onds?)?\\.?)?\\s*)?' +
  '(e|w|east|west)\\b\\.?',
  'gi'
)

function pad2 (n: number): string { return n < 10 ? '0' + n : String(n) }

function quadrantToAzimuth (ns: string, angle: number, ew: string): number {
  const n = ns === 'N'
  const e = ew === 'E'
  if (n && e) return angle
  if (!n && e) return 180 - angle
  if (!n && !e) return 180 + angle
  return (360 - angle) % 360
}

/** Bearing text in the entry format the traverse grid already accepts. */
export function formatBearing (azimuth: number, useDecimal = false): string {
  const az = ((azimuth % 360) + 360) % 360
  let ns: string, ew: string, angle: number
  if (az <= 90) { ns = 'N'; ew = 'E'; angle = az } else if (az <= 180) { ns = 'S'; ew = 'E'; angle = 180 - az } else if (az < 270) { ns = 'S'; ew = 'W'; angle = az - 180 } else { ns = 'N'; ew = 'W'; angle = 360 - az }
  if (useDecimal) return `${ns}${angle.toFixed(6)}${ew}`
  let totalSeconds = Math.round(angle * 3600)
  if (totalSeconds > 90 * 3600) totalSeconds = 90 * 3600
  const d = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds - d * 3600) / 60)
  const s = totalSeconds - d * 3600 - m * 60
  return `${ns}${d}-${pad2(m)}-${pad2(s)}${ew}`
}

function findBearings (text: string): FoundBearing[] {
  const out: FoundBearing[] = []
  BEARING_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = BEARING_RE.exec(text)) !== null) {
    const ns = m[1].charAt(0).toUpperCase()
    const ew = m[5].charAt(0).toUpperCase()
    const degText = m[2]
    const hasMin = m[3] !== undefined
    const hasSec = m[4] !== undefined
    const deg = Number(degText)
    const min = hasMin ? Number(m[3]) : 0
    const sec = hasSec ? Number(m[4]) : 0
    const decimalDegrees = degText.includes('.')
    // "N 45.5 30 E" is not a bearing anyone writes; treat it as unreadable.
    let bad = (decimalDegrees && (hasMin || hasSec)) || min >= 60 || sec >= 60
    const angle = deg + min / 60 + sec / 3600
    if (angle > 90) bad = true
    const decimalSeconds = hasSec && !Number.isInteger(sec)
    const azimuth = quadrantToAzimuth(ns, Math.min(angle, 90), ew)
    out.push({
      azimuth,
      text: formatBearing(azimuth, decimalDegrees || decimalSeconds),
      index: m.index,
      length: m[0].length,
      decimalSeconds,
      bad
    })
  }
  return out
}

const CARDINAL_RE = /^(?:and\s+)?(?:continuing\s+|running\s+|run\s+)?(?:due\s+)?(north|south|east|west)\b(?!\s*(?:line|side|boundary|right|margin|edge|corner|half|quarter|\d+\s*(?:\u00B0|deg|-)))/i
const CARDINAL_AZIMUTH: { [k: string]: number } = { north: 0, east: 90, south: 180, west: 270 }

// ------------------------------------------------------------------ distances

interface FoundDistance { value: number, unit: DeedUnit, index: number }

const CHAIN_LINK_RE = new RegExp(NUM + '\\s*chains?\\s*(?:,|and)?\\s*' + NUM + '\\s*links?', 'gi')
const DIST_RE = new RegExp(NUM + '\\s*' + UNIT, 'gi')

/** Distances with a unit, in reading order. "5 chains and 20 links" comes back as one distance of 5.2 chains. */
function findDistances (text: string): FoundDistance[] {
  const out: FoundDistance[] = []
  let work = text
  CHAIN_LINK_RE.lastIndex = 0
  let m: RegExpExecArray | null
  while ((m = CHAIN_LINK_RE.exec(text)) !== null) {
    out.push({ value: toNumber(m[1]) + toNumber(m[2]) / 100, unit: 'ch', index: m.index })
    work = work.slice(0, m.index) + ' '.repeat(m[0].length) + work.slice(m.index + m[0].length)
  }
  DIST_RE.lastIndex = 0
  while ((m = DIST_RE.exec(work)) !== null) {
    out.push({ value: toNumber(m[1]), unit: unitOf(m[2]), index: m.index })
  }
  return out.sort((a, b) => a.index - b.index)
}

/** Blank out a span so later patterns do not read it again, keeping every index in place. */
function blank (text: string, index: number, length: number): string {
  return text.slice(0, index) + ' '.repeat(length) + text.slice(index + length)
}

// --------------------------------------------------------------------- curves

const ANGLE = '(\\d{1,3}(?:\\.\\d+)?)\\s*(?:\\u00B0|deg(?:rees?)?\\.?|-)\\s*(?:(\\d{1,2})\\s*(?:\'|min(?:utes?)?\\.?|-)\\s*)?(?:(\\d{1,2}(?:\\.\\d+)?)\\s*(?:"|sec(?:onds?)?\\.?)?)?'
const DELTA_RE = new RegExp('(?:central\\s+angle|delta(?:\\s+angle)?|\\u0394|\\bD)\\s*(?:of|=|:)?\\s*' + ANGLE, 'i')
const RADIUS_RE = new RegExp('(?:radius|\\bR)\\s*(?:of|=|:|is)?\\s*' + NUM + '\\s*' + UNIT + '?', 'i')
const RADIUS_AFTER_RE = new RegExp(NUM + '\\s*' + UNIT + '?\\s*radius', 'i')
const ARC_RE = new RegExp('(?:arc\\s*(?:length|distance)?|\\bL|length)\\s*(?:of|=|:|is)?\\s*' + NUM + '\\s*' + UNIT + '?', 'i')
const ARC_ALONG_RE = new RegExp(NUM + '\\s*' + UNIT + '?\\s*(?:,\\s*)?along\\s+(?:the\\s+)?(?:arc\\s+of\\s+)?(?:a|said|the)\\s+(?:[a-z-]+\\s+){0,3}?curve', 'i')
const CHORD_LEN_RE = new RegExp('(?:chord\\s*(?:length|distance)?|\\bCH|\\bLC)\\s*(?:of|=|:|is)?\\s*' + NUM + '\\s*' + UNIT + '?', 'i')
const CHORD_BEARS_RE = /(?:chord|\bCB|\bCHB)\b/i
const SIDE_RE = /\bto\s+the\s+(right|left)\b|\b(right|left)\s*[- ]hand\b|\bcurv(?:e|ing)\s+(right|left)\b/i

function angleOf (m: RegExpMatchArray, at: number): number | null {
  const deg = Number(m[at])
  const min = m[at + 1] !== undefined ? Number(m[at + 1]) : 0
  const sec = m[at + 2] !== undefined ? Number(m[at + 2]) : 0
  if (!isFinite(deg) || min >= 60 || sec >= 60) return null
  return deg + min / 60 + sec / 3600
}

/** Signed smallest turn from azimuth a to azimuth b, in degrees. Positive is clockwise (a right turn). */
function turn (a: number, b: number): number {
  let d = (b - a) % 360
  if (d > 180) d -= 360
  if (d <= -180) d += 360
  return d
}

// ------------------------------------------------------------------- one call

interface Context {
  /** Azimuth the previous course leaves on (its own bearing for a line, the out-tangent for a curve). */
  outTangent: number | null
}

function parseCall (rawCall: string, ctx: Context): ParsedCourse {
  const raw = rawCall.trim().replace(/[;,.\s]+$/, '')
  const notes: CourseNote[] = []
  const add = (n: CourseNote): void => { if (!notes.includes(n)) notes.push(n) }
  const course: ParsedCourse = {
    raw, kind: 'line', status: 'ok', notes, isTie: false, bearing: '', azimuth: null,
    distance: null, unit: '', radius: null, chord: null, arc: null
  }
  if (/\bmore\s+or\s+less\b/i.test(raw)) add('moreOrLess')

  const isCurve = /\bcurv(?:e|ing)\b|\barc\b|\bradius\b/i.test(raw) || /\bR\s*=/.test(raw)
  const bearings = findBearings(raw)
  let work = raw
  for (const b of bearings) work = blank(work, b.index, b.length)

  if (!isCurve) {
    let bearing = bearings[0]
    if (bearing) {
      if (bearing.bad) add('badAngle')
      if (bearing.decimalSeconds) add('decimalSeconds')
      course.azimuth = bearing.azimuth
      course.bearing = bearing.text
    } else {
      const c = CARDINAL_RE.exec(raw)
      if (c) {
        course.azimuth = CARDINAL_AZIMUTH[c[1].toLowerCase()]
        course.bearing = formatBearing(course.azimuth)
        add('cardinal')
        bearing = { azimuth: course.azimuth, text: course.bearing, index: c.index, length: c[0].length, decimalSeconds: false, bad: false }
      } else {
        add('noBearing')
      }
    }
    // The length is the first distance written after the bearing; before it when none follows.
    const after = bearing ? bearing.index + bearing.length : 0
    const distances = findDistances(work)
    const following = distances.filter(d => d.index >= after)
    const pick = following[0] ?? distances[0]
    if (pick) {
      course.distance = pick.value
      course.unit = pick.unit
      if (distances.length > 1) add('multipleDistances')
    } else if (bearing) {
      // "N89-15-30E 150.00": a bare number straight after the bearing.
      const bare = new RegExp('^[\\s,]*(?:a\\s+distance\\s+of\\s+|for\\s+|distance\\s+)?' + NUM + '(?![\\d\\u00B0])').exec(work.slice(after))
      if (bare) {
        course.distance = toNumber(bare[1])
        add('unitAssumed')
      } else {
        add('noDistance')
      }
    } else {
      add('noDistance')
    }
    if (course.azimuth !== null) ctx.outTangent = course.azimuth
  } else {
    course.kind = 'curve'
    parseCurve(raw, work, bearings, course, ctx, add)
  }

  const blocking: CourseNote[] = ['noBearing', 'noDistance', 'noRadius', 'noDirection', 'badAngle', 'curveTooShort']
  course.status = notes.some(n => blocking.includes(n)) ? 'manual' : (notes.length > 0 ? 'check' : 'ok')
  if (course.status === 'manual') ctx.outTangent = null
  return course
}

function parseCurve (raw: string, workIn: string, bearings: FoundBearing[], course: ParsedCourse, ctx: Context, add: (n: CourseNote) => void): void {
  let work = workIn
  const take = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(work)
    if (m) work = blank(work, m.index, m[0].length)
    return m
  }

  // Central angle first: its numbers must not be read as lengths.
  let delta: number | null = null
  const dm = take(DELTA_RE)
  if (dm) delta = angleOf(dm, 1)

  let unit: DeedUnit = ''
  const noteUnit = (w: string | undefined): void => { const u = unitOf(w); if (u && !unit) unit = u }

  let radius: number | null = null
  const rm = take(RADIUS_RE) ?? take(RADIUS_AFTER_RE)
  if (rm) { radius = toNumber(rm[1]); noteUnit(rm[2]) }

  let chord: number | null = null
  const cm = take(CHORD_LEN_RE)
  if (cm) { chord = toNumber(cm[1]); noteUnit(cm[2]) }

  let arc: number | null = null
  const am = take(ARC_ALONG_RE) ?? take(ARC_RE)
  if (am) { arc = toNumber(am[1]); noteUnit(am[2]) }

  // The chord bearing is the bearing written after the word chord (or CB); with one bearing and
  // no such word it is still the chord bearing unless the text calls it a tangent or radial line.
  let chordBearing: FoundBearing | undefined
  const chordWord = CHORD_BEARS_RE.exec(raw)
  if (chordWord) chordBearing = bearings.find(b => b.index > chordWord.index)
  if (!chordBearing && bearings.length === 1 && !/\b(?:tangent|radial|radius\s+point)\b/i.test(raw)) chordBearing = bearings[0]

  // "chord bears N 45°00'00" E 78.04 feet": the distance straight after the chord bearing.
  if (chord === null && chordBearing) {
    const tail = work.slice(chordBearing.index + chordBearing.length)
    const m = new RegExp('^[\\s,]*(?:a\\s+distance\\s+of\\s+|for\\s+)?' + NUM + '\\s*' + UNIT + '?').exec(tail)
    if (m) {
      chord = toNumber(m[1]); noteUnit(m[2])
      work = blank(work, chordBearing.index + chordBearing.length + m.index, m[0].length)
    }
  }
  // An arc written only as "a distance of 78.54 feet" somewhere else in the call.
  if (arc === null) {
    const rest = findDistances(work)
    if (rest.length > 0) { arc = rest[0].value; if (!unit) unit = rest[0].unit }
  }

  if (radius === null || !(radius > 0)) { add('noRadius'); course.unit = unit; return }

  if (chord === null && arc === null && delta !== null) {
    const rad = delta * Math.PI / 180
    arc = radius * rad
    chord = 2 * radius * Math.sin(rad / 2)
    add('arcComputed'); add('chordComputed')
  } else if (chord === null && arc !== null) {
    chord = 2 * radius * Math.sin(arc / (2 * radius))
    add('chordComputed')
  } else if (arc === null && chord !== null) {
    if (chord > 2 * radius) { add('curveTooShort'); course.unit = unit; return }
    arc = 2 * radius * Math.asin(chord / (2 * radius))
    add('arcComputed')
  }
  if (chord === null || arc === null) { add('noDistance'); course.unit = unit; return }
  if (chord > 2 * radius + 1e-9) { add('curveTooShort'); course.unit = unit; return }
  if (!unit) add('unitAssumed')

  const halfDelta = (arc / radius) * 90 / Math.PI // half the central angle, degrees

  // Which side: the words first, then the turn from the incoming line to the chord.
  let side: 1 | -1 | 0 = 0
  const sm = SIDE_RE.exec(raw)
  if (sm) side = (sm[1] ?? sm[2] ?? sm[3]).toLowerCase() === 'right' ? 1 : -1

  let azimuth: number | null = null
  if (chordBearing) {
    if (chordBearing.bad) add('badAngle')
    if (chordBearing.decimalSeconds) add('decimalSeconds')
    azimuth = chordBearing.azimuth
    course.bearing = chordBearing.text
    if (side === 0 && ctx.outTangent !== null) {
      const t = turn(ctx.outTangent, azimuth)
      if (Math.abs(t) > 0.01 && Math.abs(t) < 179.99) { side = t > 0 ? 1 : -1; add('directionInferred') }
    }
  } else if (side !== 0 && ctx.outTangent !== null) {
    // Tangent curve with no chord bearing: the chord leaves the incoming line by half the central angle.
    azimuth = (((ctx.outTangent + side * halfDelta) % 360) + 360) % 360
    course.bearing = formatBearing(azimuth)
    add('chordBearingComputed')
  } else {
    add('noBearing')
  }
  if (side === 0) add('noDirection')

  course.azimuth = azimuth
  course.unit = unit
  course.radius = side === 0 ? radius : side * radius
  course.chord = chord
  course.arc = arc
  course.distance = chord
  if (azimuth !== null && side !== 0) ctx.outTangent = (((azimuth + side * halfDelta) % 360) + 360) % 360
  else ctx.outTangent = null
}

// --------------------------------------------------------------- whole text

const POB_RE = /\b(?:true\s+)?point\s+of\s+beginning\b|\bP\.?\s?O\.?\s?B\b\.?|\bplace\s+of\s+beginning\b/i
const AREA_RE = new RegExp('contain(?:ing|s)\\s+(?:an\\s+area\\s+of\\s+)?(?:approximately\\s+|about\\s+)?' + NUM + '\\s*(acres?|ac\\.?|square\\s+feet|sq\\.?\\s*ft\\.?|hectares?|ha\\b|square\\s+met(?:er|re)s?|sq\\.?\\s*m\\.?)', 'i')

/** A piece with no bearing, no number and only closing words is not a course. */
function isFiller (call: string): boolean {
  if (findBearings(call).length > 0) return false
  if (CARDINAL_RE.test(call.trim())) return false
  const withoutArea = call.replace(AREA_RE, ' ')
  if (new RegExp(NUM + '\\s*' + UNIT, 'i').test(withoutArea)) return false
  return true
}

/**
 * Read a whole description. Calls are split on the word "thence"; a text with
 * no "thence" is split on semicolons and line breaks instead.
 */
export function parseLegalDescription (input: string): ParsedDescription {
  const original = String(input ?? '')
  const truncated = original.length > MAX_INPUT
  const source = truncated ? original.slice(0, MAX_INPUT) : original

  let pieces: string[]
  let preamble = ''
  if (/\bthence\b/i.test(source)) {
    // Everything before the first "thence" is the opening ("Beginning at ...", "Commencing at ...").
    pieces = normalizeText(source).split(/\bthence\b[\s,:;]*/i)
    preamble = pieces.shift() ?? ''
  } else {
    pieces = source.split(/[;\n]+/).map(normalizeText)
    if (/\b(?:commenc|beginning\s+at|begin\s+at)/i.test(pieces[0] ?? '')) preamble = pieces.shift() ?? ''
  }
  const startsWithCommencing = /\bcommenc/i.test(preamble)

  const areaMatch = AREA_RE.exec(normalizeText(source))
  const statedArea = areaMatch ? { value: toNumber(areaMatch[1]), unit: areaMatch[2].toLowerCase().replace(/\s+/g, ' ') } : null

  const ctx: Context = { outTangent: null }
  const courses: ParsedCourse[] = []
  let tieOpen = startsWithCommencing
  let hasTie = false

  for (const piece of pieces) {
    const call = piece.trim()
    if (!call) continue
    const namesPob = POB_RE.test(call)
    if (isFiller(call)) {
      if (namesPob && tieOpen) { tieOpen = false; hasTie = courses.length > 0 }
      continue
    }
    const course = parseCall(call, ctx)
    course.isTie = tieOpen
    courses.push(course)
    if (namesPob && tieOpen) { tieOpen = false; hasTie = true }
  }
  // "Commencing" with no Point of Beginning afterwards: nothing tells the tie from the boundary.
  if (tieOpen) for (const c of courses) c.isTie = false

  return { courses, statedArea, hasTie, truncated }
}

// ---------------------------------------------------------- hand-off helpers

export interface EntryValues { bearing: string, distance: string, radius: string }

const SUFFIX: { [k: string]: string } = { ft: 'ft', m: 'm', ch: 'ch', rd: 'rd', lk: 'lk', va: 'va' }

function lengthText (value: number, unit: DeedUnit, planUnit: 'meters' | 'feet' | 'uSSurveyFeet'): string {
  const n = String(Number(value.toFixed(4)))
  // A deed that says "feet" is read in the plan's own foot (international or US survey).
  if (unit === '' || (unit === 'ft' && planUnit !== 'meters') || (unit === 'm' && planUnit === 'meters')) return n
  return n + SUFFIX[unit]
}

/**
 * The three strings the traverse grid takes for a course, under the current plan settings.
 * Returns null for a course that still needs typing by hand.
 */
export function toEntryValues (
  course: ParsedCourse,
  planUnit: 'meters' | 'feet' | 'uSSurveyFeet',
  curveParameters: 'radiusAndChordLength' | 'radiusAndArcLength'
): EntryValues | null {
  if (course.status === 'manual' || !course.bearing) return null
  if (course.kind === 'line') {
    if (course.distance === null) return null
    return { bearing: course.bearing, distance: lengthText(course.distance, course.unit, planUnit), radius: '' }
  }
  if (course.radius === null || course.chord === null || course.arc === null) return null
  const length = curveParameters === 'radiusAndArcLength' ? course.arc : course.chord
  return {
    bearing: course.bearing,
    distance: lengthText(length, course.unit, planUnit),
    radius: lengthText(course.radius, course.unit, planUnit)
  }
}

/** Counts for the summary line above the review table. */
export function summarize (courses: ParsedCourse[]): { total: number, ok: number, check: number, manual: number } {
  const out = { total: courses.length, ok: 0, check: 0, manual: 0 }
  for (const c of courses) out[c.status]++
  return out
}
