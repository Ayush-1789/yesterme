import { PLAYER, ULTIMATE } from '../config/balance';
import { OWNER } from '../config/enemies';
import { FRIEND } from '../config/grab';
import type { UltimateId } from '../config/ships';
import { buildOf } from './build';
import type { Game, Ghost } from './game';
import { AIM_STEPS, aimAlong, clamp, cosAim, dist2, sinAim } from './math';

/** What each ship's ultimate does when you use it, and when it wears off. */
const ULTIMATE_RULES: Record<UltimateId, { start(game: Game): void; end(game: Game): void }> = {
  nova: {
    start(game) {
      const { x, y } = game.player;
      game.bullets = game.bullets.filter((b) => !b.hostile);
      game.bombs = game.bombs.filter((b) => b.owner === 0);
      game.beams = [];
      blast(game, x, y, ULTIMATE.radius, ULTIMATE.damage);
    },
    end() {},
  },
  decoy: {
    start(game) {
      const { x, y } = game.player;
      game.decoy = { x, y };
      protect(game, ULTIMATE.decoy.safe);
      game.ultimateLeft = ULTIMATE.decoy.ticks;
    },
    end(game) {
      if (!game.decoy) return;
      const { x, y } = game.decoy;
      const { blast: radius, damage } = ULTIMATE.decoy;
      game.decoy = null;
      game.events.push({ type: 'explosion', x, y, radius, hostile: false });
      blast(game, x, y, radius, damage);
    },
  },
  stop: {
    start(game) {
      const { ticks, safeAfter } = ULTIMATE.stop;
      game.ultimateLeft = ticks;
      protect(game, ticks + safeAfter);
    },
    end() {},
  },
  betrayal: {
    start(game) {
      const { ticks, safe } = ULTIMATE.betrayal;
      game.ultimateLeft = ticks;
      protect(game, safe);
      const g = turnable(game) ?? copyOfYou(game);
      g.ally = ticks;
      g.dashing = false;
      if (g.npc) {
        if (g.npc.carrying) game.lost(g);
        Object.assign(g.npc, { carrying: null, phase: 'roam' });
        g.flying = false;
      }
      // Whatever it had in store for you is off.
      game.bombs = game.bombs.filter((b) => b.owner !== g.round);
      game.beams = game.beams.filter((b) => b.owner !== g.round);
    },
    end(game) {
      for (const g of game.ghosts) {
        if (g.ally === 0 || g.friend) continue;
        g.ally = 0;
        if (g.round === OWNER.friend) g.alive = false;
        if (g.npc) Object.assign(g.npc, { phase: 'roam', left: 60 });
        // It may be right beside you.
        protect(game, ULTIMATE.betrayal.safe);
      }
    },
  },
};

export function startUltimate(game: Game): void {
  const { x, y } = game.player;
  const kind = game.model.ultimate;
  game.charge = 0;
  game.events.push({ type: 'ultimate', kind, x, y });
  ULTIMATE_RULES[kind].start(game);
}

export function endUltimate(game: Game): void {
  const { x, y } = game.player;
  game.events.push({ type: 'ultimateOver', x, y });
  ULTIMATE_RULES[game.model.ultimate].end(game);
}

function blast(game: Game, x: number, y: number, radius: number, damage: number): void {
  game.unleashing = true;
  game.damageAround(x, y, radius, damage);
  game.unleashing = false;
}

function protect(game: Game, ticks: number): void {
  game.player.invuln = Math.max(game.player.invuln, ticks);
}

/** The nearest one that can change sides. The last ghost of a boss cannot: nobody would be left to fight. */
function turnable(game: Game): Ghost | null {
  const { player: p } = game;
  const selves = game.ghosts.filter((g) => g.role === 'self' && g.alive).length;
  let best: Ghost | null = null;
  let nearest = Infinity;
  for (const g of game.ghosts) {
    if (!g.alive || g.friend || !(g.role === 'ghost' || g.role === 'npc' || (g.role === 'self' && selves > 1))) continue;
    const d = dist2(p.x, p.y, g.x, g.y);
    if (d < nearest) [nearest, best] = [d, g];
  }
  return best;
}

function copyOfYou(game: Game): Ghost {
  const { x, y, aim } = game.player;
  const g = game.createGhost('double', null, PLAYER.radius, 1);
  Object.assign(g, { round: OWNER.friend, x, y, aim });
  game.ghosts.push(g);
  return g;
}

/** Whoever is on your side, for a moment or a whole round, aims at the nearest enemy, or at a core if there is none, and keeps firing. */
export function stepAllies(game: Game): void {
  const { near, speed } = ULTIMATE.betrayal;
  for (const g of game.ghosts) {
    if (g.ally === 0 || !g.alive) continue;
    const alone = g.role === 'self' && !game.ghosts.some((o) => o.role === 'self' && o.alive && o.ally === 0);
    if (alone) {
      // It guards the heart again, or you could never get at that.
      g.ally = 0;
      continue;
    }
    const { every, range } = g.friend ? FRIEND : ULTIMATE.betrayal;
    if (!g.friend) g.ally = game.ultimateLeft;
    let goal: { x: number; y: number } | null = null;
    let nearest = Infinity;
    const consider = (o: { x: number; y: number }) => {
      const d = dist2(g.x, g.y, o.x, o.y);
      if (d < nearest) [nearest, goal] = [d, o];
    };
    for (const o of game.ghosts) if (game.canHurt(o)) consider(o);
    if (!goal) for (const c of game.cores) if (c.team !== 1 && c.fake === undefined) consider(c);
    if (!goal) continue;
    const { x, y } = goal as { x: number; y: number };
    g.aim = aimAlong(x - g.x, y - g.y);
    if (g.role === 'npc' || g.role === 'double') {
      const way = nearest < near * near ? g.aim + AIM_STEPS / 4 : g.aim;
      const pace = Math.max(speed, g.npc?.speed ?? 0);
      const { x0, y0, x1, y1 } = game.field;
      g.x = clamp(g.x + cosAim(way) * pace, x0 + g.radius, x1 - g.radius);
      g.y = clamp(g.y + sinAim(way) * pace, y0 + g.radius, y1 - g.radius);
    }
    if ((g.friend ? game.tick : game.ultimateLeft) % every !== 0) continue;
    // Theirs hits as hard as you did back then. The others get your upgrades, but not what a twist makes of them.
    if (g.friend && nearest > range * range) continue;
    const build = g.friend ? g.build : buildOf(game.player.upgrades, game.model.id);
    game.addBullet(g.x, g.y, g.aim, { hostile: false, owner: 0, range, damage: build.power });
    game.events.push({ type: 'shot', x: g.x, y: g.y, aim: g.aim, hostile: false });
  }
}
