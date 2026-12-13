# Black Diamond Brawl

A downhill snowboarding combat racer. Carve down a mountain against four rivals, dodge the trees, catch big air, and fight your way to the finish.

## ▶ [Play it now](https://sidyellur.github.io/black-diamond-brawl/)

**https://sidyellur.github.io/black-diamond-brawl/**

It runs in any modern browser, on a computer or a phone. Nothing to install and no account needed.

On a phone, turn it to landscape. On an iPhone you can tap Share → Add to Home Screen in Safari to get a full-screen icon.

## Summit 3D

Choose **Summit 3D** or press **R**. Race four rivals on three 1.2 km trails. Start with the open turns of Summit Ridge, link carves on Timber Run or chase big air on Glacier Rush. At each jump, you can take the blue ramp or balance on a cyan rail. Jump from the gold end to spin into a grab.

Open **Trail map** to pick a trail and see its three goals. Earn all nine stars across runs, race your fastest ghost and watch **Best Moment** in slow motion. [See the Summit controls](docs/GUIDE.md#summit-3d). This mode requires WebGL 2.

## Classic races

- **Race** four rivals down a different mountain every time, or replay one with its seed.
- **Fight.** Hit rivals to stagger them, counter their attacks, or shove them into rocks and trees.
- **Draft.** Follow a rival in the same lane to charge boost, then pull out to pass.
- **Grab.** Press F or K in the air, or tap GRAB. Aim for gold on the timing meter. Hold a direction for a tail grab.
- **Boost.** Near misses, tricks and hits fill a meter you can burn for extra speed, with twin rocket flames out the back of the board.
- **Grab pickups:** a ski pole, a shield, speed wax and a snowball to throw.
- **Read the terrain:** powder slows you unless you jump it, ice makes you slide, and the tree chute squeezes everyone into three lanes.
- **Mind the trees.** The first one is a heavy crash. The second ends your run.

The classic modes include Big Air (six cliff jumps), Trick Park (six jumps with medals for perfect grabs), Drop In (a quick race), Practice, a three-race Cup where rivals hold grudges, a Daily Run everyone shares, and a Locker of unlockable boards and jackets.

## Classic controls

| Action | Keyboard | Touch |
| --- | --- | --- |
| Carve left / right | `←` `→` or `A` `D` | Hold the big `‹` `›` zones in the bottom-left corner; slide a thumb across to switch |
| Jump | `Space`, `↑` or `W` | JUMP |
| Attack | `F` or `K` | HIT |
| Shove | `G` or `L` | HIT, when a rival is beside a tree or rock (the button reads SHOVE) |
| Boost | `Shift`, `S` or `↓` | BOOST (hold) |
| Pause | `Esc` or `P` | PAUSE |
| Sound on / off | `M` | SOUND |

Music has its own on/off on the title screen and in the pause menu. To audition every sound effect and the music layers, open the [Sound Check](https://sidyellur.github.io/black-diamond-brawl/?soundcheck=1).

## Run it yourself

```bash
npm ci         # Node 22
npm run dev    # opens the game locally
```

## More

- [Full guide](docs/GUIDE.md): every mode, mechanic and rule in detail, plus how the game is tested.
- [iPhone app build](docs/IPHONE.md): the same game as a native offline app, built with Xcode.

Built with Phaser 3, Three.js, TypeScript and Vite. All art and sound are original and generated in code.
