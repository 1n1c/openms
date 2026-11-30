import { GameplayEffects } from "../audio/gameplay-effects.js";
import { CombatPresentation } from "../combat/combat-presentation.js";
import { SpeechBubbles } from "../rendering/speech-bubbles.js";
import { weaponHitGroup, MELEE_ACTIONS } from "../combat/weapon-usage.js";
import { weaponActionDuration, weaponActionRelease } from "../combat/weapon-usage.js";
import { TimelineAction, ACTION_TYPES } from "../combat/combat-presentation-timeline.js";

const MAX_PROJECTILE_EVENTS = 1024;
const PROJECTILE_EVENT_LIFETIME = 10000;
/** Field-owned consumers of accepted events; no damage or delivery is predicted. */
export class SceneEvents {
  constructor(owner, app) {
    this.owner = owner;
    this.app = app;
    this.combat = new CombatPresentation(app, owner.services);
    this.combat.setScene(owner.scene);
    this.speech = new Map();
    this.speechMessages = new Map();
    this.seenChat = new Set();
    this.pose = { x: 0, headY: 0 };
    this.projectiles = new Map();
    this.projectileCount = 0;
    this.enchant = new GameplayEffects(owner.services);
  }

  async prepare(signal) {
    const catalog = this.owner.catalog;
    await this.combat.prepare(
      catalog.audiovisual,
      signal,
      catalog.ui.avatar.projectiles,
      catalog.ui.avatar.hitEffects,
    );
    await this.enchant.prepare(catalog.audiovisual, signal, [
      "Enchant/Success",
      "Enchant/Failure",
    ]);
    await this.prepareSpeech(this.owner.selfId);
  }

  async event(message) {
    const event = message.event;
    if (event.kind === "equipment.enhancement") this.enhancement(event);
    else if (event.kind === "combat.attack") this.attack(event);
    else if (event.kind === "combat.impact") this.damage(event);
    else if (event.kind === "projectile") this.projectile(event);
    else if (event.kind === "drop.pickup") this.owner.drops.pickup(event);
    else if (event.kind === "drop.explode") this.owner.drops.explode(event);
    else if (event.kind === "combat.recovery" || event.kind === "drop.effect") {
      this.recovery(event);
    } else if (event.kind === "skill.magnet") {
      const view = this.owner.views.get(event.targetId);
      if (view) this.combat.onMagnetResult(this.target(view), event.success);
    } else if (event.kind === "chat" && event.channel === "map") {
      await this.chat(event);
    } else if (event.kind === "combat.incoming-preview") {
      this.incomingPreview(event);
    }
  }

  enhancement(event) {
    const view = this.owner.views.get(event.actorId);
    if (view) {
      this.enchant.play(
        event.outcome === "success" ? "Enchant/Success" : "Enchant/Failure",
        this.owner.scene,
        this.target(view),
      );
    }
  }

  /** Server authoritative attack confirmation — use server-selected action (melee vs ranged)
   *  to override the client's local prediction, since client-side cannot probe mob position
   *  at prediction time (scene.entities only has render-layer data, not physics/simulation). */
  attack(event) {
    const selfId = this.owner.selfId;
    if (!selfId || event.actorId !== selfId) return;
    const record = this.owner.localCombat?.match(event);
    if (!record) return;
    if (event.action && record.action !== event.action) {
      // Only override when melee ↔ ranged type differs.
      // swingT1 vs swingT3 (both melee) or shoot1 vs shoot2 (both ranged)
      // keep client prediction to avoid one-frame animation flicker.
      const MELEE_SET = new Set(MELEE_ACTIONS.flat());
      const clientIsMelee = MELEE_SET.has(record.action);
      const serverIsMelee = MELEE_SET.has(event.action);
      if (clientIsMelee !== serverIsMelee) {
        record.action = event.action;
        // If server says it's melee but client predicted ranged, cancel the arrow
        if (record.projectile && serverIsMelee) {
          this.owner.localCombat?.projectiles.cancel(record);
          record.projectile = null;
          record.hitRay = false;
        }
        this.owner.actor?.setAction(event.action, "once", true);
      }
    }
    record.confirmed = true;
  }

