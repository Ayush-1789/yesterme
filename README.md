# Yesterme

**Every round, you fight everyone you've ever been.**

### [▶ Play it in your browser](https://ayush-1789.github.io/yesterme/)

Free, no install, on a computer or a phone.

![Round 9: six past selves, all shooting at once](docs/round-9.png)

A round lasts 25 seconds. Everything you do in it is recorded, and in the next round that
recording comes back as a ghost that flies your path and fires your shots. So does the one
after that. Play aggressively and you score more, but you also build the enemies that will
finish you off.

- **Meet the quota.** Smash glowing cores, or kill a ghost for the price of three.
- **Build your ship.** There are 14 upgrades with three levels each. Your first pick is your Origin:
  it makes some later upgrades stronger and others weaker. The right two or three unlock one of
  8 combos, such as Railgun or Boomerang. From then on your ghosts have it all too.
- **Bank or risk.** Bank your score and leave, or play on. If you die, you keep a quarter.
- **Beat the bosses.** In rounds 5 and 10 your ghosts fight as one. In round 10, breaking one
  teleports you to where it was. After that, it's endless.
- **Choose a difficulty.** Easy, Medium or Hard: how fast ghost bullets fly, how big the quotas
  are, how long you get for a boss, and how much you score.
- **Challenge a friend.** The link on the end screen gives them the same difficulty, the same cores to start with,
  the same first upgrades on offer, and your score to beat.
- **Play the daily challenge.** One run a day, the same for everyone, with as many tries as you like.

## Controls

| | Computer | Phone (held sideways) |
|---|---|---|
| Move | WASD or arrow keys | Left thumb, anywhere on the left |
| Aim and shoot | Mouse, hold the left button | Hold Fire to aim automatically, drag it to aim yourself |
| Dash | Space, Shift or right click | Dash |
| Ultimate | E or Q | Ultimate |
| Pause | Esc or P | Pause button |
| Restart the run | Hold R | Pause, then Restart |

Under **Controls**, on the title and pause screens, you can pick a keyboard key for shooting or,
on a phone, move and resize the buttons.

![The touch controls](docs/phone.png)

## Running it yourself

You need [Node.js](https://nodejs.org) 22 or newer.

```sh
npm install
npm run dev      # play it locally
npm test         # run the tests
npm run build    # type-check and build into dist/
npm run deploy   # test, build and publish to GitHub Pages
```

## How it works

Written in TypeScript with [PixiJS](https://pixijs.com) for drawing and Vite for building.
There is no game engine, no server and no sound files: the music and effects are generated
as you play.

The simulation in `src/sim` runs at a fixed 60 ticks a second and is fully deterministic. The
same seed and the same inputs give the same game, bit for bit, in every browser. A whole run
can therefore be stored as a seed and a list of inputs, and replayed exactly.

| Folder | What is in it |
|---|---|
| `src/config` | Every gameplay number, the difficulties, and the lists of upgrades and combos |
| `src/sim` | The rules. Knows nothing about screens, sound or input |
| `src/replay` | Recording and replaying runs |
| `src/render`, `src/audio`, `src/ui`, `src/input` | Drawing, sound, menus and controls |
| `tests` | Tests, and a bot that plays whole runs |
