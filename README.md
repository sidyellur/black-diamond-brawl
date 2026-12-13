# Black Diamond Brawl

A downhill snowboarding combat racer. Carve down a mountain against four rivals, dodge the trees, catch big air, and fight your way to the finish.

## ▶ [Play Black Diamond Brawl in 3D](https://sidyellur.github.io/black-diamond-brawl/)

**https://sidyellur.github.io/black-diamond-brawl/**

The game opens directly in 3D on computers and phones with WebGL 2. Nothing to install and no account needed.

On a phone, turn it to landscape. On an iPhone you can tap Share → Add to Home Screen in Safari to get a full-screen icon.

## Summit 3D

Select **Drop in** or press **Enter** to start. Race four rivals down the 3.6 km Summit Ridge, Timber Run or Glacier Rush. Open **Trail map** to change mountains or switch to a 1.2 km Sprint. Full runs and Sprints have separate stars, records and ghosts.

Tap **Hit** (F) beside a rival. Glancing checks cost speed, while a hard carve into a loaded edge can take a rider down. When a rival closes in, **Counter** (F) on red or tap **Brace** (↓) as the warning turns gold to absorb the contact and keep your combo. Steer against a skid to recover faster.

Tap **Press** (B) on snow for a tail press. Add a turn to butter 180° and ride switch. Take a cyan rail or line up a blue jump. In the air, tap **Flip** (B), hold a turn and tap **Grab** (F) for a spinning grab. Tap **Jump** (Space) again early to add 180°, then tap **Land** (Space) in gold. Open **Tricks** for five grabs, rotations up to 1080° and more.

Use **Sound** or press **M** to toggle the wind, board, landing and contact sounds. Pause with **Esc** or **P**. Choose **Quit run** to return to the trail menu.

Each trail has three goals per distance. Beat your best ghost or replay a highlight with **Best Moment**. [See the Summit controls](docs/GUIDE.md#summit-3d). Summit requires WebGL 2.

## Run it yourself

```bash
npm ci         # Node 22
npm run dev    # opens the game locally
```

## More

- [Full guide](docs/GUIDE.md): every mode, mechanic and rule in detail, plus how the game is tested.
- [iPhone app build](docs/IPHONE.md): the same game as a native offline app, built with Xcode.

Built with Phaser 3, Three.js, TypeScript and Vite. All art and sound are original and generated in code.