  projectile(event) {
    if (this.projectileCount >= MAX_PROJECTILE_EVENTS) {
      throw new Error("Online projectile event residency limit");
    }
    // Reconcile local hit prediction with authoritative server targetId.
    if (event.actorId === this.owner.selfId) {
      const record = this.owner.localCombat?.match(event);
      if (record) {
        const hits = this.owner.localCombat?.hits;
        hits?.overrideProjectileTarget(record, event.targetId);
        record.projectileDestination = event.destination;
        // Authoritative projectile duration only known when server event lands —
        // Timeline.insertSlot adds HIT_PRESENT dynamically at pinned absolute time
        // (record.started + durationMs - 16), immune to further RTT drift.
        const timeline = record.timeline;
        const hitOffsetMs = Math.max(0, event.durationMs - 16);
        if (timeline && !timeline.isComplete()) {
          const inserted = timeline.insertSlot(
            new TimelineAction(
              record.started + hitOffsetMs,
              ACTION_TYPES.HIT_PRESENT,
              { resolvedTargets: record.resolved },
              `hit:${record.identity}`,
            ),
          );
          if (!inserted) {
            // Timeline was already complete or slot fires in the past — fall back.
            record.hitTimer = hits.schedule(
              record,
              hitOffsetMs,
              () => hits.presentResolved(record),
            );
          }
          // Clear old timer field so LocalHits.cancel() doesn't try clearTimeout
          // on something we never scheduled. Timeline.cancel() handles teardown.
          record.hitTimer = null;
        } else {
          // Timeline unavailable (defensive: shouldn't happen in normal flow).
          record.hitTimer = hits.schedule(
            record,
            hitOffsetMs,
            () => hits.presentResolved(record),
          );
        }
      }
    }
    if (!this.owner.localCombat?.projectiles.ammunitionEcho(event)) {
      const impact = event.impact;
      const flightEnd =
        impact && (impact.x !== 0 || impact.y !== 0) ? impact : event.destination;
      this.combat.onProjectile({
        projectileId: event.templateId,
        facing: event.facing,
        x: event.source.x,
        y: event.source.y,
        endX: flightEnd.x,
        endY: flightEnd.y,
        duration: event.durationMs,
        target: null,
      });
    }
    let action = this.projectiles.get(event.actionId);
    if (!action) {
      action = new Map();
      this.projectiles.set(event.actionId, action);
    }
    if (!action.has(event.targetId)) this.projectileCount++;
    action.set(event.targetId, { event, age: 0 });
  }

  impact(event, hit) {
    const action = this.projectiles.get(event.actionId);
    const projectile = action?.get(hit.targetId);
    if (!projectile) return;
    action.delete(hit.targetId);
    this.projectileCount--;
    if (!action.size) this.projectiles.delete(event.actionId);
    if (hit.outcome === "hit") {
      // impact point = ray与mob body的实际交点（server已预计算）
      // fallback到destination（body中心），兼容旧版本没发impact字段的情况
      const position = projectile.event.impact ?? projectile.event.destination;
      this.combat.onProjectileImpact(
        projectile.event.templateId,
        position,
        projectile.event.facing,
      );
    }
  }

