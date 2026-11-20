import { EXPRESSION_NAMES } from "./character-bindings.js";

// Native tables: 00bd8bcc (89 packed records), 00bdafac (8 quickslots),
// 00be27e0 (key/palette coordinates); consumers 008354e4 and 00836619.
export const KEY_COUNT = 89;
export const QUICK_SLOT_COUNT = 8;

const DEFAULT_RECORDS = [
  [2, 4, 10],
  [3, 4, 12],
  [4, 4, 13],
  [5, 4, 18],
  [6, 4, 24],
  [7, 4, 21],
  [16, 4, 8],
  [17, 4, 5],
  [18, 4, 0],
  [19, 4, 4],
  [23, 4, 1],
  [24, 4, 25],
  [25, 4, 19],
  [26, 4, 14],
  [27, 4, 15],
  [29, 5, 52],
  [31, 4, 2],
  [33, 4, 26],
  [34, 4, 17],
  [35, 4, 11],
  [37, 4, 3],
  [38, 4, 20],
  [39, 4, 27],
  [40, 4, 16],
  [41, 4, 23],
  [43, 4, 9],
  [44, 5, 50],
  [45, 5, 51],
  [46, 4, 6],
  [48, 4, 22],
  [50, 4, 7],
  [56, 5, 53],
  [57, 5, 54],
  [59, 6, 100],
  [60, 6, 101],
  [61, 6, 102],
  [62, 6, 103],
  [63, 6, 104],
  [64, 6, 105],
  [65, 6, 106],
  // Direction bindings (type 9): default arrow keys, freely rebindable like any other action.
  [72, 9, 1], // ArrowUp    -> up
  [75, 9, 2], // ArrowLeft  -> left
  [77, 9, 3], // ArrowRight -> right
  [80, 9, 4], // ArrowDown  -> down
];

/** Direction binding id → semantic name. Type 9 id range 1..4. */
export const DIRECTION_NAMES = Object.freeze({
  1: "up",
  2: "left",
  3: "right",
  4: "down",
});

