# Black Diamond Brawl

A downhill snowboarding combat racer. Carve down a mountain against four rivals, dodge the trees, catch big air, and fight your way to the finish.

## ▶ [Play it now](https://sidyellur.github.io/black-diamond-brawl/)

**https://sidyellur.github.io/black-diamond-brawl/**

It runs in any modern browser, on a computer or a phone. Nothing to install and no account needed.

On a phone, turn it to landscape. On an iPhone you can tap Share → Add to Home Screen in Safari to get a full-screen icon.

## Summit 3D

Choose **Summit 3D** or press **R**. Race four rivals down the 3.6 km Summit Ridge, Timber Run or Glacier Rush. Open **Trail map** to change mountains or switch to a 1.2 km Sprint. Full runs and Sprints have separate stars, records and ghosts.

Link turns to charge boost, race a rival for the inside line or lean into a shoulder check. Take a cyan rail or line up a blue jump. On a high jump, tap **Flip** (B), hold a turn and tap **Grab** (F) for a spinning grab. Watch the landing meter and tap **Land** (Space) in gold. Open **Tricks** for the move list, including five grabs and rotations up to 1080°.

Each trail has three goals per distance. Beat your best ghost or replay a highlight with **Best Moment**. [See the Summit controls](docs/GUIDE.md#summit-3d). Summit requires WebGL 2.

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