  target(view) {
    if (!view.combatTarget) {
      view.combatTarget = {
        get x() {
          return view.drawX;
        },
        get y() {
          return view.drawY;
        },
        get presentation() {
          return view.animation;
        },
      };
    }
    return view.combatTarget;
  }
  reserveNumber() {
    const numbers = this.combat.snapshot();
    const required = numbers.active + numbers.pending + 1;
    if (required > numbers.hardCapacity) {
      throw new Error("Online confirmed damage number residency limit");
    }
    if (required > numbers.capacity) this.combat.growNumbers(required);
  }
  damage(event) {
    if (event.actorId === this.owner.selfId && event.damage > 0) {
      this.owner._myMobHits.set(event.targetId, performance.now());
    }
    this.impact(event, {
      targetId: event.targetId,
      outcome: event.damage > 0 ? "hit" : "miss",
    });
    const combat = this.owner.localCombat;
    const consumed = combat ? combat.consumeImpact(event) : { soundPlayed: false, hitEffectPlayed: false };
    const incomingCause = event.cause === "mob-attack" || event.cause === "contact" || event.cause === "fall";
    if (!incomingCause && event.damage > 0) {
      const view = this.owner.views.get(event.targetId);
      if (view) {
        this.reserveNumber();
        const target = this.target(view);
        // Cache mob templateId on SceneEvents so ui.js impactAudio can still
        // find it after snapshot replace removes both view and entity before the
        // lethal combat.impact event arrives. Audio needs templateId to pick SFX.
        if (target?.kind === "mob") {
          this._mobHitCache ??= new Map();
          this._mobHitCache.set(event.targetId, target);
        }
        if (event.skillId > 0) {
          this.combat.onSkillDamageLine(target, event.damage, {
            line: event.line ?? 0,
            critical: event.critical,
            skillId: event.skillId,
          });
        } else {
          this.combat.onMobHit(target, event.damage, event.critical);
        }
        // Audio (onMobHit/onMobDeath) is owned by ui.js impactAudio — it handles
        // skipAuthority via consumeImpact.soundPlayed and staggers multi-line
        // projectile skill hits by line*120ms for human-audible separation.
        // This path only owns hit.img spark for skill impacts, which ui.js does
        // not produce. consumeImpact.hitEffectPlayed guards against double-spawn
        // when Timeline FIRING supplement path already presented for this line.
        if (!consumed.hitEffectPlayed) {
          const lineIndex = event.line ?? 0;
          const sparkDelayMs = lineIndex * 120; // align visual with ui.js sound stagger
          const spawnSpark = () => this.spawnHitEffectForSkill(event);
          if (sparkDelayMs > 0) setTimeout(spawnSpark, sparkDelayMs);
          else spawnSpark();
        }
      } else {
        // View already gone — snapshot race killed the mob before this impact
        // arrived. Try to show damage numbers from cached target, and always
        // fall back to event.position for hit.img spark.
        const cachedTarget = this._mobHitCache?.get(event.targetId);
        if (cachedTarget) {
          this.reserveNumber();
          if (event.skillId > 0) {
            this.combat.onSkillDamageLine(cachedTarget, event.damage, {
              line: event.line ?? 0,
              critical: event.critical,
              skillId: event.skillId,
            });
          } else {
            this.combat.onMobHit(cachedTarget, event.damage, event.critical);
          }
        }
        if (!consumed.hitEffectPlayed && event.position) {
          const lineIndex = event.line ?? 0;
          const sparkDelayMs = lineIndex * 120;
          const spawnSpark = () => this.spawnHitEffectForSkill(event);
          if (sparkDelayMs > 0) setTimeout(spawnSpark, sparkDelayMs);
          else spawnSpark();
        }
      }
    } else if (!consumed.soundPlayed && incomingCause && event.targetId === this.owner.selfId) {
      combat?.incoming?.fallbackPresent(event.damage, event.actorId);
    }
  }

  /** hit.img spark for skill impacts. Mirrors spawnHitEffect's weapon→variant
   *  logic but accepts a server combat.impact event instead of a basic hit. */
  spawnHitEffectForSkill(event) {
    const actor = this.owner.scene?.actor;
    const weaponType = actor?.avatar?.combat?.weaponType;
    if (!weaponType) return;
    const group = weaponHitGroup(weaponType);
    if (!group) return;
    const combat = this.owner.localCombat;
    if (combat?.hits && !combat.hits.tryMarkHitEffectSpawned(event.targetId, null, event.line ?? 0)) return;
    const variant = `${group}${Math.random() < 0.5 ? "1" : "2"}`;
    const pos = event.position;
    if (!pos) return;
    this.combat.onHitEffect(pos.x, pos.y, event.facing ?? 1, variant);
  }

  /** Spawn hit.img spark effect for outgoing basic melee hits.
   *  Only sword/sharp and mace/blunt weapons get hit.img sparks; ranged/magic
   *  weapons use their own Skill.wz visuals and skip this. */
  spawnHitEffect(event) {
    if (event.cause !== "basic") return;
    const actor = this.owner.scene?.actor;
    const weaponType = actor?.avatar?.combat?.weaponType;
    if (!weaponType) return;
    const group = weaponHitGroup(weaponType);
    if (!group) return;
    // 优先用 record.projectileDestination（服务器算的 body center），
    // 否则回退到 event.position（mob 锚点/脚底）
    let pos = null;
    const combat = this.owner.localCombat;
    if (combat) {
      const record = combat.match(event);
      if (record?.projectileDestination) pos = record.projectileDestination;
    }
    if (!pos) pos = event.position;
    if (!pos) return;
    // Shared dedupe: try the LocalHits Map first (local prediction path may
    // have already spawned at release frame). Fall back to our own Map if
    // localCombat is not yet wired up.  Keyed by attack identity + targetId
    // so consecutive attacks on the same mob each get their own spark.
    const hits = this.owner.localCombat?.hits;
    if (hits) {
      const recordIdentity = combat?.match(event)?.identity;
      if (!hits.tryMarkHitEffectSpawned(event.targetId, recordIdentity)) return;
    } else {
      const now = performance.now();
      const last = this._hitFxDedupe?.get(event.targetId);
      if (last !== undefined && now - last < 300) return;
      if (!this._hitFxDedupe) this._hitFxDedupe = new Map();
      this._hitFxDedupe.set(event.targetId, now);
    }
    const variant = `${group}${Math.random() < 0.5 ? "1" : "2"}`;
    const facing = actor?.animation?.container?.scale?.x < 0 ? -1 : 1;
    this.combat.onHitEffect(pos.x, pos.y, facing, variant);
  }