export const KEY_COORDINATES = Object.freeze([
  Object.freeze({ index: 0, x: 0, y: 0 }),
  Object.freeze({ index: 1, x: 0, y: 0 }),
  Object.freeze({ index: 2, x: 47, y: 66 }),
  Object.freeze({ index: 3, x: 81, y: 66 }),
  Object.freeze({ index: 4, x: 115, y: 66 }),
  Object.freeze({ index: 5, x: 149, y: 66 }),
  Object.freeze({ index: 6, x: 183, y: 66 }),
  Object.freeze({ index: 7, x: 217, y: 66 }),
  Object.freeze({ index: 8, x: 251, y: 66 }),
  Object.freeze({ index: 9, x: 285, y: 66 }),
  Object.freeze({ index: 10, x: 319, y: 66 }),
  Object.freeze({ index: 11, x: 353, y: 66 }),
  Object.freeze({ index: 12, x: 387, y: 66 }),
  Object.freeze({ index: 13, x: 421, y: 66 }),
  Object.freeze({ index: 14, x: 0, y: 0 }),
  Object.freeze({ index: 15, x: 0, y: 0 }),
  Object.freeze({ index: 16, x: 63, y: 99 }),
  Object.freeze({ index: 17, x: 97, y: 99 }),
  Object.freeze({ index: 18, x: 131, y: 99 }),
  Object.freeze({ index: 19, x: 165, y: 99 }),
  Object.freeze({ index: 20, x: 199, y: 99 }),
  Object.freeze({ index: 21, x: 233, y: 99 }),
  Object.freeze({ index: 22, x: 267, y: 99 }),
  Object.freeze({ index: 23, x: 301, y: 99 }),
  Object.freeze({ index: 24, x: 335, y: 99 }),
  Object.freeze({ index: 25, x: 369, y: 99 }),
  Object.freeze({ index: 26, x: 403, y: 99 }),
  Object.freeze({ index: 27, x: 437, y: 99 }),
  Object.freeze({ index: 28, x: 0, y: 0 }),
  Object.freeze({ index: 29, x: 21, y: 198 }),
  Object.freeze({ index: 30, x: 80, y: 132 }),
  Object.freeze({ index: 31, x: 114, y: 132 }),
  Object.freeze({ index: 32, x: 148, y: 132 }),
  Object.freeze({ index: 33, x: 182, y: 132 }),
  Object.freeze({ index: 34, x: 216, y: 132 }),
  Object.freeze({ index: 35, x: 250, y: 132 }),
  Object.freeze({ index: 36, x: 284, y: 132 }),
  Object.freeze({ index: 37, x: 318, y: 132 }),
  Object.freeze({ index: 38, x: 352, y: 132 }),
  Object.freeze({ index: 39, x: 386, y: 132 }),
  Object.freeze({ index: 40, x: 420, y: 132 }),
  Object.freeze({ index: 41, x: 13, y: 66 }),
  Object.freeze({ index: 42, x: 37, y: 165 }),
  Object.freeze({ index: 43, x: 471, y: 99 }),
  Object.freeze({ index: 44, x: 97, y: 165 }),
  Object.freeze({ index: 45, x: 131, y: 165 }),
  Object.freeze({ index: 46, x: 165, y: 165 }),
  Object.freeze({ index: 47, x: 199, y: 165 }),
  Object.freeze({ index: 48, x: 233, y: 165 }),
  Object.freeze({ index: 49, x: 267, y: 165 }),
  Object.freeze({ index: 50, x: 301, y: 165 }),
  Object.freeze({ index: 51, x: 335, y: 165 }),
  Object.freeze({ index: 52, x: 369, y: 165 }),
  Object.freeze({ index: 53, x: 0, y: 0 }),
  Object.freeze({ index: 54, x: 456, y: 165 }),
  Object.freeze({ index: 55, x: 0, y: 0 }),
  Object.freeze({ index: 56, x: 121, y: 198 }),
  Object.freeze({ index: 57, x: 232, y: 198 }),
  Object.freeze({ index: 58, x: 0, y: 0 }),
  Object.freeze({ index: 59, x: 81, y: 27 }),
  Object.freeze({ index: 60, x: 115, y: 27 }),
  Object.freeze({ index: 61, x: 149, y: 27 }),
  Object.freeze({ index: 62, x: 183, y: 27 }),
  Object.freeze({ index: 63, x: 225, y: 27 }),
  Object.freeze({ index: 64, x: 259, y: 27 }),
  Object.freeze({ index: 65, x: 293, y: 27 }),
  Object.freeze({ index: 66, x: 327, y: 27 }),
  Object.freeze({ index: 67, x: 369, y: 27 }),
  Object.freeze({ index: 68, x: 403, y: 27 }),
  Object.freeze({ index: 69, x: 0, y: 0 }),
  Object.freeze({ index: 70, x: 0, y: 0 }),
  Object.freeze({ index: 71, x: 547, y: 66 }),
  Object.freeze({ index: 72, x: 547, y: 165 }), // ArrowUp — above Ctrl row
  Object.freeze({ index: 73, x: 581, y: 66 }),
  Object.freeze({ index: 74, x: 0, y: 0 }),
  Object.freeze({ index: 75, x: 513, y: 198 }), // ArrowLeft — Ctrl row
  Object.freeze({ index: 76, x: 0, y: 0 }),
  Object.freeze({ index: 77, x: 581, y: 198 }), // ArrowRight — Ctrl row
  Object.freeze({ index: 78, x: 0, y: 0 }),
  Object.freeze({ index: 79, x: 547, y: 99 }),
  Object.freeze({ index: 80, x: 547, y: 198 }), // ArrowDown — Ctrl row
  Object.freeze({ index: 81, x: 581, y: 99 }),
  Object.freeze({ index: 82, x: 513, y: 66 }),
  Object.freeze({ index: 83, x: 513, y: 99 }),
  Object.freeze({ index: 84, x: 0, y: 0 }),
  Object.freeze({ index: 85, x: 71, y: 198 }), // the drawn Windows/Command key
  Object.freeze({ index: 86, x: 0, y: 0 }),
  Object.freeze({ index: 87, x: 437, y: 27 }),
  Object.freeze({ index: 88, x: 471, y: 27 }),
  Object.freeze({ index: 89, x: 460, y: 198 }),
  Object.freeze({ index: 90, x: 347, y: 198 }),
]);

const PALETTE_COORDINATES = [
  [8, 267],
  [42, 267],
  [76, 267],
  [110, 267],
  [144, 267],
  [178, 267],
  [212, 267],
  [246, 267],
  [280, 267],
  [314, 267],
  [348, 267],
  [382, 267],
  [416, 267],
  [450, 267],
  [484, 267],
  [518, 267],
  [552, 267],
  [586, 267],
  [8, 301],
  [42, 301],
  [76, 301],
  [110, 301],
  [144, 301],
  [178, 301],
  [212, 301],
  [246, 301],
  [280, 301],
  [314, 301],
  [348, 301],
  [382, 301],
  [416, 301],
  [450, 301],
  [484, 301],
  [518, 301],
  [552, 301],
  [586, 301],
  [8, 335],
  [42, 335],
  [76, 335],
  [110, 335],
];

