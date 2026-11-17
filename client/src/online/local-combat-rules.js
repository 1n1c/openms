import {
  selectAmmunition,
  selectWeaponUse,
  createWeaponUse,
  isRangedWeapon,
  MELEE_ACTIONS,
} from "../combat/weapon-usage.js";
import { overlaps, placeBody } from "../world/life-geometry-numeric.js";
import { animationName } from "../../../shared/motion-schema.js";
import { projectilePreview } from "./local-projectile-rules.js";
import { COMBAT_SKILLS } from "../skills/skill-combat-rules.js";
import { skillAttackAction } from "../skills/skill-action-rules.js";

/** Probe whether any nearby monster falls inside the ranged weapon's
 *  melee reach (≤65px from player center in facing direction).
 *  Mirrors the server's offline-field probeMeleeTarget()/selectAttackTargets()
 *  by doing a proper rectangle-vs-rectangle overlap against each mob's
 *  current drawn body geometry, instead of comparing drawY (a single anchor
 *  point) against the melee rectangle. The old single-point check was wrong
 *  for weapons whose melee rectangle sits entirely above the player's feet
 *  (e.g. Rogue claw stabO1 bottom=-15, above drawY=sim.y). */
function probeCloseTarget(owner, combat, sim) {
  if (!isRangedWeapon(combat.weaponType)) return false;
  const meleeRow = MELEE_ACTIONS[combat.equipment.attack];
  if (!meleeRow?.length) return false;
  const scene = owner.hooks.scene();
  if (!scene?.views?.size) return false;
  const facing = sim.facing > 0;
  // Reusable rectangles — matches local-hits.js pattern.
  const attackBody = {};
  const mobBodySlot = {};
  // Server uses randomWord to pick one action; probe ALL so any hitbox match
  // returns closeTarget=true. Mirrors server's selectAttackTargets(1) check.
  for (const meleeAction of meleeRow) {
    const rect = combat.attacks?.[meleeAction]?.rectangle;
    if (!rect) continue;
    placeBody(attackBody, rect, sim, facing);
    // Server clamps forward reach to 65px — keep identical geometry.
    if (facing) attackBody.right = Math.min(attackBody.right, sim.x + 65);
    else attackBody.left = Math.max(attackBody.left, sim.x - 65);
    for (const view of scene.views.values()) {
      if (view.entity?.kind !== "mob") continue;
      // Build mob's world-coordinate body rect from its current drawn frame —
      // same logic as local-hits.mobBody().
      const action =
        view.life?.actions?.[view.animation.action] ??
        view.life?.actions?.[animationName(view.entity.action)];
      const frames = action?.frames;
      if (!frames?.length) continue;
      const idx = Math.max(0, Math.min(view.animation.frame, frames.length - 1));
      const body = frames[idx].body;
      if (!body) continue;
      placeBody(mobBodySlot, body, { x: view.drawX, y: view.drawY }, view.entity.facing > 0);
      if (overlaps(attackBody, mobBodySlot)) return true;
    }
  }
  return false;
}

/** Presentation selection shares the authored action rules, never their damage/RNG owner. */
export function localAttackSpec(owner, skillId, variant) {
  const actor = owner.scene?.actor,
    profile = owner.store.profile;
  const sim = owner.scene?.simulation;
  if (!canPresent(actor, sim, profile)) return null;
  const combat = actor.avatar?.combat;
  const derived = owner.state?.self.entity.combatState?.modifiers ?? {};
  if (skillId) return skillSpec(owner, combat, derived, skillId);
  if (!combat) return null;
  const use = createWeaponUse();
  const closeTarget = !sim.crouching
    && isRangedWeapon(combat.weaponType)
    && probeCloseTarget(owner, combat, sim);
  selectWeaponUse(
    combat,
    {
      crouching: sim.crouching,
      job: profile.job,
      randomWord: variant,
      ammunition: selectAmmunition(
        profile,
        owner.catalog.ui.items,
        combat.weaponId,
      ),
      unlimitedAmmunition: Boolean(derived.soulArrow || derived.shadowStars),
      closeTarget,
      items: owner.catalog.ui.items,
    },
    use,
  );
  const projectile = projectilePreview(owner, combat, {}, use);
  return {
    action: use.action,
    speed: attackSpeed(combat, derived, null, null),
    sfx: combat.equipment.sfx,
    projectile,
    use,
    info: null,
    spec: null,
  };
}

function skillSpec(owner, combat, derived, skillId) {
  const skill = owner.catalog.ui.skills[skillId];
  const rank = owner.store.profile.skills[skillId]?.level ?? 0;
  const info = skill?.levels[rank];
  if (!info) return null;
  const spec = COMBAT_SKILLS.get(skillId);
  const action = spec
    ? skillAttackAction(skill, info, spec, combat)
    : skill.actions[0];
  return action
    ? {
        action,
        projectile: projectilePreview(owner, combat, {
          id: skillId,
          skill,
          info,
          spec,
        }),
        speed: spec ? attackSpeed(combat, derived, spec, skillId) : null,
        // Local hit presentation reads the authored rectangle and damage percent; the
        // server still resolves admission, HP and rewards.
        use: null,
        info,
        spec: spec ?? null,
      }
    : null;
}

function attackSpeed(combat, derived, spec, skillId) {
  const magic =
    spec && (spec.kind === "magic" || spec.magic || spec.kind === "heal");
  const base = magic
    ? 6
    : (combat?.equipment.attackSpeed ?? 6) + (skillId === 4001334 ? -2 : 0);
  return Math.max(
    2,
    Math.min(
      10,
      base +
        (derived.booster ?? 0) +
        (magic ? 0 : (derived.speedInfusion ?? 0)),
    ),
  );
}

function canPresent(actor, sim, profile) {
  return (
    actor &&
    sim &&
    profile &&
    profile.hp > 0 &&
    sim.state !== "ladder" &&
    !sim.seat
  );
}
