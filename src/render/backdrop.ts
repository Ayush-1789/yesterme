import { type Container, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { ARENA } from '../config/balance';

const MOST_WAVES = 8;
/** What the edges of the ground are lit with, unless something is special about the round. */
const EDGE = 0x4fae98;
/** Seconds the ground takes to change to another color, roughly. */
const FADE = 0.6;

export interface Wave {
  x: number; y: number;
  /** How hard it hits the ground: 6 is a nudge, 40 the end of a boss. */
  push: number;
  age: number; lasts: number;
}

/** Adds a wave. When there are too many, a big one takes the place of the smallest. */
export function addWave(waves: Wave[], wave: Wave): void {
  if (waves.length < MOST_WAVES) {
    waves.push(wave);
    return;
  }
  const least = waves.reduce((a, b, i) => (b.push < waves[a]!.push ? i : a), 0);
  if (waves[least]!.push <= wave.push) waves[least] = wave;
}

const VERTEX = `#version 300 es
in vec2 aPosition;
out vec2 vAt;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  vAt = aPosition;
  gl_Position = vec4((uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
}`;

/**
 * Ground cut into steps, like a map of a mountain. Each step is a shade lighter than the one
 * below it, throws a soft shadow on it, and has a thin lit edge.
 */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
uniform float uTime;
uniform vec2 uShip;
uniform vec3 uEdge;
/** x, y, how far the crest has come, and how strong it still is. */
uniform vec4 uWaves[${MOST_WAVES}];

float ground(vec2 p) {
  float t = uTime * 0.045;
  vec2 q = p * 0.0052;
  q += 0.75 * vec2(sin(q.y * 1.3 + t), cos(q.x * 1.1 - t * 0.8));
  q += 0.35 * vec2(sin(q.y * 2.7 - t * 1.1 + 2.0), cos(q.x * 2.3 + t + 1.0));
  return sin(q.x * 0.9 + t) + sin(q.y * 1.15 - t * 0.7) + 0.6 * sin((q.x + q.y) * 1.25 + 1.7) + 0.3 * sin((q.x - q.y) * 2.6 - t);
}

void main() {
  float lit = 0.0;
  float lift = 0.0;
  for (int i = 0; i < ${MOST_WAVES}; i++) {
    vec4 w = uWaves[i];
    if (w.w <= 0.0) continue;
    float off = (distance(vAt, w.xy) - w.z) / 80.0;
    float crest = exp(-off * off) * w.w;
    lift += crest;
    lit = max(lit, crest);
  }
  // The ground sinks a little under your ship.
  vec2 near = (vAt - uShip) / 150.0;
  float h = (ground(vAt) - 0.75 * exp(-dot(near, near)) + lift * 1.3) * 2.6 + 20.0;
  float level = floor(h);
  float up = h - level;
  float slope = max(fwidth(h), 0.0005);
  // Pixels to the edge of this step, and to the foot of the next one.
  float toEdge = up / slope;
  float toNext = (1.0 - up) / slope;
  float high = clamp((level - 12.0) / 15.0, 0.0, 1.0);
  vec3 base = mix(vec3(0.020, 0.027, 0.031), vec3(0.068, 0.088, 0.094), high);
  base += uEdge * (0.012 + 0.05 * high * high);
  base *= 1.0 - 0.5 * exp(-toNext / 9.0);
  // Every fourth edge is drawn stronger, as on a map.
  float strong = mod(level, 4.0) < 0.5 ? 1.0 : 0.0;
  float line = 1.0 - smoothstep(0.6 + 0.5 * strong, 1.7 + 0.5 * strong, toEdge);
  // Steep ground would be nothing but lines.
  line *= 1.0 - smoothstep(0.12, 0.4, slope);
  float glow = exp(-toEdge / 10.0) * 0.07;
  vec3 c = base + uEdge * (line * (0.09 + 0.12 * strong) + glow) + uEdge * lit * (line * 0.7 + 0.06);
  color = vec4(c, 1.0);
}`;

const rgb = (color: number) => [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255] as const;

/**
 * The floor of the arena: stepped ground that slowly shifts, sinks under your ship and heaves
 * when something blows up. All of it stays dim, so that nothing here is ever taken for a bullet.
 */
export class Backdrop {
  /** With reduced motion nothing shifts or heaves. */
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly values: { uTime: number; uShip: Float32Array; uEdge: Float32Array; uWaves: Float32Array };
  private waves: Wave[] = [];

  constructor(parent: Container) {
    const { w, h } = ARENA;
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: {
        ground: {
          // Every start looks different.
          uTime: { value: Math.random() * 4000, type: 'f32' },
          uShip: { value: new Float32Array([w / 2, h / 2]), type: 'vec2<f32>' },
          uEdge: { value: new Float32Array(rgb(EDGE)), type: 'vec3<f32>' },
          uWaves: { value: new Float32Array(MOST_WAVES * 4), type: 'vec4<f32>', size: MOST_WAVES },
        },
      },
    });
    this.values = shader.resources.ground.uniforms;
    // A little larger than the arena, so that shaking never shows its edge.
    const geometry = new MeshGeometry({
      positions: new Float32Array([-40, -40, w + 40, -40, w + 40, h + 40, -40, h + 40]),
      uvs: new Float32Array(8),
      indices: new Uint32Array([0, 1, 2, 0, 2, 3]),
    });
    parent.addChild(new Mesh({ geometry, shader }));
  }

  /** Sends a wave through the ground. push: 6 is a nudge, 40 the end of a boss. */
  wave(x: number, y: number, push: number): void {
    if (!this.calm.matches) addWave(this.waves, { x, y, push, age: 0, lasts: 0.45 + push / 45 });
  }

  clear(): void {
    this.waves = [];
  }

  /** color: what is special here, or null. at: the ship that the ground sinks under. */
  draw(dt: number, color: number | null, at: { x: number; y: number }): void {
    const { values } = this;
    const still = this.calm.matches;
    if (!still) {
      values.uTime += dt;
      const follow = Math.min(1, dt * 6);
      values.uShip[0]! += (at.x - values.uShip[0]!) * follow;
      values.uShip[1]! += (at.y - values.uShip[1]!) * follow;
    }
    const fade = still ? 1 : Math.min(1, (dt * 3) / FADE);
    rgb(color ?? EDGE).forEach((to, i) => (values.uEdge[i]! += (to - values.uEdge[i]!) * fade));
    for (const w of this.waves) w.age += dt;
    this.waves = this.waves.filter((w) => w.age < w.lasts);
    values.uWaves.fill(0);
    this.waves.forEach((w, i) => values.uWaves.set([w.x, w.y, w.age * 620, Math.min(1.4, w.push / 18) * (1 - w.age / w.lasts)], i * 4));
  }
}