// Windows scan-code physical locations used by the native high-word key consumer.
// Numpad digits follow 0072df55's VK conversion to the number-row records.
const CODE_INDICES = Object.freeze({
  Escape: 1,
  Digit1: 2,
  Digit2: 3,
  Digit3: 4,
  Digit4: 5,
  Digit5: 6,
  Digit6: 7,
  Digit7: 8,
  Digit8: 9,
  Digit9: 10,
  Digit0: 11,
  Minus: 12,
  Equal: 13,
  Backspace: 14,
  Tab: 15,
  KeyQ: 16,
  KeyW: 17,
  KeyE: 18,
  KeyR: 19,
  KeyT: 20,
  KeyY: 21,
  KeyU: 22,
  KeyI: 23,
  KeyO: 24,
  KeyP: 25,
  BracketLeft: 26,
  BracketRight: 27,
  Enter: 28,
  ControlLeft: 29,
  KeyA: 30,
  KeyS: 31,
  KeyD: 32,
  KeyF: 33,
  KeyG: 34,
  KeyH: 35,
  KeyJ: 36,
  KeyK: 37,
  KeyL: 38,
  Semicolon: 39,
  Quote: 40,
  Backquote: 41,
  ShiftLeft: 42,
  Backslash: 43,
  KeyZ: 44,
  KeyX: 45,
  KeyC: 46,
  KeyV: 47,
  KeyB: 48,
  KeyN: 49,
  KeyM: 50,
  Comma: 51,
  Period: 52,
  Slash: 53,
  ShiftRight: 54,
  NumpadMultiply: 55,
  AltLeft: 56,
  Space: 57,
  CapsLock: 58,
  F1: 59,
  F2: 60,
  F3: 61,
  F4: 62,
  F5: 63,
  F6: 64,
  F7: 65,
  F8: 66,
  F9: 67,
  F10: 68,
  NumLock: 69,
  ScrollLock: 70,
  Home: 71,
  ArrowUp: 72,
  PageUp: 73,
  NumpadSubtract: 74,
  ArrowLeft: 75,
  ArrowRight: 77,
  NumpadAdd: 78,
  End: 79,
  ArrowDown: 80,
  PageDown: 81,
  Insert: 82,
  Delete: 83,
  IntlBackslash: 86,
  F11: 87,
  F12: 88,
  ControlRight: 89,
  AltRight: 90,
  // The native keyboard art draws a Windows key between Ctrl and Alt but no record backs it.
  // Its physical position is macOS Command; both use the otherwise unused record 85, which
  // starts unbound and can be assigned in Key Config like any other key.
  MetaLeft: 85,
  MetaRight: 85,
  Numpad0: 11,
  Numpad1: 2,
  Numpad2: 3,
  Numpad3: 4,
  Numpad4: 5,
  Numpad5: 6,
  Numpad6: 7,
  Numpad7: 8,
  Numpad8: 9,
  Numpad9: 10,
});
export const PHYSICAL_CODES = Object.freeze(Object.keys(CODE_INDICES));

export function canonicalKeyIndex(index) {
  if (!Number.isInteger(index) || index < 0 || index > 90) return -1;
  if (index === 54) return 42;
  if (index === 89) return 29;
  if (index === 90) return 56;
  return index;
}

export function keyIndexForCode(code) {
  return canonicalKeyIndex(CODE_INDICES[code] ?? -1);
}

export function isAssignableKey(index) {
  index = canonicalKeyIndex(index);
  return index >= 0 && KEY_COORDINATES[index].x !== 0;
}

export function createDefaultBindings() {
  const keys = Array.from({ length: KEY_COUNT }, () => ({ type: 0, id: 0 }));
  for (const [index, type, id] of DEFAULT_RECORDS) keys[index] = { type, id };
  return { keys, quickSlots: [42, 82, 71, 73, 29, 83, 79, 81] };
}

export function heldActionForCode(code, bindings) {
  const index = keyIndexForCode(code);
  if (index < 0) return null;
  const action = bindingAction(bindings.keys[index]);
  if (action === "Attack") return "attack";
  if (action === "Jump") return "jump";
  if (action === "up" || action === "down" || action === "left" || action === "right") {
    return action;
  }
  return null;
}

