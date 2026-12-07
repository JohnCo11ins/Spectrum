import {
  Group,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  TorusGeometry,
  type Object3D,
  type Scene,
} from 'three';
import {
  TUTORIAL_STEPS,
  Tutorial,
  type MoveState,
  type Target,
  type TutorialStep,
} from '@spectrum/core';
import { flag as flagAsset } from '../assets/structures.js';
import { gameMaterials } from '../assets/shared.js';
import { swatchColor } from '../render/themes.js';
import { t, type StringKey } from '../i18n/index.js';
import { h } from './framework.js';

/** Target id for the tutorial drone (outside every player, vehicle and structure range). */
export const DRONE_ID = 0x7fff0;
const DRONE_RADIUS = 1.6;
/** A disc exploding this close to the drone counts (the tutorial is generous). */
const DRONE_SPLASH_M = 4;

export interface TutorialKeys {
  keys: string;
  ski: string;
  jet: string;
}

/**
 * The interactive tutorial on Proving Grounds (offline, `?tutorial`): an instruction card
 * with a progress bar, a drone circling ahead to lead shots at, and a flag to grab. The
 * steps and their conditions live in core (modes/tutorial.ts); this draws them and feeds
 * them one frame per tick.
 */
export class TutorialPanel {
  readonly logic = new Tutorial();
  readonly root: HTMLElement;
  private readonly title = h('div', { class: 'tut-title' });
  private readonly text = h('div', { class: 'tut-text' });
  private readonly bar = h('div', { class: 'tut-bar-fill' });
  private readonly drone: Group;
  private readonly flag: Object3D;
  private readonly centre: [number, number, number];
  private readonly flagAt: [number, number, number];
  private angle = 0;
  private hit = false;
  private cheer = 0;
  private readonly droneTarget: Target;

  /** A step was finished (for onboarding metrics); `done` once all six are. */
  onStep: (step: TutorialStep, index: number) => void = () => {};
  onDone: () => void = () => {};
  onSkip: () => void = () => {};

  constructor(
    private readonly scene: Scene,
    spawn: readonly number[],
    private readonly ground: (x: number, z: number) => number,
    private readonly keys: () => TutorialKeys,
  ) {
    // Ahead of the spawn, toward the map centre.
    const dir = Math.sign(-spawn[2]!) || 1;
    const cx = spawn[0]!;
    const cz = spawn[2]! + dir * 70;
    this.centre = [cx, ground(cx, cz) + 9, cz];
    const fx = spawn[0]! + 40;
    const fz = spawn[2]! + dir * 170;
    this.flagAt = [fx, ground(fx, fz), fz];

    this.drone = new Group();
    const body = new Mesh(
      new SphereGeometry(DRONE_RADIUS, 16, 10),
      new MeshStandardMaterial({
        color: swatchColor('crystal'),
        emissive: swatchColor('crystal'),
        emissiveIntensity: 0.35,
        roughness: 0.4,
      }),
    );
    const ring = new Mesh(
      new TorusGeometry(DRONE_RADIUS * 1.5, 0.18, 6, 24),
      new MeshStandardMaterial({ color: swatchColor('trim'), roughness: 0.6 }),
    );
    ring.rotation.x = Math.PI / 2;
    this.drone.add(body, ring);
    this.drone.visible = false;
    this.flag = flagAsset(gameMaterials, 1).root;
    this.flag.position.set(...this.flagAt);
    this.flag.visible = false;
    scene.add(this.drone, this.flag);
    this.droneTarget = {
      id: DRONE_ID,
      x: 0,
      y: 0,
      z: 0,
      radius: DRONE_RADIUS,
      height: DRONE_RADIUS * 2,
      alive: true,
      mass: 1e12,
    };

    this.root = h(
      'div',
      { id: 'tutorial', class: 'tut-card' },
      this.title,
      this.text,
      h('div', { class: 'tut-bar' }, this.bar),
      h('button', {
        class: 'ui-item ui-btn small',
        text: t('tutorial.skip'),
        on: { click: () => this.onSkip() },
      }),
    );
    document.body.appendChild(this.root);
    this.render();
  }

  /** The drone as a hittable target while the shooting step is on. */
  target(): Target | null {
    return this.logic.step === 'lead' ? this.droneTarget : null;
  }

  /** One of our discs hit something or exploded: did it get the drone? */
  noteImpact(x: number, y: number, z: number, direct: number): void {
    if (this.logic.step !== 'lead') return;
    const d = this.droneTarget;
    const cy = d.y + DRONE_RADIUS;
    if (direct === DRONE_ID || Math.hypot(x - d.x, y - cy, z - d.z) <= DRONE_SPLASH_M)
      this.hit = true;
  }

  /** Where the marker points: the drone, then the flag. */
  marker(): { x: number; z: number; glyph: string } | null {
    if (this.logic.step === 'lead')
      return { x: this.droneTarget.x, z: this.droneTarget.z, glyph: '◎' };
    if (this.logic.step === 'flag') return { x: this.flagAt[0], z: this.flagAt[2], glyph: '⚑' };
    return null;
  }

  /** Per simulation tick, after the player stepped. */
  tick(s: MoveState, dt: number): void {
    this.angle += dt * 0.35;
    const r = 26;
    const d = this.droneTarget;
    d.x = this.centre[0] + Math.cos(this.angle) * r;
    d.z = this.centre[2] + Math.sin(this.angle) * r;
    d.y = this.centre[1] + Math.sin(this.angle * 2.3) * 2 - DRONE_RADIUS;
    const done = this.logic.update({
      state: s,
      ground: this.ground(s.px, s.pz),
      targetHit: this.hit,
      flagDistance: Math.hypot(s.px - this.flagAt[0], s.pz - this.flagAt[2], s.py - this.flagAt[1]),
    });
    this.hit = false;
    if (done) {
      this.cheer = 1.5;
      this.onStep(done, this.logic.index - 1);
      if (this.logic.done) this.onDone();
    }
  }

  /** Per frame: move the drone, spin the flag, redraw the card. */
  update(dt: number): void {
    this.cheer = Math.max(0, this.cheer - dt);
    const step = this.logic.step;
    this.drone.visible = step === 'lead';
    this.drone.position.set(
      this.droneTarget.x,
      this.droneTarget.y + DRONE_RADIUS,
      this.droneTarget.z,
    );
    this.drone.rotation.y += dt * 2;
    this.flag.visible = step === 'flag';
    this.render();
  }

  dispose(): void {
    this.scene.remove(this.drone, this.flag);
    this.root.remove();
  }

  private render(): void {
    const step = this.logic.step;
    if (!step) {
      this.title.textContent = t('tutorial.title');
      this.text.textContent = t('tutorial.done');
      this.bar.style.width = '100%';
      return;
    }
    const i = this.logic.index;
    this.title.textContent = `${t('tutorial.title')} · ${t('tutorial.step', { n: i + 1, total: TUTORIAL_STEPS.length })}${this.cheer > 0 ? ` · ${t('tutorial.next')}` : ''}`;
    this.text.textContent = t(`tutorial.${step}` as StringKey, { ...this.keys() });
    this.bar.style.width = `${Math.round(this.logic.progress * 100)}%`;
  }
}
