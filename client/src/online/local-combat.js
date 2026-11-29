import { LocalProjectiles } from "./local-projectiles.js";
import { LocalHits } from "./local-hits.js";
import { LocalIncoming } from "./local-incoming.js";
import { localAttackSpec } from "./local-combat-rules.js";
import {
  TimelineBuilder,
  ACTION_TYPES,
} from "../combat/combat-presentation-timeline.js";
import {
  weaponActionDuration,
  weaponActionRelease,
  weaponActionAnimationMs,
} from "../combat/weapon-usage.js";

const MAX_ACTIONS = 32;
const RETAIN_MS = 60000;
const MAX_ATTACK_QUEUE = 1;
const ATTACK_QUEUE_MS = 2000;

/** Local action clock owns presentation only. Server echoes identify the exact request. */
export class LocalCombat {
  constructor(owner, now = () => performance.now()) {
    this.owner = owner;
    this.now = now;
    this.scene = null;
    this.records = new Map();
    this.active = null;
    this.queued = [];
    this.held = false;
    this.sequence = 0;
    this.projectiles = new LocalProjectiles(this);
    this.hits = new LocalHits(this, now);
    this.incoming = new LocalIncoming(this, now);
    this.impacts = new WeakMap();
  }
  bind() {
    const scene = this.owner.hooks.scene();
    if (scene === this.scene) return;
    this.destroy();
    this.scene = scene;
    if (scene) {
      scene.localCombat = this;
      this.incoming.bind();
    }
  }
  input(sample, inputSeq) {
    this.bind();
    const edge = sample.attack && !this.held;
    this.held = sample.attack;
    if (!edge) return;
    if (this.staleActive()) {
      this.held = false;
      return;
    }
    if (!this.current()) {
      this.begin(null, inputSeq);
    }
  }
  /** Suppress attack=true on the wire. Same release condition as
   *  staleActive() — both gates must lift together so every begin()
   *  has a matching wire attack=true.  Gate lifts when server confirms
   *  phase=idle, guaranteeing the previous attack has been fully
   *  processed (projectile queued, hit boxes resolved) before the next
   *  cycle begins.  Never lift on record.confirmed — that fires at
   *  phaseMs=releaseMs (projectile launch, still inside attack). */
  suppressAttack() {
    const record = this.active;
    const entity = this.scene?.views?.get(this.scene.selfId)?.entity;
    if (!record || record.rejected) return false;
    const shouldSuppress = entity?.combatState?.phase !== "idle";
    if (this._suppressActive && !shouldSuppress) {
      this.held = false;
    }
    this._suppressActive = shouldSuppress;
    return shouldSuppress;
  }
  /** Blocks new local predictions until the current record's local animation
   *  duration expires.  Wire events are gated separately by suppressAttack()
   *  (server phase=idle), which defers authority — this method gates only
   *  the local begin() so we never have two overlapping local animations.
   *  Timeout safeguard remains for lost-network fallback. */
  staleActive() {
    const record = this.active;
    if (!record || record.rejected) return false;
    // 和 suppressAttack() 同步释放。
    // 之前 staleActive 只看本地 duration → duration 过期就放行 begin
    // 但 suppressAttack 还在挡 wire（等 server phase→idle）→ begin 和 wire 脱节
    // → begin 用的 inputSeq ≠ server wire 上收到的 inputSeq → identity 漂移
    const entity = this.scene?.views?.get(this.scene.selfId)?.entity;
    if (entity?.combatState?.phase !== "idle") return true;
    const elapsed = this.now() - record.started;
    if (elapsed > record.duration + ATTACK_QUEUE_MS) {
      this.reject(record);
      return false;
    }
    return elapsed < record.duration;
  }
  update() {
    // Always advance timelines — they have their own absolute clock and
    // must fire slots on schedule even when staleActive() gates new begin().
    for (const record of this.records.values()) {
      if (record.rejected || !record.timeline || record.timeline.isComplete()) continue;
      record.timeline.tick(this.now());
    }
    // Held-clear safety net: if input() somehow missed the held-expiry tick,
    // this frame-level gate catches it.
    if (this.staleActive()) return;
    if (!this.current()) {
      this.held = false;
    }
  }
  begin(skillId, identity) {
    this.bind();
    const now = this.now();
    this.prune(now);
    if (
      !identity ||
      !this.scene ||
      this.staleActive() ||
      this.records.size >= MAX_ACTIONS
    ) {
      return null;
    }
    const spec = localAttackSpec(this.owner, skillId, this.sequence++);
    const action = spec && this.owner.scene.actor.actions.get(spec.action);
    if (!action) return null;
    const duration =
      spec.speed === null
        ? action.duration
        : weaponActionDuration(action, spec.speed);
    const record = {
      ...spec,
      identity,
      skillId,
      started: now,
      duration,
      confirmed: false,
      rejected: false,
      soundPlayed: false,
    };
    record.release = weaponActionRelease(action, record.duration);
    this.records.set(identity, record);
    this.active = record;
    // Magic/heal skills share melee weapon action names (e.g. swingO1) via
    // skill-action-rules fallback. Tell tryPlayAfterimage to skip the weapon
    // afterimage for this pose — the skill provides its own spell visuals.
    if (
      record.spec &&
      (record.spec.kind === "magic" ||
        record.spec.magic ||
        record.spec.kind === "heal")
    ) {
      this.owner.scene.actor._skipAfterimageOnce = true;
    }
    this.owner.scene.actor.setAction(record.action, "once", true);

    // --- Pre-combat setup: projectiles + hits first so their flags populate ---
    this.projectiles.begin(record);
    this.hits.begin(record);
    // hits.begin may have returned early (magic-without-rectangle, charge, etc.)
    // — hitScheduled remains falsy and Timeline correctly skips HIT_PRESENT.

    // --- Timeline: absolute-time presentation scheduler ---
    // Every slot in this timeline is pinned to record.started + authored offset.
    // Server RTT or phase cannot reposition a slot; mergeAuthoritative() only
    // refines payload values after a slot is placed.  Must run after projectiles
    // + hits so record.projectile / record.hitRay / record.hitScheduled are set.
    const timeline = this.buildTimeline(record);
    record.timeline = timeline;
    timeline.setConsumer((action) => this.onTimelineAction(record, action));

    if (record.sfx) {
      // Mark soundPlayed SYNCHRONOUSLY here so soundEcho can skip the
      // server-side echo — we own this sound and Timeline will fire it at
      // the authored release time.
      record.soundPlayed = true;
    }

    return record;
  }

