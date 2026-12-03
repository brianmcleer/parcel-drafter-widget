/**
 * Save the drawn traverse to the configured point / line / polygon feature layers.
 * Port of the applyEdits workflow in WAB ParcelDrafter/PlanInfo.js, on JS API 4.x.
 */
import Graphic from 'esri/Graphic'
import Point from 'esri/geometry/Point'
import { type DrawnLine } from './traverse-engine'
import { type LineFieldMap, type PolygonFieldMap } from '../../config'
import * as geo from './geometry-utils'
import { getPolygonFromPolyLines } from './geometry-utils'
import { resolveFieldName } from './field-utils'

/** One layer's edit that did not go through, with the server's own words. */
export interface SaveError {
  layer: 'line' | 'point' | 'polygon'
  message: string
}

export interface PlanInfoValues {
  name: string
  description: string
  statedArea: string
  miscloseRatio: string | number
  miscloseDistance: number
  rotation: number
  scale: number
  /** Additional polygon attribute values from the configured attribute settings
   *  (popup/custom modes); keys are layer field names. */
  attributeValues?: { [fieldName: string]: any }
}

/** Present when saving an Edit Traverse session: the save becomes an update -
 *  the polygon feature is updated in place and its previous lines are replaced. */
export interface EditSession {
  polygonObjectId: number | null
  lineObjectIds: number[]
}

export interface SaveLayers {
  pointLayer?: __esri.FeatureLayer
  lineLayer?: __esri.FeatureLayer
  polygonLayer?: __esri.FeatureLayer
}

/** Write a value under the layer's own spelling of the configured field. Field
 *  names are matched without case (hosted layers lowercase them, map services do
 *  not), and a field the layer does not have is skipped rather than failing the
 *  edit. */
function setIfFieldExists (layer: __esri.FeatureLayer, attributes: any, fieldName: string, value: any): void {
  const actual = resolveFieldName(layer, fieldName)
  if (!actual) return
  const field = (layer.fields ?? []).find((f: any) => f.name === actual)
  attributes[actual] = coerceToField(field, value)
}

const NUMERIC_TYPES = ['small-integer', 'integer', 'big-integer', 'long', 'single', 'double']
const INTEGER_TYPES = ['small-integer', 'integer', 'big-integer', 'long']

/** Fit a value to the field it is going into. An enterprise geodatabase rejects the
 *  whole edit, not just the one attribute, when a value does not fit: an empty
 *  string in a numeric field, text in a numeric field, a decimal in an integer
 *  field, or text longer than the field. Lines carried only numbers so they saved;
 *  the polygon carries typed text (stated area, misclose ratio, name), so a schema
 *  that differs from the README failed only the polygon. */
function coerceToField (field: any, value: any): any {
  if (!field) return value
  const type = String(field.type ?? '')
  if (value === undefined) return null
  if (NUMERIC_TYPES.includes(type)) {
    if (value === null || value === '') return null
    const n = typeof value === 'number' ? value : Number(String(value).replace(/,/g, '').trim())
    if (!isFinite(n)) return null
    return INTEGER_TYPES.includes(type) ? Math.round(n) : n
  }
  if (type === 'string') {
    if (value === null) return null
    const text = String(value)
    const max = Number(field.length)
    return max > 0 && text.length > max ? text.slice(0, max) : text
  }
  return value
}

/** Give a geometry the Z values a Z-enabled layer requires. Feature classes in an
 *  enterprise geodatabase are often created with Z enabled; the traverse is 2D, and
 *  without a Z default on the service the edit is refused. Z is set to 0. */
function matchLayerZ (geometry: any, layer: __esri.FeatureLayer): any {
  if (!geometry || !(layer as any).hasZ || geometry.hasZ) return geometry
  try {
    const json = geometry.toJSON()
    const addZ = (v: number[]): number[] => [v[0], v[1], 0]
    if (json.paths) json.paths = json.paths.map((p: number[][]) => p.map(addZ))
    if (json.rings) json.rings = json.rings.map((r: number[][]) => r.map(addZ))
    if (typeof json.x === 'number') json.z = 0
    json.hasZ = true
    return geometry.constructor.fromJSON(json)
  } catch (e) {
    return geometry
  }
}

/** Server error text from applyEdits results, first one only. */
function firstResultError (results: any[] | undefined): string | null {
  const bad = (results ?? []).find(r => r?.error)
  if (!bad) return null
  return bad.error.message || bad.error.description || String(bad.error.code ?? 'error')
}

function errorText (e: any): string {
  return e?.details?.messages?.[0] || e?.message || String(e)
}

/**
 * Persist the traverse. Geometries arrive in 4326 and are projected to each
 * layer's spatial reference before applyEdits.
 */
