/**
 * Touch action buttons + lock toggle + auto-pickup for mobile.
 *
 * Design rules (single source of truth, no state drift):
 *   - Each button fires keyDown/keyUp into the same player-input pipeline the
 *     joystick uses, so keyboard/joystick/buttons all OR cleanly.
 *   - Lock toggle gates ALL drag entry points; when locked, buttons are
 *     click-only. When unlocked they can be dragged anywhere on the viewport.
 *   - Positions persist to localStorage as percentages of viewport dimensions
 *     so resizing/reorienting the device keeps sensible relative layout.
 *   - Auto-pickup is a toggle button; when enabled a periodic KeyZ pulse fires
 *     so the server-side pickup logic triggers continuously.
 */

import {
  PHYSICAL_CODES,
  QUICK_SLOT_COUNT,
  heldActionForCode,
  bindingAction,
  keyIndexForCode,
} from "./keymap.js";

const STORAGE_KEY = "openms.virtualpad.v1";

/**
 * Default physical-key fallbacks used when bindings haven't loaded yet
 * (e.g. cold start before server sync). Matches DEFAULT_RECORDS in keymap.js.
 */
const DEFAULT_FALLBACKS = Object.freeze({
  attack: "ControlLeft",   // DEFAULT_RECORDS index 29 type=5 id=52 → Attack
  jump: "AltLeft",         // DEFAULT_RECORDS index 56 type=5 id=53 → Jump
  pickup: "KeyZ",          // DEFAULT_RECORDS index 44 type=5 id=50 → Pickup
});

// QuickSlot default codes — matches createDefaultBindings().quickSlots
// [QS1=ShiftLeft, QS2=Insert, QS3=Home, QS4=PageUp, QS5=ControlLeft, QS6=Delete, QS7=End, QS8=PageDown]
const DEFAULT_QUICKSLOT_CODES = Object.freeze([
  "ShiftLeft", "Insert", "Home", "PageUp",
  "ControlLeft", "Delete", "End", "PageDown",
]);

// QuickSlot button labels — key-name abbreviations for clarity on mobile
const QUICKSLOT_LABELS = Object.freeze(["Sht", "Ins", "Hm", "pUp", "Ctl", "Del", "End", "pDo"]);

/** Buttons anchored to bottom-right by default; positions are percentages. */
const BUTTON_SCHEMA = Object.freeze([
  // Core actions — bottom-right thumb home zone
  { id: "attack", label: "ATK", size: 50, semantic: "attack" },
  { id: "jump",   label: "JMP", size: 50, semantic: "jump" },
  { id: "pickup", label: "PK",  size: 44, toggle: true },
  // QuickSlots 0..7 — upper-right half, tight grid
  ...Array.from({ length: QUICK_SLOT_COUNT }, (_, i) => ({
    id: `qs${i}`,
    label: QUICKSLOT_LABELS[i],
    size: 44,
    quickslotIndex: i,
  })),
]);

/**
 * Default layout: ALL buttons live on the RIGHT HALF of the viewport (x >= 0.5*vw).
 * 8 QuickSlots form a tight 4×2 grid in the UPPER-RIGHT quadrant.
 * Action buttons (ATK/JMP/PK/INT) anchor to the bottom-right thumb home zone.
 *
 * Spacing: 44px button + 6px gap = 50px cell pitch, matches user's "50px apart" rule.
 */
function computeDefaults(vw, vh) {
  const CELL = 50;         // 44px button + 6px gap
  const HALF_W = vw / 2;   // hard left boundary — buttons never cross midline

  // --- QuickSlot grid: 4 columns × 2 rows, anchored to right edge ---
  // Right-most column center at (vw - 44px from right edge)
  const gridRight = vw - 44;           // right margin 44px
  const gridTop = Math.max(60, vh * 0.12); // 12% down from top, min 60px (below lock toggle)
  // Make sure gridLeft doesn't cross midline:
  // gridLeft = gridRight - 3*CELL (4 columns, 3 gaps)
  const gridWidth = 3 * CELL;           // 3 gaps between 4 columns
  const gridLeft = gridRight - gridWidth;
  // If gridLeft < HALF_W, shift the whole grid right so it still fits
  const safeGridLeft = Math.max(gridLeft, HALF_W + 20);
  const safeGridRight = safeGridLeft + gridWidth;

  const qs = {};
  for (let i = 0; i < 8; i++) {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = safeGridLeft + col * CELL;
    const y = gridTop + row * CELL;
    qs[`qs${i}`] = { x: x / vw, y: y / vh };
  }

  // --- Action zone: bottom-right thumb home ---
  const ax = vw - 65;     // attack center x, 65px from right edge
  const ay = vh - 65;     // attack center y, 65px from bottom
  // Verify ax doesn't cross midline (shouldn't on any reasonable viewport, but guard anyway)
  const safeAx = Math.max(ax, HALF_W + 40);

  const px = (x) => x / vw;
  const py = (y) => y / vh;

  return {
    attack:   { x: px(safeAx),      y: py(ay) },
    jump:     { x: px(safeAx - 60), y: py(ay) },         // left of attack
    pickup:   { x: px(safeAx),      y: py(ay - 60) },    // above attack
    ...qs,
  };
}

