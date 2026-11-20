import { UISurface } from "./ui-surface.js";
import { EntityAnimation } from "../rendering/animation.js";
import { DIRECTION_PNG_URLS } from "./ui-keyconfig.js";

/** 0059a6d9 states/fallback; 004c09e3 button state4, 004dfeaf noninteractive state0. */
export class UICursor {
  constructor(owner, resource) {
    this.owner = owner;
    this.target = owner.cursorTarget ?? owner.app.canvas;
    this.surface = new UISurface(owner, "Cursor", resource, [800, 600]);
    this.surface.element.style.pointerEvents = "none";
    this.surface.element.style.zIndex = "2147483647";
    this.surface.root.eventMode = "none";
    this.surface.root.zIndex = 1000001;
    this.states = [];
    this.current = 0;
    this.fallback = 0;
    this.ghost = null;
    this.cssGhost = null;
    this.pointerId = null;
    this.worldTarget = false;
    this.clientX = 0;
    this.clientY = 0;
    this.lastPointer = null;
    this.layoutGeneration = owner.layoutGeneration;
    this.hoverHandler = this.move.bind(this);
    this.leaveHandler = this.leave.bind(this);
    window.addEventListener("pointerover", this.hoverHandler);
    window.addEventListener("pointerout", this.leaveHandler);
    for (let state = 0; state <= 12; state++) {
      const sprite = this.surface.stateImage(`Cursor/${state}/0`, 0, 0);
      sprite.container.visible = state === 0;
      this.states.push(sprite);
    }
    this.surface.root.visible = false;
    this.cursorStyle = document.createElement("style");
    this.cursorStyle.textContent =
      ".maple-original-cursor{cursor:none!important}";
    document.head.append(this.cursorStyle);
    this.setVisible(owner.visible);
  }

  set(state) {
    if (state === -1) state = this.fallback;
    if (!Number.isInteger(state) || state < 0 || state > 12) return;
    if (state === this.current) return;
    if (this.current < 9) this.fallback = this.current;
    this.states[this.current].container.visible = false;
    this.current = state;
    this.states[state].container.visible = true;
  }

  press(event) {
    if (this.pointerId !== null || this.owner.bindingDrag) return;
    this.pointerId = event.pointerId;
    this.set(this.current === 7 ? 9 : this.current === 8 ? 10 : 12);
  }

  release(event) {
    if (event?.pointerId !== undefined && event.pointerId !== this.pointerId) {
      return;
    }
    this.pointerId = null;
    if (this.current === 9 || this.current === 10 || this.current === 12) {
      this.set(-1);
    }
  }

  setVisible(visible) {
    this.target.classList.toggle("maple-original-cursor", visible);
    this.owner.host.classList.toggle("maple-ui-original-cursor", visible);
    if (!visible) this.surface.root.visible = false;
    this.surface.element.hidden = !visible;
  }

  move(event) {
    if (this.owner.suspended) return;
    const owner = this.owner;
    const pointerId = owner.bindingDrag?.pointerId ?? this.pointerId;
    if (pointerId !== null && pointerId !== event.pointerId) return;
    this.lastPointer = event;
    this.layoutGeneration = owner.layoutGeneration;
    this.clientX = event.clientX;
    this.clientY = event.clientY;
    const inside = this.insideCanvas(event);
    this.surface.root.visible = owner.visible && inside;
    if (!inside) return;
    const point = owner.logicalPointer(event);
    this.surface.position(point.x, point.y);
    this.clipToViewport();
    if (this.pointerId === null && !owner.bindingDrag) {
      this.set(this.hoverState(event));
    }
  }

  insideCanvas(event) {
    const canvas = this.target.getBoundingClientRect();
    return (
      event.clientX >= canvas.left &&
      event.clientX < canvas.right &&
      event.clientY >= canvas.top &&
      event.clientY < canvas.bottom
    );
  }

  /** Clip only the cursor/carry plane to the real canvas, never to a DOM window. */
  clipToViewport() {
    const owner = this.owner;
    const left = -owner.offsetX / owner.scale - this.surface.x;
    const top = -owner.offsetY / owner.scale - this.surface.y;
    const right = left + owner.viewportWidth / owner.scale;
    const bottom = top + owner.viewportHeight / owner.scale;
    this.surface.element.style.clipPath = `polygon(${left}px ${top}px,${right}px ${top}px,${right}px ${bottom}px,${left}px ${bottom}px)`;
  }

