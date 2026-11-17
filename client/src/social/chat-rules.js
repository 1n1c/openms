// Original008d379c/008d549f bound ordinary input to 70 printable ASCII characters.
// This client accepts the same code-unit count but permits any Unicode printable
// character (中文、日本語、한국어、emoji …) so long as it is not a C0/C1 control
// or DEL — matching what the server-side admission in interaction-chat.js
// already allows.
export const CHAT_LIMIT = 70;
export const CHAT_RATE_LIMITS = Object.freeze({
  repeat: 30000,
  flood: 2000,
  cooldown: 2800,
});

/** Strip C0/C1/DEL control characters that the original wire protocol could not
 *  carry, but preserve every other Unicode scalar so that non-Western scripts
 *  and emoji pass through to the chat log and server unchanged. */
export function sanitizeChat(text) {
  return text.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").trim();
}

/** 004904be: shared original four-message gates; UI owns its history and counters. */
export function admitChat(state, text, now) {
  if (now < state.blockedUntil) return false;
  if (now - state.recentStarted > CHAT_RATE_LIMITS.repeat) {
    state.recent.length = 0;
    state.recentStarted = now;
  }
  if (state.recent.length === 4) state.recent.shift();
  state.recent.push(text);
  const repeated =
    state.recent.length === 4 &&
    state.recent.every((previous) => previous === text);
  if (!repeated) {
    state.submitTimes[state.submitIndex] = now;
    state.submitIndex = (state.submitIndex + 1) % state.submitTimes.length;
  }
  if (
    repeated ||
    now - state.submitTimes[state.submitIndex] < CHAT_RATE_LIMITS.flood
  ) {
    state.blockedUntil = now + CHAT_RATE_LIMITS.cooldown;
    return false;
  }
  return true;
}
