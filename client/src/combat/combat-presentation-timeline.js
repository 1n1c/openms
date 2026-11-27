/**
 * CombatPresentationTimeline — absolute-time scheduler for battle presentation.
 *
 * Every presentation event for a single attack/skill is scheduled against a
 * fixed absolute wall-clock (`performance.now()`) at creation time, keyed by
 * an authored offset from the attack's `started` timestamp.  The timeline
 * drives its actions purely from authored timing — RTT or server state cannot
 * re-position a slot that has already been placed.
 *
 * mergeAuthoritative() lets the server confirm or refine the outcome of an
 * action slot (damage value, critical flag, target list, projectile impact
 * position) without moving the slot's absolute time.  If the slot has already
 * fired, confirmation is purely bookkeeping; if not yet fired, the payload
 * mutates in-place so the fired action sees authoritative numbers.
 *
 * Slots are uniquely addressable via a `mergeKey` so mergeAuthoritative can
 * locate them without depending on insertion order.
 *
 * ## Action shape
 * ```
 * {
 *   absTimeMs: number,              // performance.now() absolute time to fire
 *   type: 'setAction'|'sfx'|'afterimage'|'hitPresent'|'projectileLaunch'|'complete',
 *   payload: object,                // type-specific data, mutated by mergeAuthoritative
 *   mergeKey: string | null,        // server impact key, e.g. 'impact:targetId'
 *   done: boolean,                  // tick() sets true after firing
 *   merged: boolean,                // mergeAuthoritative() sets true after server confirm
 * }
 * ```
 *
 * This is the first step (v0.1): sfx + hitPresent + projectileLaunch actions,
 * migrated from the three dispersed setTimeout/schedule calls inside LocalCombat
 * and LocalHits.  All existing consumers (LocalHits.presentResolved, audio.onPlayerAttack)
 * remain unchanged — this timeline only centralises scheduling so every slot has a
 * single owner and a single absolute time.
 */

export const ACTION_TYPES = Object.freeze({
  SET_ACTION: "setAction",
  SFX: "sfx",
  AFTERIMAGE: "afterimage",
  HIT_PRESENT: "hitPresent",
  PROJECTILE_LAUNCH: "projectileLaunch",
  COMPLETE: "complete",
});

export class TimelineAction {
  constructor(absTimeMs, type, payload, mergeKey = null) {
    this.absTimeMs = absTimeMs;
    this.type = type;
    this.payload = payload;
    this.mergeKey = mergeKey;
    this.done = false;
    this.merged = false;
  }
}

/**
 * Builder-friendly factory for one attack timeline.
 * Usage:
 *   const t = TimelineFactory.forAttack(record, now);
 *   // ... add slots ...
 *   const timeline = t.build();
 */
export class TimelineBuilder {
  constructor(started, now = () => performance.now()) {
    this.started = started;
    this.now = now;
    this.actions = [];
  }

  /** Offset from record.started in ms. */
  addOffset(offsetMs, type, payload, mergeKey = null) {
    this.actions.push(
      new TimelineAction(this.started + offsetMs, type, payload, mergeKey),
    );
    return this;
  }

  /** Absolute performance.now() timestamp. */
  addAt(absTimeMs, type, payload, mergeKey = null) {
    this.actions.push(new TimelineAction(absTimeMs, type, payload, mergeKey));
    return this;
  }

  build() {
    // Sort by absolute time; equal times run in insertion order.
    this.actions.sort((a, b) => a.absTimeMs - b.absTimeMs);
    return new CombatPresentationTimeline(this.actions, this.started, this.now);
  }
}

export class CombatPresentationTimeline {
  constructor(actions, started, now = () => performance.now()) {
    this.actions = actions;
    this.started = started;
    this.now = now;
    this.consumer = null; // injected by LocalCombat: { onAction(action) }
  }

  setConsumer(consumer) {
    this.consumer = consumer;
  }