  /** Build the absolute-time presentation timeline for one attack record.
   *  Every slot's absolute time = record.started + authored offset.
   *  v0.2 carries sfx + melee hitPresent slots. Projectile hitPresent keeps
   *  scene-events.projectile scheduling until mergeAuthoritative lands. */
  buildTimeline(record) {
    const t = new TimelineBuilder(record.started, this.now);
    // sfx at release time — matches authored beat (sdlMS load_beat_time).
    if (record.sfx) {
      t.addOffset(
        record.release,
        ACTION_TYPES.SFX,
        { sfx: record.sfx },
        `sfx:${record.identity}`,
      );
    }
    // HIT_PRESENT: melee attacks (no projectile) pin at authored release.
    // Projectile attacks defer to scene-events.projectile scheduling which has
    // authoritative durationMs - 16 (fired when the server projectile event lands).
    if (record.hitScheduled && !record.hitRay) {
      t.addOffset(
        record.release,
        ACTION_TYPES.HIT_PRESENT,
        // Clone so Timeline payload and record.resolved don't share reference.
        // mergeAuthoritative() pushes server-format entries into payload.resolvedTargets
        // ({ targetId, damage, critical, fromServer: true } — no view/rolls), and
        // presentResolved iterates record.resolved expecting { view, rolls } entries.
        // Without the clone, mergeAuthoritative pollutes record.resolved → crash.
        { resolvedTargets: record.resolved ? [...record.resolved] : [] },
        `hit:${record.identity}`,
      );
    }
    // Complete marker at duration so tick() has a natural tail.
    t.addOffset(record.duration, ACTION_TYPES.COMPLETE, {}, `done:${record.identity}`);
    return t.build();
  }