function loadState() {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    return null;
  }
}

function saveState(state) {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable — silently ignore */
  }
}

/**
 * Reverse-lookup: find first PHYSICAL_CODE whose semantic action equals target.
 * Handles heldActionForCode's lowercase (attack/jump/up/down/left/right) AND raw
 * CHARACTER_ACTIONS names (Pickup/Talk/Sit) for toggle-based buttons.
 */
function findCodeForAction(bindings, target) {
  if (!bindings) return null;
  const active = bindings.active ?? bindings;
  for (const code of PHYSICAL_CODES) {
    const idx = keyIndexForCode(code);
    if (idx < 0) continue;
    const held = heldActionForCode(code, active);
    if (held === target) return code;
    const raw = bindingAction(active.keys?.[idx]);
    if (raw === target) return code;
  }
  return null;
}

/**
 * Reverse-lookup: given a KEY_INDEX (integer from 0..90, as stored in
 * createDefaultBindings().quickSlots), resolve the JavaScript KeyboardEvent.code
 * string (e.g. 42 → "ShiftLeft"). Returns null if unknown.
 */
function codeForKeyIndex(index) {
  if (!Number.isInteger(index) || index < 0) return null;
  for (const code of PHYSICAL_CODES) {
    if (keyIndexForCode(code) === index) return code;
  }
  return null;
}

/**
 * Resolve the physical key code a button should fire right now.
 * Falls back to hardcoded defaults when bindings haven't loaded yet — so
 * cold-start mobile players get working buttons. Matches createDefaultBindings.
 */
function resolveCode(schema, bindings) {
  if (schema.semantic) {
    const hit = findCodeForAction(bindings, schema.semantic);
    if (hit) return hit;
    return DEFAULT_FALLBACKS[schema.semantic] ?? null;
  }
  if (schema.quickslotIndex !== undefined) {
    const arr = bindings?.active?.quickSlots ?? bindings?.quickSlots;
    if (Array.isArray(arr) && arr[schema.quickslotIndex] !== undefined) {
      // quickSlots stores KEY_INDEX integers (42, 82, 71...), not code strings.
      return codeForKeyIndex(arr[schema.quickslotIndex]);
    }
    return DEFAULT_QUICKSLOT_CODES[schema.quickslotIndex] ?? null;
  }
  return null;
}