  /** Phase 4 (RNG sync route A): store server-authoritative incoming damage
   *  previews so LocalIncoming can render using the server's RNG roll instead
   *  of its own divergent local roll. */
  incomingPreview(event) {
    const incoming = this.owner.localCombat?.incoming;
    if (!incoming) return;
    incoming.ingestPreview(event.mobId, event.attackAction, event.previews);
  }
  recovery(event) {
    if (event.hp <= 0) return;
    const view = this.owner.views.get(event.actorId);
    if (!view) return;
    this.reserveNumber();
    const geometry = view.animation.current.geometry[view.animation.frame];
    this.combat.show(
      event.hp,
      1,
      this.combat.fixedNumberPlacement(view.drawX, view.drawY + geometry.y),
    );
  }

  async chat(event) {
    const view = this.owner.views.get(event.senderId);
    if (!view?.entity.appearance) return;
    const key = `${event.senderId}:${event.messageId}`;
    if (this.seenChat.has(key)) return;
    if (this.seenChat.size >= 128) {
      this.seenChat.delete(this.seenChat.values().next().value);
    }
    this.seenChat.add(key);
    this.speechMessages.set(event.senderId, event.messageId);
    const prepared = this.speech.get(event.senderId);
    const speech = prepared?.resource
      ? prepared
      : await this.prepareSpeech(event.senderId);
    if (this.speechMessages.get(event.senderId) === event.messageId) {
      speech.show(event.text, event.senderName);
    }
  }
  async prepareSpeech(senderId) {
    let speech = this.speech.get(senderId);
    if (!speech) {
      speech = new SpeechBubbles(this.app, this.owner.services);
      speech.setScene(this.owner.scene);
      this.speech.set(senderId, speech);
      speech.pending = speech.prepare(
        this.owner.catalog,
        this.owner.controller.signal,
      );
    }
    try {
      await speech.pending;
      this.owner.controller.signal.throwIfAborted();
      return speech;
    } catch (error) {
      speech.destroy();
      if (this.speech.get(senderId) === speech) this.speech.delete(senderId);
      throw error;
    }
  }
  rejectChat(senderId, messageId) {
    if (this.speechMessages.get(senderId) !== messageId) return;
    this.speechMessages.delete(senderId);
    const speech = this.speech.get(senderId);
    if (speech) {
      speech.root.visible = false;
      speech.remainingMs = -1;
    }
  }

  draw(elapsed) {
    this.combat.update(elapsed);
    this.enchant.update(elapsed);
    this.expireProjectiles(elapsed);
    for (const [id, speech] of this.speech) {
      const animation = this.owner.views.get(id)?.animation;
      if (!animation) {
        speech.destroy();
        this.speech.delete(id);
        continue;
      }
      this.pose.x = animation.baseX;
      this.pose.headY =
        animation.baseY - animation.avatar.speechHeights[animation.action];
      speech.update(elapsed, this.pose, this.owner.scene.camera);
    }
  }

  expireProjectiles(elapsed) {
    for (const [id, action] of this.projectiles) {
      for (const [target, projectile] of action) {
        projectile.age += elapsed;
        if (projectile.age < PROJECTILE_EVENT_LIFETIME) continue;
        action.delete(target);
        this.projectileCount--;
      }
      if (!action.size) this.projectiles.delete(id);
    }
  }

  destroy() {
    this.combat.destroy();
    this.enchant.destroy();
    for (const speech of this.speech.values()) speech.destroy();
    this.speech.clear();
    this.speechMessages.clear();
    this.seenChat.clear();
    this.projectiles.clear();
  }
}