  leave(event) {
    if (this.owner.suspended) return;
    const pointerId = this.owner.bindingDrag?.pointerId ?? this.pointerId;
    if (pointerId !== null && pointerId !== event.pointerId) return;
    if (!event.relatedTarget) {
      this.surface.root.visible = false;
      this.lastPointer = null;
    }
  }

  worldState() {
    return !this.owner.blocksGameplay() &&
      this.owner.hooks.isWorldInteractive?.(this.clientX, this.clientY) === true
      ? 4
      : 0;
  }

  hoverState(event) {
    const owner = this.owner;
    const hit = document.elementFromPoint(event.clientX, event.clientY);
    this.worldTarget = hit === owner.app.canvas;
    if (this.worldTarget) return this.worldState();
    if (!hit || !owner.host.contains(hit)) return 0;
    const modal = owner.modal();
    if (modal && !modal.element.contains(hit)) return 0;
    const control = hit.closest(
      "button,input,select,textarea,a[href],[data-cursor-state]",
    );
    if (
      !control ||
      control.disabled ||
      control.getAttribute("aria-disabled") === "true"
    ) {
      return 0;
    }
    const state = control.dataset.cursorState;
    if (state !== undefined) {
      const value = Number(state);
      return value >= 0 && value <= 8 ? value : 0;
    }
    return 4;
  }

  drag(source, path, binding = null) {
    this.clearGhost();
    // Direction bindings (type 9) use user-provided PNGs — create a semi-transparent DOM ghost.
    if (!path && binding?.type === 9) {
      const host = this.surface.element;
      const url = DIRECTION_PNG_URLS[binding.id] ?? DIRECTION_PNG_URLS[2];
      const img = document.createElement("img");
      img.src = url;
      img.alt = "";
      img.style.position = "absolute";
      img.style.left = "-16px";
      img.style.top = "-16px";
      img.style.width = "32px";
      img.style.height = "32px";
      img.style.opacity = "0.5";
      img.style.pointerEvents = "none";
      img.style.display = "block";
      host.appendChild(img);
      this.cssGhost = img;
      this.set(11);
      return;
    }
    if (!path) {
      this.set(11);
      return;
    }
    const entity = source.entities.get(path);
    const asset = source.assets[path];
    const resource = source.sources.get(path) || source.resource;
    this.ghost = new EntityAnimation(entity, resource.textures);
    this.ghost.setPosition(
      asset.origin.x - asset.width / 2,
      asset.origin.y - asset.height / 2,
    );
    this.ghost.container.zIndex = -1;
    this.ghost.container.alpha = 128 / 255;
    this.surface.root.addChildAt(this.ghost.container, 0);
    this.set(11);
  }

  clearGhost() {
    if (this.cssGhost) {
      this.cssGhost.remove();
      this.cssGhost = null;
    }
    if (!this.ghost) return;
    this.ghost.container.destroy({ children: true });
    this.ghost = null;
    this.set(-1);
  }

  update(ms) {
    if (
      this.lastPointer &&
      this.layoutGeneration !== this.owner.layoutGeneration
    ) {
      this.move(this.lastPointer);
    }
    this.surface.element.hidden = !this.surface.root.visible;
    if (!this.surface.root.visible) return;
    if (
      this.worldTarget &&
      this.pointerId === null &&
      !this.owner.bindingDrag
    ) {
      this.set(this.worldState());
    }
    this.states[this.current].advance(ms);
    this.ghost?.advance(ms);
    this.surface.renderArtwork();
  }

  destroy() {
    window.removeEventListener("pointerover", this.hoverHandler);
    window.removeEventListener("pointerout", this.leaveHandler);
    this.clearGhost();
    this.surface.destroy();
    this.lastPointer = null;
    this.target.classList.remove("maple-original-cursor");
    this.cursorStyle.remove();
    this.owner.host.classList.remove("maple-ui-original-cursor");
  }
}
