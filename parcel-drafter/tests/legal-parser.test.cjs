'use strict'
// The legal description reader: bearings, distances, units, curves, the tie to the
// Point of Beginning, and the hand-off to the traverse grid.
// Run from the widget folder:   node --test "tests/*.test.cjs"
const test = require('node:test')
const assert = require('node:assert/strict')
const { loadTs } = require('./helpers/load.cjs')

const p = loadTs('runtime/lib/legal-parser.ts')
const one = (text) => p.parseLegalDescription('Beginning at a point; thence ' + text).courses[0]
const near = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} is not within ${tol} of ${b}`)

// ---- bearings ------------------------------------------------------------------

test('reads the common ways a bearing is written', () => {
  const cases = [
    ['North 89\u00B015\'30" East, a distance of 150.00 feet', 'N89-15-30E', 89.258333],
    ['N 89\u00B015\'30" E 150.00 feet', 'N89-15-30E', 89.258333],
    ['N89-15-30E 150.00 ft', 'N89-15-30E', 89.258333],
    ['S. 0\u00B002\' W. along said line 660 feet', 'S0-02-00W', 180.033333],
    ['South 45 degrees 30 minutes 15 seconds West 20 feet', 'S45-30-15W', 225.504167],
    ['N 45\u00B0 W 10 feet', 'N45-00-00W', 315],
    ['S 10 20 30 E 12.5 feet', 'S10-20-30E', 169.658333],
    ['N 89\u00BA15\u203230\u2033 E 150.00 feet', 'N89-15-30E', 89.258333]
  ]
  for (const [text, bearing, az] of cases) {
    const c = one(text)
    assert.equal(c.bearing, bearing, text)
    near(c.azimuth, az, 1e-5)
    assert.equal(c.status, 'ok', text + ' ' + c.notes.join())
  }
})

test('decimal degrees and decimal seconds are entered as decimal degrees and flagged only for seconds', () => {
  const a = one('N 45.5\u00B0 E 100 feet')
  assert.equal(a.bearing, 'N45.500000E'); assert.equal(a.status, 'ok')
  const b = one('N 45\u00B030\'15.5" E 100 feet')
  assert.equal(b.bearing, 'N45.504306E'); assert.deepEqual(b.notes, ['decimalSeconds']); assert.equal(b.status, 'check')
})

test('angles out of range need typing by hand', () => {
  assert.equal(one('N 95\u00B000\'00" E 100 feet').status, 'manual')
  assert.equal(one('N 45\u00B075\'00" E 100 feet').status, 'manual')
  assert.ok(one('N 45\u00B075\'00" E 100 feet').notes.includes('badAngle'))
})

test('cardinal directions are read and flagged, but not "the north line of"', () => {
  const c = one('due East 50 feet')
  assert.equal(c.bearing, 'N90-00-00E'); assert.deepEqual(c.notes, ['cardinal']); assert.equal(c.status, 'check')
  assert.equal(one('South 100 feet').bearing, 'S0-00-00E')
  assert.equal(one('West 25 feet').bearing, 'N90-00-00W')
  assert.equal(one('North 10 feet').bearing, 'N0-00-00E')
  const d = one('along the north line of said Lot 4 a distance of 100 feet')
  assert.equal(d.status, 'manual'); assert.ok(d.notes.includes('noBearing'))
  assert.equal(one('northerly along said road 100 feet').status, 'manual')
})

// ---- distances -----------------------------------------------------------------

test('units: feet, meters, chains, rods, poles, links, varas', () => {
  const u = (t) => { const c = one('N 10\u00B000\'00" E ' + t); return [c.distance, c.unit] }
  assert.deepEqual(u('150.00 feet'), [150, 'ft'])
  assert.deepEqual(u("150.00'"), [150, 'ft'])
  assert.deepEqual(u('1,320.5 ft.'), [1320.5, 'ft'])
  assert.deepEqual(u('45.72 meters'), [45.72, 'm'])
  assert.deepEqual(u('45.72 m'), [45.72, 'm'])
  assert.deepEqual(u('4 chains'), [4, 'ch'])
  assert.deepEqual(u('12 rods'), [12, 'rd'])
  assert.deepEqual(u('12 poles'), [12, 'rd'])
  assert.deepEqual(u('50 links'), [50, 'lk'])
  assert.deepEqual(u('100 varas'), [100, 'va'])
})

test('chains and links together become one distance in chains', () => {
  const c = one('N 10\u00B000\'00" E 5 chains and 20 links to a stone')
  assert.equal(c.unit, 'ch'); near(c.distance, 5.2); assert.equal(c.status, 'ok')
})

test('a bare number after the bearing is used with a flag; no number is manual', () => {
  const c = one('N89-15-30E 150.00')
  assert.equal(c.distance, 150); assert.equal(c.unit, ''); assert.deepEqual(c.notes, ['unitAssumed'])
  const d = one('N 10\u00B000\'00" E to the centerline of the road')
  assert.equal(d.status, 'manual'); assert.ok(d.notes.includes('noDistance'))
})

test('several distances and "more or less" are flagged, the first after the bearing is used', () => {
  const c = one('N 10\u00B000\'00" E 150 feet, more or less, to a point 30 feet from the centerline')
  assert.equal(c.distance, 150); assert.equal(c.status, 'check')
  assert.ok(c.notes.includes('multipleDistances')); assert.ok(c.notes.includes('moreOrLess'))
  const d = one('a distance of 200 feet on a bearing of N 10\u00B000\'00" E')
  assert.equal(d.distance, 200)
})

test('minutes written with a tick are not read as feet', () => {
  const c = one('N 0\u00B030\' E 660 feet')
  assert.equal(c.bearing, 'N0-30-00E'); assert.equal(c.distance, 660); assert.equal(c.status, 'ok')
})

// ---- curves --------------------------------------------------------------------

test('a fully described curve: side, radius, arc and chord', () => {
  const c = one('along a curve to the right having a radius of 200.00 feet and an arc length of 78.54 feet, the chord of which bears North 45\u00B000\'00" East, 78.04 feet')
  assert.equal(c.kind, 'curve'); assert.equal(c.status, 'ok', c.notes.join())
  assert.equal(c.radius, 200); assert.equal(c.arc, 78.54); assert.equal(c.chord, 78.04); assert.equal(c.bearing, 'N45-00-00E'); assert.equal(c.unit, 'ft')
})

test('a curve to the left has a negative radius', () => {
  const c = one('78.54 feet along the arc of a curve to the left, radius 200.00 feet, chord bears S 10\u00B020\'30" W 78.04 feet')
  assert.equal(c.radius, -200); assert.equal(c.arc, 78.54); assert.equal(c.chord, 78.04); assert.equal(c.bearing, 'S10-20-30W')
})

test('plat style curve data', () => {
  const c = one('along a curve to the right R=200.00\', L=78.54\', CB=N45\u00B000\'00"E, CH=78.04\'')
  assert.equal(c.radius, 200); assert.equal(c.arc, 78.54); assert.equal(c.chord, 78.04); assert.equal(c.status, 'ok', c.notes.join())
})

test('missing chord or arc is worked out and flagged', () => {
  const a = one('along a curve to the right with a radius of 200 feet, an arc length of 78.54 feet, chord bearing N 45\u00B000\'00" E')
  near(a.chord, 2 * 200 * Math.sin(78.54 / 400), 1e-9); assert.ok(a.notes.includes('chordComputed')); assert.equal(a.status, 'check')
  const b = one('along a curve to the left with a radius of 200 feet, the chord of which bears N 45\u00B000\'00" E 78.04 feet')
  near(b.arc, 2 * 200 * Math.asin(78.04 / 400), 1e-9); assert.ok(b.notes.includes('arcComputed'))
})

test('central angle only: arc and chord come from the angle, and its numbers are not read as lengths', () => {
  const c = one('along a curve to the right, radius 200 feet, central angle of 22\u00B030\'00", chord bears N 45\u00B000\'00" E')
  near(c.arc, 200 * 22.5 * Math.PI / 180, 1e-9); near(c.chord, 400 * Math.sin(11.25 * Math.PI / 180), 1e-9)
  assert.equal(c.status, 'check')
})

test('a tangent curve with no chord bearing gets one from the line before it', () => {
  const r = p.parseLegalDescription('Beginning at a point; thence North 100 feet; thence along a curve to the right having a radius of 100 feet an arc distance of 157.08 feet; thence South 100 feet')
  const c = r.courses[1]
  assert.ok(c.notes.includes('chordBearingComputed')); assert.equal(c.status, 'check')
  near(c.azimuth, 45, 0.01); near(c.chord, 141.42, 0.01)
})

test('side is taken from the turn when the words do not say, and is manual with nothing to go on', () => {
  const r = p.parseLegalDescription('Beginning at a point; thence N 0\u00B000\'00" E 100 feet; thence along a curve with a radius of 100 feet, arc 50 feet, chord bears N 14\u00B019\'26" W 49.48 feet')
  assert.equal(r.courses[1].radius, -100); assert.ok(r.courses[1].notes.includes('directionInferred'))
  const alone = one('along a curve with a radius of 100 feet, arc 50 feet, chord bears N 14\u00B019\'26" W 49.48 feet')
  assert.equal(alone.status, 'manual'); assert.ok(alone.notes.includes('noDirection'))
})

test('curve problems that need typing by hand', () => {
  assert.ok(one('along a curve to the right 50 feet, chord bears N 1\u00B000\'00" E').notes.includes('noRadius'))
  assert.ok(one('along a curve to the right, radius 10 feet, chord bears N 1\u00B000\'00" E 50 feet').notes.includes('curveTooShort'))
})

// ---- whole descriptions --------------------------------------------------------

const DEED = `Commencing at the Northwest corner of Section 12, Township 1 South, Range 1 West;
thence S 89\u00B058'00" E along the north line of said Section 12 a distance of 660.00 feet;
thence S 0\u00B002'00" W 30.00 feet to the TRUE POINT OF BEGINNING;
thence S 89\u00B058'00" E 100.00 feet;
thence S 0\u00B002'00" W 150.00 feet;
thence N 89\u00B058'00" W 100.00 feet;
thence N 0\u00B002'00" E 150.00 feet to the Point of Beginning,
containing 0.34 acres, more or less.`

test('a whole deed: tie courses, boundary courses and stated area', () => {
  const r = p.parseLegalDescription(DEED)
  assert.equal(r.courses.length, 6)
  assert.deepEqual(r.courses.map(c => c.isTie), [true, true, false, false, false, false])
  assert.equal(r.hasTie, true)
  assert.deepEqual(r.statedArea, { value: 0.34, unit: 'acres' })
  assert.deepEqual(r.courses.map(c => c.bearing), ['S89-58-00E', 'S0-02-00W', 'S89-58-00E', 'S0-02-00W', 'N89-58-00W', 'N0-02-00E'])
  assert.deepEqual(r.courses.map(c => c.distance), [660, 30, 100, 150, 100, 150])
  assert.deepEqual(p.summarize(r.courses), { total: 6, ok: 5, check: 1, manual: 0 })
})

test('"Beginning at" has no tie; the point of beginning on its own line is not a course', () => {
  const r = p.parseLegalDescription('Beginning at a point; thence N 10\u00B000\'00" E 50 feet; thence S 80\u00B000\'00" E 50 feet; thence to the Point of Beginning. Containing 2,500 square feet.')
  assert.equal(r.courses.length, 2); assert.equal(r.hasTie, false)
  assert.ok(r.courses.every(c => !c.isTie))
  assert.deepEqual(r.statedArea, { value: 2500, unit: 'square feet' })
})

test('"Commencing" with no point of beginning marks nothing as a tie', () => {
  const r = p.parseLegalDescription('Commencing at a pin; thence N 10\u00B000\'00" E 50 feet; thence S 80\u00B000\'00" E 50 feet')
  assert.ok(r.courses.every(c => !c.isTie)); assert.equal(r.hasTie, false)
})

test('text with no "thence" splits on semicolons and lines', () => {
  const r = p.parseLegalDescription('N 10\u00B000\'00" E 50 feet\nS 80\u00B000\'00" E 50 feet; S 10\u00B000\'00" W 50 feet')
  assert.equal(r.courses.length, 3); assert.ok(r.courses.every(c => c.status === 'ok'))
})

test('empty, junk and oversized input do not throw', () => {
  assert.deepEqual(p.parseLegalDescription('').courses, [])
  assert.deepEqual(p.parseLegalDescription(null).courses, [])
  assert.equal(p.parseLegalDescription('the quick brown fox').courses.length, 0)
  const big = p.parseLegalDescription('Beginning at a point; ' + 'thence N 1\u00B000\'00" E 1 foot; '.repeat(5000))
  assert.equal(big.truncated, true); assert.ok(big.courses.length > 100)
})

// ---- hand-off to the grid ------------------------------------------------------

test('toEntryValues: units follow the plan, curves follow the curve setting', () => {
  const line = one('N 10\u00B000\'00" E 150.00 feet')
  assert.deepEqual(p.toEntryValues(line, 'feet', 'radiusAndChordLength'), { bearing: 'N10-00-00E', distance: '150', radius: '' })
  assert.deepEqual(p.toEntryValues(line, 'uSSurveyFeet', 'radiusAndChordLength').distance, '150')
  assert.deepEqual(p.toEntryValues(line, 'meters', 'radiusAndChordLength').distance, '150ft')
  assert.equal(p.toEntryValues(one('N 10\u00B000\'00" E 4 chains'), 'feet', 'radiusAndChordLength').distance, '4ch')
  assert.equal(p.toEntryValues(one('N 10\u00B000\'00" E 45.72 meters'), 'feet', 'radiusAndChordLength').distance, '45.72m')
  const curve = one('along a curve to the left having a radius of 200.00 feet and an arc length of 78.54 feet, the chord of which bears North 45\u00B000\'00" East, 78.04 feet')
  assert.deepEqual(p.toEntryValues(curve, 'feet', 'radiusAndChordLength'), { bearing: 'N45-00-00E', distance: '78.04', radius: '-200' })
  assert.equal(p.toEntryValues(curve, 'feet', 'radiusAndArcLength').distance, '78.54')
  assert.equal(p.toEntryValues(one('along the fence 100 feet'), 'feet', 'radiusAndChordLength'), null)
})

test('every bearing the reader writes is one the traverse grid accepts', () => {
  const bearingUtils = loadTs('runtime/lib/bearing-utils.ts')
  const ps = { directionOrAngleType: 'quadrantBearing', directionOrAngleUnits: 'degreeMinuteSeconds', distanceAndLengthUnits: 'feet', areaUnits: 'acres', circularCurveParameters: 'radiusAndChordLength' }
  for (let az = 0; az < 360; az += 7.3) {
    for (const dec of [false, true]) {
      const text = p.formatBearing(az, dec)
      const conv = bearingUtils.categorizeBearingFormat(text, ps)
      assert.ok(conv, text)
      near(conv.naDD, dec ? az : Math.round(az * 3600) / 3600, 1e-5)
    }
  }
  const unitUtils = loadTs('runtime/lib/unit-utils.ts')
  for (const d of ['150', '150ft', '45.72m', '4ch', '12rd', '50lk', '100va', '-200', '5.2ch']) assert.ok(unitUtils.categorizeLengthFormat(d, 'feet'), d)
})

// ---- help guide and settings default ---------------------------------------------

test('help guide: the paste section and its trouble line appear only when the feature is on', () => {
  const { makeT, readText } = require('./helpers/load.cjs')
  const messages = loadTs('runtime/translations/default.ts').default
  const { buildHelpSections } = loadTs('runtime/helpSections.ts')
  const t = makeT(messages)
  const base = { pointLayer: true, lineLayer: true, polygonLayer: true }
  const flat = (s) => JSON.stringify(s)
  const off = buildHelpSections(t, { ...base, pasteDescription: false })
  const on = buildHelpSections(t, { ...base, pasteDescription: true })
  assert.ok(!off.some(s => s.key === 'paste')); assert.ok(!flat(off).includes('Paste description'))
  assert.ok(on.some(s => s.key === 'paste')); assert.ok(flat(on).includes(messages.helpTroublePaste))
  assert.equal(on[0].key, 'start'); assert.equal(on[on.length - 1].key, 'tips'); assert.equal(on[on.length - 2].key, 'trouble')
  assert.equal(new Set(on.map(s => s.icon)).size, on.length, 'icons are distinct')
  // The guide names the buttons exactly as the interface spells them.
  for (const key of ['pasteOpen', 'pasteRead', 'pasteStatusOk', 'pasteStatusCheck', 'pasteStatusManual']) {
    assert.ok(flat(on).includes(messages[key]), key)
  }
  // Writing rules for the new text (handoff 10.8).
  for (const [key, value] of Object.entries(messages)) {
    if (!/^(paste|helpPaste|helpTroublePaste)/.test(key)) continue
    assert.ok(!/[\u2013\u2014]/.test(value), key + ' has a dash')
    assert.ok(!/\b(instance|session|persist|sync|toggle|modal)\b/i.test(value), key + ' uses a banned word')
  }
  // Off by default: the shipped config does not turn it on, and the code only accepts true.
  assert.equal(JSON.parse(readText('config.json')).pasteDescriptionEnabled, undefined)
  assert.ok(readText('src/runtime/widget.tsx').includes('pasteDescriptionEnabled === true'))
  assert.ok(readText('src/setting/setting.tsx').includes('pasteDescriptionEnabled === true'))
})