  /** Fire every slot whose absTimeMs <= now and is not yet done. */
  tick(now = this.now()) {
    let fired = 0;
    for (const action of this.actions) {
      if (action.done) continue;
      if (action.absTimeMs > now) break; // sorted — rest are later
      action.done = true;
      fired++;
      try {
        this.consumer?.(action);
      } catch (err) {
        // Don't let one action failure suppress later slots — timeline integrity
        // matters more than surfacing every exception here.
        console.warn("[timeline] action failed:", action.type, err);
      }
    }
    return fired;
  }

  /** True when every slot has fired. */
  isComplete() {
    return this.actions.every((a) => a.done);
  }

  /** Server authoritative confirmation/refinement.
   *
   *  Matches by mergeKey. If slot exists and is not yet done, merge the
   *  authoritative data into its payload so the fired action sees the correct
   *  numbers but still fires at its original absolute time.
   *
   *  If the slot already fired, just mark `merged = true` so callers know the
   *  server confirmed it — but never re-fire.
   *
   *  Returns the matched slot or null if no mergeKey match. */
  mergeAuthoritative(mergeKey, authoritativeData) {
    if (!mergeKey) return null;
    const slot = this.actions.find(
      (a) => a.mergeKey === mergeKey,
    );
    if (!slot) return null;
    slot.merged = true;
    if (!slot.done && authoritativeData) {
      // In-place merge into payload. Strategy depends on slot type:
      switch (slot.type) {
        case ACTION_TYPES.HIT_PRESENT: {
          // authoritativeData = { targetId, damage, critical, line }
          // Overlay onto the slot's resolvedTargets list if it has one;
          // otherwise store for the action to pick up when it fires.
          const targets = slot.payload.resolvedTargets;
          if (Array.isArray(targets)) {
            // If server narrows to one target, keep that; otherwise supplement.
            if (authoritativeData.targetId) {
              const existing = targets.find(
                (t) => t.view?.entity?.id === authoritativeData.targetId,
              );
              if (existing) {
                existing.damage = authoritativeData.damage;
                existing.critical = authoritativeData.critical;
              } else {
                targets.push({
                  targetId: authoritativeData.targetId,
                  damage: authoritativeData.damage,
                  critical: authoritativeData.critical,
                  fromServer: true,
                });
              }
            }
          }
          // Always let presentResolved see the authoritative outcome even if
          // local resolution disagreed — it checks slot.resolvedTargets.
          slot.payload.authoritativeDamage = authoritativeData.damage;
          slot.payload.authoritativeCritical = authoritativeData.critical;
          break;
        }
        case ACTION_TYPES.PROJECTILE_LAUNCH: {
          // authoritativeData = { targetId, impact: {x,y}, durationMs }
          Object.assign(slot.payload, authoritativeData);
          break;
        }
        default: {
          // For future action types (afterimage position overrides, etc.)
          Object.assign(slot.payload, authoritativeData);
        }
      }
    }
    return slot;
  }

  /** Discard any slot not yet fired. Used on record rejection. */
  cancel() {
    for (const a of this.actions) {
      if (!a.done) a.done = true; // skip on next tick (consumer won't fire)
    }
  }

  /** Dynamically insert a new slot AFTER build.
   *
   *  Used for projectile attacks where the authoritative flight duration only
   *  arrives with the server's projectile event — the client cannot pin the
   *  HIT_PRESENT absolute time at key-press edge.
   *
   *  Returns false if insertion is pointless (Timeline already complete, or
   *  the slot would fire in the past).  Callers usually gate on !complete first. */
  insertSlot(action) {
    if (this.isComplete()) return false;
    const now = this.now();
    if (action.absTimeMs <= now) {
      // Too late to schedule — caller should handle this (e.g. fire immediately).
      return false;
    }
    this.actions.push(action);
    this.actions.sort((a, b) => a.absTimeMs - b.absTimeMs);
    return true;
  }

  /** Convenience: total duration from first to last slot, in ms. */
  durationMs() {
    if (!this.actions.length) return 0;
    return (
      this.actions[this.actions.length - 1].absTimeMs -
      this.actions[0].absTimeMs
    );
  }
}
