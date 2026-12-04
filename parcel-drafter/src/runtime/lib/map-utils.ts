/**
 * Small map helpers with no Esri imports, so they can be tested on their own:
 * popup suppression that puts things back the way it found them, cancellation,
 * and the reduced-motion check.
 */

/** True for the error a cancelled request or a cancelled goTo rejects with.
 *  A cancelled request is not a failed layer and must not be shown as one. */
export function isAbortError (e: any): boolean {
  return e?.name === 'AbortError'
}

/** True when the person has asked the system for less motion. */
export function prefersReducedMotion (): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  } catch (e) {
    return false
  }
}

/**
 * Turns map popups off while a map tool is active and puts them back afterwards.
 *
 * It remembers whether popups were on before it touched them and only turns them
 * back on when they were. An app whose author switched popups off for the map
 * stays that way: this never forces popups on.
 *
 * Order of preference: the Experience Builder click-open API on JimuMapView, then
 * the map component's `popupDisabled`, then `view.popupEnabled` on releases that
 * have neither.
 */
export class PopupGuard {
  private target: any = null
  private undo: (() => void) | null = null

  /** True while this guard is holding popups off. */
  get active (): boolean {
    return this.target != null
  }

  suppress (jimuMapView: any): void {
    if (!jimuMapView) return
    if (this.target === jimuMapView) {
      // already suppressed on this map; just close anything that is open
      try { jimuMapView.closePopup?.() } catch (e) { /* ignore */ }
      return
    }
    this.restore() // a different map was suppressed: put that one back first
    this.target = jimuMapView
    this.undo = null
    try {
      const mapComponent: any = jimuMapView.mapComponent
      const view: any = jimuMapView.view
      if (typeof jimuMapView.disableClickOpenPopup === 'function') {
        // Releases without isClickOpenPopupEnabled cannot report the prior state;
        // on those the old behavior (assume on) is kept.
        const wasOn: boolean = typeof jimuMapView.isClickOpenPopupEnabled === 'function'
          ? jimuMapView.isClickOpenPopupEnabled() !== false
          : true
        if (wasOn) {
          jimuMapView.disableClickOpenPopup()
          this.undo = () => { jimuMapView.enableClickOpenPopup?.() }
        }
      } else if (mapComponent && 'popupDisabled' in mapComponent) {
        if (mapComponent.popupDisabled !== true) {
          mapComponent.popupDisabled = true
          this.undo = () => { mapComponent.popupDisabled = false }
        }
      } else if (view && 'popupEnabled' in view) {
        if (view.popupEnabled !== false) {
          view.popupEnabled = false
          this.undo = () => { view.popupEnabled = true }
        }
      }
      jimuMapView.closePopup?.()
    } catch (e) { /* popup control is best-effort */ }
  }

  restore (): void {
    const undo = this.undo
    this.target = null
    this.undo = null
    if (!undo) return
    try { undo() } catch (e) { /* the map may already be gone */ }
  }
}