  /** Timeline consumer — called for each slot whose absolute time passes. */
  onTimelineAction(record, action) {
    if (record.rejected) return;
    switch (action.type) {
      case ACTION_TYPES.SFX:
        this.owner.audio.onPlayerAttack(action.payload.sfx);
        break;
      case ACTION_TYPES.HIT_PRESENT:
        // Timeline owns hitPresent for melee attacks. Projectile attacks still
        // route through scene-events.projectile → hits.schedule.
        this.hits.presentResolved(record);
        break;
      case ACTION_TYPES.COMPLETE:
        // No-op for now; hook for future (clear record, trigger next attack, etc.)
        break;
    }
  }
  current(now = this.now()) {
    const record = this.active;
    if (!record || record.rejected) return null;
    const elapsed = now - record.started;
    // Animation wall clock owns visual timing — once duration expires
    // the compiled frames have been fully walked and the final pose
    // must not stall an extra ~100ms waiting for the server's phase→idle
    // echo.  staleActive()/suppressAttack() still gate new begin() on
    // combatState.phase, so dropping the tail gap here cannot admit a
    // misaligned next attack.
    if (elapsed < record.duration) return record;
    return null;
  }
  match(state) {
    if (!state) return null;
    const key = state.feedbackId ?? state.inputSeq;
    return this.records.get(key) ?? null;
  }
  /** Like match(), but falls back to the freshest active self-owned record
   *  when exact identity lookup misses.  This bridges the client begin()
   *  identity and the server-echoed inputSeq when held-key continuous fire
   *  makes the server's buffer-retained inputSeq lag behind by N ticks.
   *  Used by soundEcho, ammunitionEcho, and scene-events.projectile() —
   *  every path that needs to tie a server event back to the client's
   *  originating local record. */
  matchOrFallback(state) {
    let record = this.match(state);
    if (record) return record;
    const now = this.now();
    let freshest = null;
    for (const candidate of this.records.values()) {
      if (candidate.rejected) continue;
      const age = now - candidate.started;
      if (age > candidate.duration + 1000) continue;
      if (!freshest || candidate.started > freshest.started) {
        freshest = candidate;
      }
    }
    return freshest;
  }
  owns(entity) {
    return (
      entity.id === this.scene?.selfId &&
      entity.combatState?.phase !== "dead" &&
      Boolean(this.current() || this.match(entity.combatState))
    );
  }
  observe(entity) {
    const record = this.match(entity.combatState);
    if (record) record.confirmed = true;
    if (entity.combatState?.phase === "dead") {
      this.reject(this.active);
      this.queued.length = 0;
      this.incoming.motion?.clear();
      this.incoming.hitRemainingMs = 0;
    }
  }
  movementLock(message, predictedLock) {
    if (message.authoritative) return message.motion.movementLocked;
    if (predictedLock !== undefined) {
      if (message.combat?.locked && !this.match(message.combat)) return true;
      return predictedLock;
    }
    if (this.current()) return true;
    if (message.combat?.locked && this.match(message.combat)) return false;
    return Boolean(message.combat?.locked);
  }
  draw(animation) {
    const record = this.current();
    if (!record) return false;
    animation.setAction(record.action, "once");
    const elapsed = Math.max(0, this.now() - record.started);
    animation.seek(
      record.speed === null
        ? elapsed
        : weaponActionAnimationMs(animation.current, record.speed, elapsed),
    );
    return true;
  }
  soundEcho(event) {
    // Only our own attacks need echo suppression — mob attacks don't have
    // a local mirror that double-plays.
    if (event.actorId !== this.scene?.selfId) return false;
    const record = this.matchOrFallback(event);
    if (record) record.confirmed = true;
    return Boolean(record?.soundPlayed);
  }
  /** Audio and scene publication share one decision even when their consumers run apart.
   *
   *  As of Timeline (step2c): before the legacy consume dance, merge authoritative
   *  outcome into the owning record's Timeline so that pending HIT_PRESENT slots pick
   *  up the server's damage / critical / targetId — but their absolute fire time stays
   *  pinned to authored release.  mergeAuthoritative returns null when no timeline
   *  matches (e.g. mob attacks, which don't own a record), and is a no-op there.
   *
   *  Hitbox mismatch fix: server impact may carry a target the client's authored
   *  hitRectangle missed (slightly out-of-range for weapons with discrete rectangles
   *  like polearm).  When takePrediction() returns null for a positive-damage impact,
   *  the pending queue is empty → client never spawned hitEffect.  After mergeAuthoritative
   *  refines Timeline payload (and possibly pushed a fromServer target into slot.resolvedTargets),
   *  if the Timeline slot has already fired we must补 present immediately — otherwise
   *  we'd have onMobHit (damage popup) but no hitEffect or mob hit reaction. */
  consumeImpact(event) {
    // 1. Refine Timeline first — server impact is confirmation, not a trigger.
    const record = this.matchOrFallback(event);
    let timelineSlot = null;
    if (record?.timeline) {
      timelineSlot = record.timeline.mergeAuthoritative(
        `hit:${record.identity}`,
        {
          targetId: event.targetId,
          damage: event.damage,
          critical: event.critical,
          line: event.line,
          skillId: event.skillId,
        },
      );
      // Sync fromServer targets into record.resolved so presentResolved sees them
      // when the Timeline HIT_PRESENT slot fires later. mergeAuthoritative pushed
      // into slot.payload.resolvedTargets but presentResolved iterates record.resolved.
      if (
        timelineSlot &&
        !timelineSlot.done &&
        timelineSlot.payload.resolvedTargets
      ) {
        if (!record.resolved) record.resolved = [];
        for (const t of timelineSlot.payload.resolvedTargets) {
          if (t.fromServer) {
            const view = this.owner.scene?.views?.get(t.targetId);
            if (view && !record.resolved.some((r) => r.view?.entity?.id === t.targetId)) {
              record.resolved.push({ view, rolls: [{ amount: t.damage ?? 0, critical: t.critical ?? false }] });
            }
          }
        }
      }
    }
    // 2. Return honest { soundPlayed, hitEffectPlayed } — ALWAYS a plain object.
    //    scene-events.damage() reads consumed.soundPlayed; undefined crashes.
    let normalized;
    if (this.impacts.has(event)) {
      // Already processed this exact event object — return cached result.
      return this.impacts.get(event);
    }
    const hitsResult = this.hits.consume(event);
    const incomingResult = this.incoming.consume(event);
    if (hitsResult && typeof hitsResult === "object") {
      normalized = hitsResult;
    } else if (hitsResult) {
      normalized = { soundPlayed: true, hitEffectPlayed: false };
    } else {
      normalized = { soundPlayed: Boolean(incomingResult), hitEffectPlayed: false };
    }
    // 3. Hitbox mismatch patch — SUPPLEMENT only what Timeline missed.
    //    Triggered when client hitbox sweep resolves nothing but server
    //    confirms a hit (hitbox miss scenario). Also handles RAF violation
    //    where Timeline slot time passed but tick() hasn't run yet.
    const recordAfter = this.matchOrFallback(event);
    const targetId = event.targetId ?? "unknown";
    if (!recordAfter) { this.impacts.set(event, normalized); return normalized; }
    if (recordAfter.rejected) { this.impacts.set(event, normalized); return normalized; }
    const hitSlot = recordAfter.timeline?.actions?.find(
      (a) => a.type === ACTION_TYPES.HIT_PRESENT,
    );
    let hitSlotDone = hitSlot ? hitSlot.done : true;
    // Tick flush: under heavy load (RAF violation) localCombat.update() may
    // not have tick()'d yet even though hitSlot.absTimeMs is in the past.
    // Force a tick so Timeline fires immediately rather than waiting for next frame.
    if (!hitSlotDone && hitSlot.absTimeMs <= this.now()) {
      recordAfter.timeline.tick(this.now());
      hitSlotDone = recordAfter.timeline.actions.find(
        (a) => a.type === ACTION_TYPES.HIT_PRESENT,
      )?.done ?? hitSlotDone;
    }
    const timelinePresented = Boolean(
      recordAfter.resolved?.some(
        (r) => r?.view?.entity?.id === targetId,
      ),
    );
    if (!hitSlotDone) { this.impacts.set(event, normalized); return normalized; }
    if (timelinePresented) { this.impacts.set(event, normalized); return normalized; }
    // Timeline done + target NOT in record.resolved = hitbox miss → supplement.
    const viewAfter = this.owner.scene?.views?.get(targetId);
    const hasPosition = !!(event.position?.x !== undefined);
    if (viewAfter || hasPosition) {
      if (viewAfter) {
        const rolls = [
          { amount: event.damage, critical: event.critical ?? false },
        ];
        this.hits.present(recordAfter, viewAfter, rolls, { forceSpawn: true, allowDeadTarget: Boolean(event.lethal) });
      } else {
        this.hits.presentHitEffectFromPosition(event, recordAfter, true);
      }
      normalized.hitEffectPlayed = true;
    }
    this.impacts.set(event, normalized);
    return normalized;
  }
  reject(record) {
    if (!record) return;
    record.rejected = true;
    record.timeline?.cancel();
    this.projectiles.cancel(record);
    this.hits.cancel(record);
    if (this.active === record) this.active = null;
  }
  prune(now) {
    for (const [id, record] of this.records) {
      if (
        now - record.started >= RETAIN_MS ||
        (record.confirmed && now - record.started > 5000)
      ) {
        this.reject(record);
        this.records.delete(id);
      }
    }
  }
  snapshot() {
    const entity = this.scene?.views.get(this.scene.selfId)?.entity;
    return {
      active: this.current()?.identity ?? null,
      observed: entity
        ? { ...entity.combatState, owned: this.owns(entity) }
        : null,
      projectiles: this.projectiles.flights.size,
      incoming: this.incoming.pending.size,
      incomingAt: this.incoming.presentedAt,
      hitPreview: this.incoming.motion?.sourceId ?? null,
      records: [...this.records.values()].map((record) => ({
        identity: record.identity,
        skillId: record.skillId,
        action: record.action,
        age: this.now() - record.started,
        duration: record.duration,
        confirmed: record.confirmed,
        rejected: record.rejected,
        previewCount: record.previewCount ?? 0,
        serverProjectile: record.serverProjectile ?? false,
        predicted: Boolean(record.hitScheduled),
      })),
    };
  }
  destroy() {
    for (const record of this.records.values()) this.reject(record);
    this.hits.destroy();
    this.incoming.destroy();
    if (this.scene) this.scene.localCombat = null;
    this.scene = null;
    this.records.clear();
    this.active = null;
    this.held = false;
    this.queued.length = 0;
  }
}
