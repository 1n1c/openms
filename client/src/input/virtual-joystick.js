/**
 * Touch virtual joystick overlay — deferred activation + UI-aware admission gate.
 *
 * Interaction contract (single source of truth, no state drift):
 *
 *   1. Admission gate: pointerdown on the LEFT HALF first runs elementFromPoint.
 *      If the pointer landed on an interactive UI element (button, input,
 *      inventory item, skill icon, config button...) the joystick steps aside
 *      and lets the event bubble naturally to that element. This fixes the
 *      conflict where HUD buttons on the left half were always stolen by the
 *      joystick's eager setPointerCapture.
 *
 *   2. Deferred activation: if the pointer landed on canvas/empty space, we
 *      enter a 500ms PENDING state. Activation fires on EITHER:
 *         - Pointer moves > 10px (drag intent — immediate)
 *         - Timer expires (long-press intent — 500ms)
 *      If the pointer lifts before either fires, PENDING is just discarded.
 *
 *   3. Once activated the joystick claims the pointer via setPointerCapture,
 *      shows the ring at the tap point, and emits direction keys until release.
 *
 *   4. After any release / cancel the state machine returns to IDLE and the
 *      ring hides.
 *
 * Design rule (from lessons learned, Experience 100015006): use a single
 * `activationMode` routing switch; every branch keys off the current mode.
 * Scattered booleans would let longpress timer + drag threshold race each
 * other and the stop-drag path could accidentally fire directions.
 */

const RING_OUTER_RADIUS = 48;
const RING_BORDER_HALF = 7;
const KNOB_RADIUS = 20;
const MAX_KNOB_OFFSET = RING_OUTER_RADIUS - RING_BORDER_HALF - KNOB_RADIUS; // 21px
const DEAD_ZONE_THRESHOLD = 12;
const LONGPRESS_MS = 500;
const DRAG_THRESHOLD_PX = 10;

// CSS selectors for elements the joystick must NEVER preempt.
const INTERACTIVE_SELECTORS = [
  "button",
  "input",
  "textarea",
  "select",
  "[data-item-uid]",
  "[data-skill-id]",
  "[data-quickslot-key]",
  "[data-inventory-type]",
  ".vb-btn",        // virtual pad buttons (ATK/JMP/PK/QS)
  ".vb-lock-toggle",
  ".maple-ui-tooltip",
  "a[href]",
].join(",");

const DIR_CODES = Object.freeze({
  left: "ArrowLeft",
  right: "ArrowRight",
  up: "ArrowUp",
  down: "ArrowDown",
});

const MODES = Object.freeze({
  IDLE: "idle",
  PENDING: "pending",   // waiting for longpress timer or drag threshold
  ACTIVE: "active",
});