export async function saveTraverse (
  layers: SaveLayers,
  lines: DrawnLine[],
  nodePoints: Point[],
  startPoint: Point,
  planInfo: PlanInfoValues,
  lineFieldMap: LineFieldMap,
  polygonFieldMap: PolygonFieldMap,
  boundaryLineType: number,
  editSession?: EditSession | null
): Promise<{ pointCount: number, lineCount: number, polygonAdded: boolean, errors: SaveError[] }> {
  // Each layer is saved and reported on its own, so a refused polygon no longer
  // hides that the lines went in, and the message says what the server said.
  const result = { pointCount: 0, lineCount: 0, polygonAdded: false, errors: [] as SaveError[] }

  // ---- lines ----
  if (layers.lineLayer) {
    const outSR = layers.lineLayer.spatialReference
    const adds: Graphic[] = []
    for (const line of lines) {
      const projected = await geo.getProjectedGeometry(line.geometry, outSR)
      const attributes: any = {}
      const item = line.item
      setIfFieldExists(layers.lineLayer, attributes, lineFieldMap.bearing, item.bearingConversions.naDD)
      setIfFieldExists(layers.lineLayer, attributes, lineFieldMap.distance,
        item.lengthConversions ? item.lengthConversions.meters : null)
      setIfFieldExists(layers.lineLayer, attributes, lineFieldMap.radius,
        item.radiusConversions ? item.radiusConversions.meters : null)
      setIfFieldExists(layers.lineLayer, attributes, lineFieldMap.arcLength,
        item.radiusConversions && item.lengthConversions ? item.lengthConversions.meters : null)
      setIfFieldExists(layers.lineLayer, attributes, lineFieldMap.lineType, item.lineType)
      adds.push(new Graphic({ geometry: matchLayerZ(projected, layers.lineLayer), attributes }))
    }
    if (adds.length > 0) {
      const edits: any = { addFeatures: adds }
      if (editSession?.lineObjectIds?.length) {
        // Edit Traverse: replace the parcel's previous lines instead of duplicating
        edits.deleteFeatures = editSession.lineObjectIds.map(objectId => ({ objectId }))
      }
      try {
        const editsResult = await layers.lineLayer.applyEdits(edits)
        result.lineCount = editsResult.addFeatureResults?.filter(r => !r.error).length ?? 0
        const why = firstResultError(editsResult.addFeatureResults)
        if (why) result.errors.push({ layer: 'line', message: why })
      } catch (e) {
        console.warn('ParcelDrafter: line layer edit refused', e)
        result.errors.push({ layer: 'line', message: errorText(e) })
      }
    }
  }

  // ---- points (start point + node points) ----
  // Edit sessions skip point re-creation: existing node points are left untouched
  // to avoid duplicates (original points are not tracked by object id).
  if (layers.pointLayer && !editSession) {
    const outSR = layers.pointLayer.spatialReference
    const adds: Graphic[] = []
    const allPoints = [startPoint, ...nodePoints]
    for (const pt of allPoints) {
      const projected = await geo.getProjectedGeometry(pt, outSR)
      adds.push(new Graphic({ geometry: matchLayerZ(projected, layers.pointLayer), attributes: {} }))
    }
    if (adds.length > 0) {
      try {
        const editsResult = await layers.pointLayer.applyEdits({ addFeatures: adds })
        result.pointCount = editsResult.addFeatureResults?.filter(r => !r.error).length ?? 0
        const why = firstResultError(editsResult.addFeatureResults)
        if (why) result.errors.push({ layer: 'point', message: why })
      } catch (e) {
        console.warn('ParcelDrafter: point layer edit refused', e)
        result.errors.push({ layer: 'point', message: errorText(e) })
      }
    }
  }

  // ---- polygon (closed boundary) ----
  if (layers.polygonLayer) {
    const boundaryPaths: number[][][] = []
    for (const line of lines) {
      if (line.isBoundary) {
        for (const p of line.geometry.paths) boundaryPaths.push(p as any)
      }
    }
    if (boundaryPaths.length > 0) {
      const polygon4326 = getPolygonFromPolyLines(boundaryPaths, false, true)
      const outSR = layers.polygonLayer.spatialReference
      const projected = matchLayerZ(await geo.getProjectedGeometry(polygon4326, outSR), layers.polygonLayer)
      const attributes: any = {}
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.name, planInfo.name)
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.description, planInfo.description)
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.statedArea, planInfo.statedArea)
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.miscloseRatio, String(planInfo.miscloseRatio))
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.miscloseDistance, planInfo.miscloseDistance)
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.rotation, planInfo.rotation)
      setIfFieldExists(layers.polygonLayer, attributes, polygonFieldMap.scale, planInfo.scale)
      // configured attribute settings (popup / custom field modes)
      if (planInfo.attributeValues) {
        for (const fieldName of Object.keys(planInfo.attributeValues)) {
          setIfFieldExists(layers.polygonLayer, attributes, fieldName, planInfo.attributeValues[fieldName])
        }
      }
      try {
        if (editSession?.polygonObjectId != null) {
          // Edit Traverse: update the existing parcel polygon in place
          attributes[layers.polygonLayer.objectIdField] = editSession.polygonObjectId
          const editsResult = await layers.polygonLayer.applyEdits({
            updateFeatures: [new Graphic({ geometry: projected, attributes })]
          })
          result.polygonAdded = (editsResult.updateFeatureResults?.filter(r => !r.error).length ?? 0) > 0
          const why = firstResultError(editsResult.updateFeatureResults)
          if (why) result.errors.push({ layer: 'polygon', message: why })
        } else {
          const editsResult = await layers.polygonLayer.applyEdits({
            addFeatures: [new Graphic({ geometry: projected, attributes })]
          })
          result.polygonAdded = (editsResult.addFeatureResults?.filter(r => !r.error).length ?? 0) > 0
          const why = firstResultError(editsResult.addFeatureResults)
          if (why) result.errors.push({ layer: 'polygon', message: why })
        }
      } catch (e) {
        console.warn('ParcelDrafter: polygon layer edit refused', e, { attributes })
        result.errors.push({ layer: 'polygon', message: errorText(e) })
      }
    }
  }

  return result
}
