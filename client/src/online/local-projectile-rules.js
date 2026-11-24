import {
  projectileRange,
  projectileTargetDistance,
  selectAmmunition,
} from "../combat/weapon-usage.js";
import { SkillResources } from "../skills/skill-resources.js";

/** Original ray range and ball branch; persistent damage and ammunition are never predicted. */
export function projectilePreview(owner, combat, skillUse = {}, use = null) {
  const { id, skill, info, spec } = skillUse;
  let descriptor = ballDescriptor(owner, id, skill);
  // Magic skills carry their own ball visual via server skill.visual events
  // (authoritativeFlight). Client-side preview would pick a different target
  // than the server → V-shaped correction artifact under slow trajectory
  // convergence. Force null so magic balls are pure server-driven.
  if (spec?.kind === "magic" || spec?.kind === "heal" || spec?.magic) {
    descriptor = null;
  }
  if (!use?.ranged && !spec?.projectile && !descriptor) return null;
  const templateId = projectileTemplate(owner, combat, spec, use);
  if (!descriptor && !templateId) return null;
  return {
    descriptor,
    templateId,
    range: previewRange(owner, combat, info, spec),
    ...flightOptions(info, spec),
  };
}

function projectileTemplate(owner, combat, spec, use) {
  return (
    use?.projectileId || (spec?.ammunition ? ammunition(owner, combat) : 0)
  );
}

function flightOptions(info, spec) {
  return {
    start: spec?.kind === "magic" ? 50 : 65,
    count: Math.min(30, Math.max(1, Number(info?.bulletCount ?? 1))),
  };
}

function ballDescriptor(owner, id, skill) {
  if (!skill) return null;
  const rank = owner.store.profile.skills[id]?.level ?? 0;
  const path = SkillResources.prototype.phasePath(skill, "ball", rank);
  const descriptor = path && skill.visuals[path];
  return descriptor?.bundle && descriptor.available !== false
    ? descriptor
    : null;
}

function previewRange(owner, combat, info, spec) {
  if (Number(info?.range)) return Number(info.range);
  if (spec?.kind === "magic" || spec?.kind === "fixed") return 300;
  return weaponRange(owner, combat);
}

function ammunition(owner, combat) {
  const ammo = selectAmmunition(
    owner.store.profile,
    owner.catalog.ui.items,
    combat.weaponId,
  );
  if (ammo) return ammo.id;
  const modifiers = owner.state?.self.entity.combatState?.modifiers;
  if (!modifiers?.soulArrow) return 0;
  return combat.weaponType === 45
    ? 2060000
    : combat.weaponType === 46
      ? 2061000
      : 0;
}

function weaponRange(owner, combat) {
  return projectileRange(combat.weaponType, owner.store.profile.job, {
    skillLevel: (id) => owner.store.profile.skills[id]?.level ?? 0,
    skillInfo: (id, rank) => owner.catalog.ui.skills[id]?.levels[rank],
  });
}

/** 两阶段目标选择：
 *  1. 优先用 body rectangle + projectileTargetDistance strip 扫描（对齐服务器）
 *  2. body 不存在时（online 浏览器侧 entity 没有 body snapshot）回退到
 *     drawX/drawY + ±80 Y 容差的就近选择
 *  authoritativeFlight 到达后会覆盖修正，所以 RTT 期间的预览误差可接受。 */
const PROJECTILE_START = 65; // bow launch offset from origin.x
// 高位/低位差可能超过 80px（平台间高低差常见 100-200px），
// 浏览器侧没有 body snapshot，pickWithDraw 回退容差要足够大。
const FALLBACK_Y_TOLERANCE = 250;

function pickWithBody(body, origin, range) {
  if (!body?.active || body.left === undefined) return Infinity;
  return projectileTargetDistance(body, origin, range, PROJECTILE_START);
}

function pickWithDraw(view, origin, range) {
  const dx = (view.drawX - origin.x) * origin.facing;
  if (dx <= PROJECTILE_START || dx >= range) return Infinity;
  if (Math.abs(view.drawY - origin.y) > FALLBACK_Y_TOLERANCE) return Infinity;
  return dx;
}

export function previewTarget(scene, origin, range) {
  let selected = null,
    nearest = Infinity;
  for (const view of scene.views.values()) {
    if (view.entity.kind !== "mob" || !view.entity.mobState.hp) continue;
    // 先尝试 body + strip（对齐服务器），再回退到 drawX/drawY
    const bodyDist = pickWithBody(view.entity.body, origin, range);
    const distance =
      bodyDist !== Infinity
        ? bodyDist
        : pickWithDraw(view, origin, range);
    if (distance >= nearest) continue;
    nearest = distance;
    selected = view;
  }
  return selected;
}

/** Aim at the selected target: body center if available, else drawX/drawY offset. */
export function previewDestination(scene, origin, range) {
  const selected = previewTarget(scene, origin, range);
  if (!selected) {
    return { x: origin.x + origin.facing * range, y: origin.y - 28 };
  }
  const body = selected.entity.body;
  if (body?.active && body.left !== undefined) {
    return {
      x: (body.left + body.right) / 2,
      y: (body.top + body.bottom) / 2,
    };
  }
  return { x: selected.drawX, y: selected.drawY - 20 };
}
