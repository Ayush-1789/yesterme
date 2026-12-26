import { type Container, Mesh, MeshGeometry, Shader } from 'pixi.js';
import { ARENA } from '../config/balance';

const MOST_WAVES = 8;
/** The hint of color in the ground, unless something is special about the round. */
const TINT = 0x3f8f9e;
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
 * A few large sheets lying on each other. Each is barely lighter than the one below and throws a
 * soft shadow on it. There are no lines and nothing small, since those would compete with bullets.
 */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
out vec4 color;
uniform float uTime;
uniform vec3 uTint;
/** x, y, how far the crest has come, and how strong it still is. */
uniform vec4 uWaves[${MOST_WAVES}];

float ground(vec2 p) {
  float t = uTime * 0.03;
  vec2 q = p * 0.0030;
  q += 0.7 * vec2(sin(q.y * 1.3 + t), cos(q.x * 1.1 - t * 0.8));
  q += 0.3 * vec2(sin(q.y * 2.7 - t * 1.1 + 2.0), cos(q.x * 2.3 + t + 1.0));
  return sin(q.x * 0.9 + t) + sin(q.y * 1.15 - t * 0.7) + 0.6 * sin((q.x + q.y) * 1.25 + 1.7);
}

void main() {
  float lit = 0.0;
  for (int i = 0; i < ${MOST_WAVES}; i++) {
    vec4 w = uWaves[i];
    if (w.w <= 0.0) continue;
    float off = (distance(vAt, w.xy) - w.z) / 90.0;
    lit += exp(-off * off) * w.w;
  }
  float h = (ground(vAt) + lit * 0.35) * 1.5 + 10.0;
  float level = floor(h);
  float up = h - level;
  float slope = max(fwidth(h), 0.0005);
  float high = clamp((level - 6.0) / 8.0, 0.0, 1.0);
  vec3 below = mix(vec3(0.014, 0.018, 0.023), vec3(0.042, 0.052, 0.061), high);
  below += uTint * (0.006 + 0.034 * high);
  float shade = 1.0 - 0.45 * exp(-(1.0 - up) / slope / 26.0);
  // A little noise, or such dark shades would show as bands.
  float noise = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  color = vec4(below * shade + uTint * lit * 0.03 + noise / 255.0, 1.0);
}`;

const rgb = (color: number) => [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255] as const;

/**
 * The floor of the arena: dark sheets that slowly shift, and stir a little when something blows
 * up. It stays almost black, so that nothing here is ever taken for a bullet.
 */
export class Backdrop {
  /** With reduced motion nothing shifts or heaves. */
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly values: { uTime: number; uTint: Float32Array; uWaves: Float32Array };
  private waves: Wave[] = [];

  constructor(parent: Container) {
    const { w, h } = ARENA;
    const shader = Shader.from({
      gl: { vertex: VERTEX, fragment: FRAGMENT },
      resources: {
        ground: {
          // Every start looks different.
          uTime: { value: Math.random() * 4000, type: 'f32' },
          uTint: { value: new Float32Array(rgb(TINT)), type: 'vec3<f32>' },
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

  /** color: what is special here, or null. */
  draw(dt: number, color: number | null): void {
    const { values } = this;
    const still = this.calm.matches;
    if (!still) values.uTime += dt;
    const fade = still ? 1 : Math.min(1, (dt * 3) / FADE);
    rgb(color ?? TINT).forEach((to, i) => (values.uTint[i]! += (to - values.uTint[i]!) * fade));
    for (const w of this.waves) w.age += dt;
    this.waves = this.waves.filter((w) => w.age < w.lasts);
    values.uWaves.fill(0);
    this.waves.forEach((w, i) => values.uWaves.set([w.x, w.y, w.age * 620, Math.min(1.4, w.push / 18) * (1 - w.age / w.lasts)], i * 4));
  }
}