// 00a0773d dispatches type4 IDs to window indices; ID9 ->5 constructs
// KeyConfig at 00a05bb5 (00832586). Captions are not action identifiers.
const WINDOW_ACTIONS = Object.freeze({
  0: "Equip",
  1: "Item",
  3: "Skill",
  4: "Friends",
  5: "WorldMap",
  6: "Messenger",
  7: "MiniMap", // 00a0788f ->008590f9 cycles the resident minimap.
  9: "KeyConfig",
  10: "ChatAll",
  11: "ChatWhisper",
  12: "ChatParty",
  13: "ChatBuddy",
  8: "Quest",
  2: "Stat",
  14: "ShortCut", // 00a078da ->00a06cbc constructs0084a560 shortcut menu.
  15: "QuickSlot",
  16: "ExpandChat",
  17: "Guild",
  18: "ChatGuild",
  19: "Party",
  20: "QuestAlarm",
  21: "ChatSpouse",
  22: "MonsterBook",
  23: "CashShop",
  24: "ChatAlliance",
  25: "PartySearch",
  26: "Family",
  27: "Title",
});
const CHARACTER_ACTIONS = Object.freeze({
  50: "Pickup",
  51: "Sit",
  52: "Attack",
  53: "Jump",
  54: "Talk",
});

const RELEASE_ACTIONS = new Set([10, 11, 12, 13, 18, 21, 24]);

/** Original00a0773d selects chat channels on key-up, unlike ordinary window actions. */
export function isReleaseBinding(binding) {
  return binding?.type === 4 && RELEASE_ACTIONS.has(binding.id);
}

export function bindingAction(binding) {
  if (binding?.type === 4) return WINDOW_ACTIONS[binding.id] ?? null;
  if (binding?.type === 5) return CHARACTER_ACTIONS[binding.id] ?? null;
  if (binding?.type === 6 && binding.id >= 100 && binding.id <= 106) {
    return `Expression:${EXPRESSION_NAMES[binding.id - 99]}`;
  }
  if (binding?.type === 9) return DIRECTION_NAMES[binding.id] ?? null;
  return null;
}

const DIRECTION_PALETTE = Object.freeze([
  // Last row of the palette strip — four direction entries identical in shape to
  // other palette items except iconPath is null (direction arrows are CSS-drawn).
  Object.freeze({ type: 9, id: 1, dir: "up",    x: 145, y: 335, name: "DirectionUp" }),
  Object.freeze({ type: 9, id: 2, dir: "left",  x: 179, y: 335, name: "DirectionLeft" }),
  Object.freeze({ type: 9, id: 3, dir: "right", x: 213, y: 335, name: "DirectionRight" }),
  Object.freeze({ type: 9, id: 4, dir: "down",  x: 247, y: 335, name: "DirectionDown" }),
]);

export const ACTION_PALETTE = Object.freeze([
  ...PALETTE_COORDINATES.map(([x, y], paletteIndex) => {
    const type = paletteIndex < 28 ? 4 : paletteIndex < 33 ? 5 : 6;
    const id =
      paletteIndex < 28
        ? paletteIndex
        : paletteIndex < 33
          ? paletteIndex + 22
          : paletteIndex + 67;
    const binding = { type, id };
    return Object.freeze({
      ...binding,
      paletteIndex,
      index: paletteIndex + 91,
      x,
      y,
      name: bindingAction(binding),
      iconPath: `icon/${id}`,
    });
  }),
  ...DIRECTION_PALETTE.map((entry, paletteOffset) =>
    Object.freeze({
      ...entry,
      paletteIndex: PALETTE_COORDINATES.length + paletteOffset,
      index: PALETTE_COORDINATES.length + 91 + paletteOffset,
      iconPath: null,
    }),
  ),
]);

const BINDABLE_USE_GROUPS = new Set([
  200, 201, 202, 205, 212, 221, 226, 227, 236, 238, 245,
]);

/** 004f38f4 admission is independent of locally supported use effects. */
export function itemBindingType(item) {
  if (!item || !Number.isSafeInteger(item.id)) return 0;
  const group = Math.floor(item.id / 10000);
  if (item.category === "Consume") {
    return BINDABLE_USE_GROUPS.has(group) ||
      Math.floor(item.id / 1000) === 2109 ||
      item.id === 2100067
      ? 2
      : 0;
  }
  if (item.category === "Install") return group === 301 ? 2 : 0;
  if (item.category === "Etc") return group === 429 ? 7 : 0;
  if (item.category === "Cash") return cashBindingType(group);
  return 0;
}

function cashBindingType(group) {
  if (group === 524 || group === 530) return 2;
  if (group === 501) return 7;
  if (group === 516) return 3; // 00486845 -> 0048645b -> 004865eb returns classifier 6.
  return 0;
}