export function createVirtualJoystick(viewport, playerInput) {
  const root = document.createElement("div");
  root.className = "vj-root";
  root.hidden = true;

  const ring = document.createElement("div");
  ring.className = "vj-ring";

  const knob = document.createElement("div");
  knob.className = "vj-knob";

  root.append(ring, knob);
  viewport.appendChild(root);

  // --- Mutable runtime state ---
  let mode = MODES.IDLE;
  let activePointerId = null;
  let centerX = 0;
  let centerY = 0;
  let activeDirs = { left: false, right: false, up: false, down: false };
  // PENDING state only
  let pendingPointerId = null;
  let pendingStartX = 0;
  let pendingStartY = 0;
  let pendingTimer = null;

  function hide() {
    root.hidden = true;
  }

  function show() {
    root.hidden = false;
  }

  function placeAt(x, y) {
    centerX = x;
    centerY = y;
    root.style.left = `${x}px`;
    root.style.top = `${y}px`;
    knob.style.transform = "translate(-50%, -50%)";
  }

  function setDir(axis, pressed) {
    if (activeDirs[axis] === pressed) return;
    activeDirs[axis] = pressed;
    const code = DIR_CODES[axis];
    if (pressed) {
      playerInput.keyDown({
        code,
        preventDefault() {},
        metaKey: false,
        defaultPrevented: false,
        repeat: false,
      });
    } else {
      playerInput.keyUp({ code, preventDefault() {}, metaKey: false });
    }
  }

  function emitDirections(dx, dy) {
    const horizontal = Math.abs(dx) > DEAD_ZONE_THRESHOLD;
    const vertical = Math.abs(dy) > DEAD_ZONE_THRESHOLD;
    const wantLeft = horizontal && dx < 0;
    const wantRight = horizontal && dx > 0;
    const wantUp = vertical && dy < 0;
    const wantDown = vertical && dy > 0;
    setDir("left", wantLeft);
    setDir("right", wantRight);
    setDir("up", wantUp);
    setDir("down", wantDown);
  }

  function releaseAll() {
    for (const axis of Object.keys(activeDirs)) setDir(axis, false);
  }

  function cancelPending() {
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    pendingPointerId = null;
  }

  function activate(e) {
    // Claim the pointer NOW so move/up events reach us exclusively.
    try {
      root.setPointerCapture(e.pointerId);
    } catch {
      /* pointercapture unavailable */
    }
    activePointerId = e.pointerId;
    cancelPending();
    mode = MODES.ACTIVE;
    const rect = viewport.getBoundingClientRect();
    placeAt(e.clientX - rect.left, e.clientY - rect.top);
    emitDirections(0, 0);
    show();
    e.preventDefault();
  }

  function onPointerDown(e) {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
    // LEFT-HALF admission
    const rect = viewport.getBoundingClientRect();
    if (e.clientX > rect.left + rect.width / 2) return;

    // UI admission gate — if this pointer landed on something interactive,
    // step aside completely. Let the event bubble so the element can fire
    // its own beginCarry / click / dblclick handlers.
    const target = document.elementFromPoint(e.clientX, e.clientY);
    if (target?.closest?.(INTERACTIVE_SELECTORS)) return;

    // Already active on another pointer — ignore, only one joystick at a time
    if (mode === MODES.ACTIVE || mode === MODES.PENDING) return;

    // Enter PENDING — activate on longpress timer or drag threshold, whichever
    // fires first.
    pendingPointerId = e.pointerId;
    pendingStartX = e.clientX;
    pendingStartY = e.clientY;
    mode = MODES.PENDING;

    pendingTimer = setTimeout(() => {
      if (mode !== MODES.PENDING || pendingPointerId !== e.pointerId) return;
      activate(e);
    }, LONGPRESS_MS);
    // Don't call preventDefault yet — PENDING is non-destructive, other
    // handlers may still see this pointerdown and react.
  }

  function onPointerMove(e) {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") return;

    if (mode === MODES.PENDING) {
      if (pendingPointerId !== e.pointerId) return;
      const d = Math.hypot(e.clientX - pendingStartX, e.clientY - pendingStartY);
      if (d > DRAG_THRESHOLD_PX) {
        activate(e);
      }
      return;
    }

    if (mode !== MODES.ACTIVE || activePointerId !== e.pointerId) return;
    const rect = viewport.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;

    let dx = localX - centerX;
    let dy = localY - centerY;
    const dist = Math.hypot(dx, dy);
    if (dist > MAX_KNOB_OFFSET) {
      dx = (dx / dist) * MAX_KNOB_OFFSET;
      dy = (dy / dist) * MAX_KNOB_OFFSET;
    }
    knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    emitDirections(dx, dy);
    e.preventDefault();
  }

  function end(e) {
    if (mode === MODES.PENDING) {
      if (pendingPointerId !== e.pointerId) return;
      cancelPending();
      mode = MODES.IDLE;
      return;
    }
    if (mode !== MODES.ACTIVE || activePointerId !== e.pointerId) return;
    activePointerId = null;
    releaseAll();
    hide();
    mode = MODES.IDLE;
  }

  const coarse =
    globalThis.matchMedia?.("(pointer: coarse)").matches ??
    "ontouchstart" in globalThis;

  let enabled = coarse; // auto-disable on desktop, enable on mobile by default

  if (coarse) {
    viewport.addEventListener("pointerdown", onPointerDown, { passive: false });
    viewport.addEventListener("pointermove", onPointerMove, { passive: false });
    viewport.addEventListener("pointerup", end);
    viewport.addEventListener("pointercancel", end);
    viewport.addEventListener("pointerleave", end);
  }

  function setEnabled(on) {
    enabled = !!on;
    if (!enabled) {
      // Force-release any active pointer + hide the ring
      cancelPending();
      if (activePointerId !== null) {
        activePointerId = null;
        releaseAll();
        hide();
      }
      mode = MODES.IDLE;
    }
  }

  return {
    setEnabled,
    isEnabled: () => enabled,
    destroy() {
      cancelPending();
      viewport.removeEventListener("pointerdown", onPointerDown);
      viewport.removeEventListener("pointermove", onPointerMove);
      viewport.removeEventListener("pointerup", end);
      viewport.removeEventListener("pointercancel", end);
      viewport.removeEventListener("pointerleave", end);
      releaseAll();
      root.remove();
    },
  };
}