export function createVirtualButtons(viewport, playerInput, getBindings) {
  // Persisted state
  const stored = loadState();
  let locked = stored?.locked ?? true;
  let autoPickup = stored?.autoPickup ?? false;
  let positions = stored?.positions ?? null;

  const root = document.createElement("div");
  root.className = "vb-root";

  const lockToggle = document.createElement("button");
  lockToggle.className = "vb-lock-toggle";
  lockToggle.type = "button";
  lockToggle.setAttribute("aria-label", "Toggle virtual pad lock");
  lockToggle.title = locked ? "Unlock virtual pad (drag to reposition)" : "Lock virtual pad";

  const buttons = new Map(); // id → DOM element

  for (const schema of BUTTON_SCHEMA) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `vb-btn vb-btn-${schema.id}`;
    btn.dataset.id = schema.id;
    btn.textContent = schema.label;
    btn.style.width = `${schema.size}px`;
    btn.style.height = `${schema.size}px`;
    root.appendChild(btn);
    buttons.set(schema.id, btn);
  }
  root.appendChild(lockToggle);
  viewport.appendChild(root);

  // --- Apply layout from positions or defaults ---
  function applyLayout() {
    const rect = viewport.getBoundingClientRect();
    const vw = rect.width;
    const vh = rect.height;
    const HALF_W = vw / 2;
    const defs = computeDefaults(vw, vh);
    if (!positions) positions = {};
    let dirty = false;
    for (const schema of BUTTON_SCHEMA) {
      const btn = buttons.get(schema.id);
      const raw = positions[schema.id] ?? defs[schema.id];
      // Safety clamp: never let a button center cross the viewport midline.
      // (Joystick owns the left half; virtual pad owns the right half.)
      const minX = HALF_W + schema.size / 2 + 20;
      const clampedX = Math.max(raw.x * vw, minX) / vw;
      const clampedY = Math.min(Math.max(raw.y * vh, schema.size / 2 + 10), vh - schema.size / 2 - 10) / vh;
      const pct = { x: clampedX, y: clampedY };
      const changed = Math.abs(raw.x - pct.x) > 0.001 || Math.abs(raw.y - pct.y) > 0.001;
      if (changed) dirty = true;
      positions[schema.id] = pct;
      const x = pct.x * vw;
      const y = pct.y * vh;
      btn.style.left = `${x}px`;
      btn.style.top = `${y}px`;
    }
    if (dirty) persist();
  }

  function applyVisibility() {
    root.dataset.mode = locked ? "locked" : "config";
  }

  function applyPickupVisual() {
    const pickupBtn = buttons.get("pickup");
    pickupBtn?.classList.toggle("vb-btn-on", autoPickup);
  }

  function persist() {
    saveState({ locked, autoPickup, positions });
  }

  // --- Press handling: fires keyDown/keyUp edges into both player-input and bindings ---
  // Virtual buttons must feed TWO channels to mirror native keyboard behaviour:
  //   1. playerInput.keyDown/keyUp  →  direction / attack / jump (held actions)
  //   2. bindings.activateCode      →  QuickSlot skills / items (direct useSkill path)
  function firePress(btn) {
    const bindings = getBindings?.();
    const schema = BUTTON_SCHEMA.find((s) => s.id === btn.dataset.id);
    if (!schema) return;
    if (schema.id === "pickup") {
      // pickup is a toggle, not a press; handled separately
      return;
    }
    const code = resolveCode(schema, bindings);
    if (!code) return;
    // Channel 1: held actions (direction, attack, jump)
    playerInput.keyDown({
      code,
      preventDefault() {},
      metaKey: false,
      defaultPrevented: false,
      repeat: false,
    });
    // Channel 2: skill/item activation via QuickSlot keys
    // (activateCode has a built-in guard: if heldActionForCode returns non-null
    //  it returns false immediately, so attack/jump keys don't double-trigger.)
    bindings?.activateCode?.(code);
    btn.dataset.fired = "1";
  }

  function fireRelease(btn) {
    if (btn.dataset.fired !== "1") return;
    btn.dataset.fired = "";
    const bindings = getBindings?.();
    const schema = BUTTON_SCHEMA.find((s) => s.id === btn.dataset.id);
    if (!schema) return;
    const code = resolveCode(schema, bindings);
    if (!code) return;
    playerInput.keyUp({ code, preventDefault() {}, metaKey: false });
    // Release any skill held by this key (e.g. multi-frame skills on hold)
    const keyIndex = keyIndexForCode(code);
    if (keyIndex >= 0 && bindings?.releaseSkill) {
      bindings.releaseSkill(keyIndex);
    }
  }

  // --- Auto-pickup interval ---
  let pickupTimer = null;
  function startPickup() {
    if (pickupTimer) return;
    pickupTimer = globalThis.setInterval(() => {
      const bindings = getBindings?.();
      const pickupCode = findCodeForAction(bindings, "Pickup") ?? findCodeForAction(bindings, "pickup") ?? "KeyZ";
      // Dual channel — same as firePress: playerInput handles held, activateCode handles actual skill/item use.
      playerInput.keyDown({ code: pickupCode, preventDefault() {}, metaKey: false, defaultPrevented: false, repeat: false });
      bindings?.activateCode?.(pickupCode);
      playerInput.keyUp({ code: pickupCode, preventDefault() {}, metaKey: false });
    }, 400);
  }
  function stopPickup() {
    if (pickupTimer) {
      clearInterval(pickupTimer);
      pickupTimer = null;
    }
  }

  function togglePickup() {
    autoPickup = !autoPickup;
    if (autoPickup) startPickup();
    else stopPickup();
    applyPickupVisual();
    persist();
  }

  // --- Unified pointer state machine (locked → press-hold; unlocked → drag-or-press) ---
  let active = null; // { btn, pointerId, originX, originY, offsetX, offsetY, firedPress, moved }

  function onBtnDown(e) {
    e.preventDefault();
    const btn = e.currentTarget;
    const id = btn.dataset.id;

    // Pickup is a toggle button. In locked mode: tap = toggle now.
    // In config mode: tap without drag = toggle on pointerup; drag = reposition.
    if (locked && id === "pickup") {
      togglePickup();
      return;
    }

    const bRect = btn.getBoundingClientRect();
    const rect = viewport.getBoundingClientRect();
    active = {
      btn,
      pointerId: e.pointerId,
      originX: e.clientX,
      originY: e.clientY,
      offsetX: e.clientX - (bRect.left + bRect.width / 2),
      offsetY: e.clientY - (bRect.top + bRect.height / 2),
      firedPress: false,
      moved: false,
      viewportRect: rect,
    };
    btn.setPointerCapture?.(e.pointerId);

    // Locked mode (non-pickup only — pickup was handled above): fire keyDown
    // immediately to match physical-keyboard hold semantics.
    if (locked) {
      active.firedPress = true;
      firePress(btn);
    }
  }

  function onPointerMove(e) {
    if (!active || e.pointerId !== active.pointerId) return;
    const a = active;
    if (!a.moved) {
      const d = Math.hypot(e.clientX - a.originX, e.clientY - a.originY);
      if (d > 6) a.moved = true; // drag intent confirmed
    }
    if (!locked) {
      // Config mode: move the button to follow pointer
      const rect = a.viewportRect;
      const x = e.clientX - rect.left - a.offsetX;
      const y = e.clientY - rect.top - a.offsetY;
      a.btn.style.left = `${x}px`;
      a.btn.style.top = `${y}px`;
    }
    // In locked mode we don't react to move beyond the keyDown we already fired
  }

  function onBtnUp(e) {
    const btn = e.currentTarget;
    if (!active || active.btn !== btn || active.pointerId !== e.pointerId) {
      fireRelease(btn);
      return;
    }
    const a = active;
    active = null;

    if (!locked) {
      // Config mode:
      //   If user never dragged → treat as tap (toggle for toggle-type buttons,
      //     fire-then-release for action/quickslot buttons)
      //   If dragged → commit new position, no toggle/fire
      if (!a.moved) {
        if (btn.dataset.id === "pickup") togglePickup();
        else {
          firePress(btn);
          fireRelease(btn);
        }
      } else {
        const bRect = btn.getBoundingClientRect();
        const rect = viewport.getBoundingClientRect();
        const cx = (bRect.left + bRect.width / 2) - rect.left;
        const cy = (bRect.top + bRect.height / 2) - rect.top;
        positions[btn.dataset.id] = { x: cx / rect.width, y: cy / rect.height };
        persist();
      }
      return;
    }
    // Locked mode: fire keyDown if not yet fired, always fire keyUp
    if (!a.firedPress) {
      a.firedPress = true;
      firePress(btn);
    }
    fireRelease(btn);
  }

  function onBtnCancel(e) {
    const btn = e.currentTarget;
    if (active && active.btn === btn && active.pointerId === e.pointerId) active = null;
    fireRelease(btn);
  }

  function onLockToggle(e) {
    e.preventDefault();
    locked = !locked;
    lockToggle.classList.toggle("vb-lock-toggle-on", !locked);
    lockToggle.title = locked
      ? "Unlock virtual pad (drag to reposition)"
      : "Lock virtual pad";
    root.dataset.mode = locked ? "locked" : "config";
    persist();
  }

  // Bind handlers (coarse pointer devices only — mice would steal canvas focus)
  const coarse =
    globalThis.matchMedia?.("(pointer: coarse)").matches ??
    "ontouchstart" in globalThis;

  if (coarse) {
    for (const btn of buttons.values()) {
      btn.addEventListener("pointerdown", onBtnDown, { passive: false });
      btn.addEventListener("pointermove", onPointerMove);
      btn.addEventListener("pointerup", onBtnUp);
      btn.addEventListener("pointercancel", onBtnCancel);
    }
    lockToggle.addEventListener("click", onLockToggle);
  }

  // Initial state
  applyLayout();
  applyVisibility();
  applyPickupVisual();
  if (autoPickup) startPickup();

  // Re-layout on viewport resize (device rotation, window resize on tablets)
  const onResize = () => applyLayout();
  globalThis.addEventListener("resize", onResize);
  globalThis.addEventListener("orientationchange", onResize);

  return {
    destroy() {
      for (const btn of buttons.values()) {
        btn.removeEventListener("pointerdown", onBtnDown);
        btn.removeEventListener("pointermove", onPointerMove);
        btn.removeEventListener("pointerup", onBtnUp);
        btn.removeEventListener("pointercancel", onBtnCancel);
      }
      lockToggle.removeEventListener("click", onLockToggle);
      stopPickup();
      globalThis.removeEventListener("resize", onResize);
      globalThis.removeEventListener("orientationchange", onResize);
      root.remove();
    },
  };
}
