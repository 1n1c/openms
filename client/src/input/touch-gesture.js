/**
 * Touch gesture detector — emits "doubletap", "longpress", and "longpressend"
 * CustomEvents on the element being touched. Pointer/mouse events are ignored.
 *
 * Finite state machine (single routing switch, no branching on booleans):
 *
 *   IDLE ──pointerdown──► PRESSING ──≤600ms, ≤10px move──► LONGLPRESS ──pointerup──► IDLE
 *      │                         │                               │
 *      │                         ├──>10px move──► DRAGGING       └──≤600ms, same target──► DOUBLETAP ──pointerup──► IDLE
 *      │                         │                                                     └──>300ms──► (normal press, pointerup)
 *      │                         └──pointerup──► (normal press, IDLE)
 *      │
 *      └──pointerdown──► if <300ms since lastTap + same element → emit "doubletap" on first element target
 *
 * Rules from lessons learned (Experience ID 100015006):
 *   - interactionMode is the ONLY routing switch; every branch inside the move
 *     handler keys off the current mode, never on scattered booleans.
 *   - DRAGGING mode owns the drag-update channel exclusively so longpress doesn't
 *     steal move events for its own throttled path.
 *   - pointerType !== "mouse" is the only admission gate; mouse keeps native events.
 */

const LONGPRESS_MS = 600;
const DOUBLETAP_MS = 300;
const MOVE_THRESHOLD_PX = 10;

const MODES = Object.freeze({
  IDLE: "idle",
  PRESSING: "pressing",
  DRAGGING: "dragging",
  LONGPRESS: "longpress",
});

export function attachTouchGestures(target) {
  let mode = MODES.IDLE;
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let startTarget = null;
  let longPressTimer = null;
  let lastTap = null; // { target, time }

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function dispatch(name, detail) {
    const evt = new CustomEvent(name, {
      bubbles: true,
      cancelable: true,
      detail,
    });
    (detail?.target ?? startTarget)?.dispatchEvent?.(evt);
  }

  function onPointerDown(e) {
    if (e.pointerType === "mouse") return; // mouse keeps native events
    if (e.button !== 0) return; // only primary button

    // Cancel any ongoing longpress from a previous pointer on the same target
    clearLongPress();

    pointerId = e.pointerId;
    startX = e.clientX;
    startY = e.clientY;
    startTime = performance.now();
    startTarget = document.elementFromPoint(e.clientX, e.clientY);
    mode = MODES.PRESSING;

    // Double-tap detection: compare against last release target+time
    if (
      lastTap &&
      performance.now() - lastTap.time <= DOUBLETAP_MS &&
      lastTap.target &&
      startTarget &&
      (lastTap.target === startTarget ||
        lastTap.target.contains(startTarget) ||
        startTarget.contains(lastTap.target))
    ) {
      // Matched — emit doubletap and STOP current pointerdown from reaching
      // handlers like beginCarry/beginBindingDrag. Mouse dblclick distinguishes
      // click-vs-double via MouseEvent.detail on the *second* mousedown; touch
      // never increments detail, so we must gate the carry path here instead.
      e.preventDefault();
      e.stopImmediatePropagation();
      mode = MODES.DOUBLETAP;
      dispatch("touch-gesture:doubletap", {
        pointerId,
        clientX: e.clientX,
        clientY: e.clientY,
        target: startTarget,
      });
      lastTap = null; // consume so a third tap is fresh
      return;
    }
    lastTap = null; // reset; pointerup re-arms

    // Arm longpress timer
    longPressTimer = setTimeout(() => {
      if (mode !== MODES.PRESSING) return; // user dragged or lifted already
      mode = MODES.LONGPRESS;
      dispatch("touch-gesture:longpress", {
        pointerId,
        clientX: startX,
        clientY: startY,
        target: startTarget,
      });
    }, LONGPRESS_MS);
  }

  function onPointerMove(e) {
    if (e.pointerType === "mouse") return;
    if (e.pointerId !== pointerId) return;

    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    const moved = Math.hypot(dx, dy);

    if (mode === MODES.PRESSING) {
      if (moved > MOVE_THRESHOLD_PX) {
        clearLongPress();
        mode = MODES.DRAGGING;
      }
    }
    // DRAGGING and LONGPRESS modes consume the move silently — they own their
    // respective channels exclusively.
  }

  function onPointerUp(e) {
    if (e.pointerType === "mouse") return;
    if (e.pointerId !== pointerId) return;

    clearLongPress();

    if (mode === MODES.LONGPRESS) {
      dispatch("touch-gesture:longpressend", {
        pointerId,
        target: startTarget,
      });
    } else if (mode === MODES.PRESSING) {
      // Tiny tap that didn't move and didn't trip longpress
      lastTap = { target: startTarget, time: performance.now() };
    }
    // DRAGGING / DOUBLETAP / IDLE → just reset

    mode = MODES.IDLE;
    pointerId = null;
    startTarget = null;
  }

  function onPointerCancel(e) {
    if (e.pointerType === "mouse") return;
    if (e.pointerId !== pointerId) return;
    clearLongPress();
    if (mode === MODES.LONGPRESS) {
      dispatch("touch-gesture:longpressend", { pointerId, target: startTarget });
    }
    mode = MODES.IDLE;
    pointerId = null;
    startTarget = null;
  }

  target.addEventListener("pointerdown", onPointerDown, true);
  target.addEventListener("pointermove", onPointerMove, true);
  target.addEventListener("pointerup", onPointerUp, true);
  target.addEventListener("pointercancel", onPointerCancel, true);

  return {
    destroy() {
      clearLongPress();
      target.removeEventListener("pointerdown", onPointerDown, true);
      target.removeEventListener("pointermove", onPointerMove, true);
      target.removeEventListener("pointerup", onPointerUp, true);
      target.removeEventListener("pointercancel", onPointerCancel, true);
      mode = MODES.IDLE;
    },
  };
}
