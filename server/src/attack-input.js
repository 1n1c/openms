import { PROTOCOL } from "../../shared/protocol.js";

const MAX_EDGES = 1;
const MAX_AGE_TICKS = Math.ceil(2000 / PROTOCOL.TICK_MS);

export function resetAttackInput(actor) {
  actor.attackEdges = [];
  actor.receivedAttack = false;
  actor.combatInputSeq = null;
  actor.attackAdmission = null;
  actor.hitReports?.clear();
}

/** Zero queue — only one pending attack survives at a time, never more.
 *  Movement admission is fully decoupled: a dropped attack never throws.
 *  
 *  Phase-busy presses are NOT dropped — they are buffered into attackEdges
 *  (MAX_EDGES=1).  Unlike the earlier overwrite design, we now KEEP the
 *  first retained edge in the buffer and drop subsequent held-key presses.
 *  Overwriting caused the buffer's inputSeq to lag the phase→idle boundary
 *  by N ticks (one overwrite per held tick during phase!=idle), making
 *  takeAttackInput emit an inputSeq that no longer matched the client's
 *  begin() identity.  Keeping the first retained edge keeps that identity
 *  stable; client soundEcho has a fallback matcher for the rare cases where
 *  identities still drift. */
export function retainAttackInput(actor, sample) {
  const pressed = sample.attack && !actor.receivedAttack;
  actor.receivedAttack = sample.attack;
  if (!pressed) return false;
  const tick = actor.field.tick;
  if (
    sample.targetTick < tick - MAX_AGE_TICKS ||
    sample.targetTick > tick + PROTOCOL.INPUT_LEAD_TICKS
  ) {
    return false;
  }
  // Expire stale entries first so a legitimate late press can still land.
  expireAttackInput(actor);
  if (actor.attackEdges.length >= MAX_EDGES) {
    // Buffer full — drop the new press silently.  The earliest-retained
    // edge already represents "player wants an attack" and will fire at
    // the next phase→idle boundary.  No need to overwrite with later
    // held-key ticks — position/state updates are handled independently
    // by the movement stream, not this attack-edge buffer.
    return false;
  }
  actor.attackEdges.push({
    inputSeq: sample.inputSeq,
    tick: Math.max(tick + 1, sample.targetTick),
    expires: sample.targetTick + MAX_AGE_TICKS,
  });
  actor.attackAdmission = null;
  return true;
}

function expireAttackInput(actor) {
  while (
    actor.attackEdges[0] &&
    actor.attackEdges[0].expires < actor.field.tick
  ) {
    actor.attackEdges.shift();
  }
}

/** Consume each press once, even when its release arrived in the same network burst. */
export function takeAttackInput(actor, ready = true) {
  actor.combatInputSeq = null;
  for (let count = 0; count < MAX_EDGES; count++) {
    if (
      !actor.attackEdges[0] ||
      actor.attackEdges[0].expires >= actor.field.tick
    ) {
      break;
    }
    actor.attackEdges.shift();
  }
  if (!ready) return false;
  const edge = actor.attackEdges[0];
  if (!edge || edge.tick > actor.field.tick) return false;
  actor.attackEdges.shift();
  if (edge.expires < actor.field.tick) return false;
  // Use the buffer-retained inputSeq — it's the identity of the first press
  // that triggered this attack cycle.  Overwrites during phase!=idle would
  // lag the inputSeq behind the phase→idle boundary, but we now drop new
  // presses (retainAttackInput returns false when buffer is full) so the
  // first-retained inputSeq stays stable through held-key continuous fire.
  actor.combatInputSeq = edge.inputSeq;
  return true;
}
