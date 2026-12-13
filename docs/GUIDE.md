# Black Diamond Brawl: full guide

A downhill snowboarding combat racer for the **browser and an offline landscape iPhone app**.
Carve through seeded alpine courses, read your rivals' attacks, jump the ridges and fight for the finish.
Built with Phaser 3, Three.js, TypeScript, Vite and Capacitor. All art and sound are original and generated locally.

## Play

```bash
npm ci             # Node 22 is the CI-tested runtime
npm run dev        # open the printed localhost URL
```

For a production build, run `npm run build` then `npm run preview`.
**Play in a browser or on a phone:** https://sidyellur.github.io/black-diamond-brawl/ (published from `main` by the Pages workflow). On an iPhone, open the link in Safari, turn the phone to landscape, and use Share → Add to Home Screen for a full-screen icon. No account, backend, purchases or asset downloads are needed to play.

On a Mac with Xcode 26+, run `npm run ios:open`, choose an iPhone simulator and run the app.
The app bundles the same game for offline use, supports iOS 15+, and saves progress with native Preferences.
See [iPhone build and device guide](IPHONE.md). Physical-device signing and installation remain a separate user-dependent step, tracked in [#24](https://github.com/sidyellur/black-diamond-brawl/issues/24).

## Summit 3D

The game opens in 3D. Select **Drop in** or press **Enter** to race. Open **Trail map** before a race or after the finish. White diamonds mark a choice between a blue ramp and a cyan rail. Each full run covers 3.6 km with split times at 1.2 km and 2.4 km. To play a shorter race, choose **Switch to 1.2 km** on the map.

| Full run | Drop | Gates | Jump or rail choices | Goals |
| --- | ---: | ---: | ---: | --- |
| Summit Ridge | 1,220 m | 41 | 21 | Finish in the top three, pass 30 gates, land three different grabs |
| Timber Run | 1,166 m | 55 | 16 | Link turns 12 times, carve through eight gates, win |
| Glacier Rush | 1,589 m | 35 | 24 | Land two flips, stick four perfect landings, finish under three minutes |

| Sprint | Drop | Gates | Jump or rail choices | Goals |
| --- | ---: | ---: | ---: | --- |
| Summit Ridge | 391 m | 14 | 7 | Finish in the top three, pass 10 gates, complete a rail |
| Timber Run | 374 m | 18 | 5 | Link turns three times, carve through three gates, win |
| Glacier Rush | 513 m | 12 | 8 | Land three spins, pop off two rails, finish under a minute |

Finish a race to bank stars. Earn them across as many runs as you like and pause to check progress. For a repeatable run, use `?trail=timber&seed=202`. Change `timber` to `ridge` or `glacier` to try a different trail. Add `&distance=sprint` for a shorter race. The seed changes the trees and rocks on the course. Summit requires WebGL 2. If WebGL 2 is unavailable, the loading screen offers a compatibility mode.

| Action | Keyboard | Touch |
| --- | --- | --- |
| Choose a trail | T, then 1, 2 or 3, or arrows and Enter | Tap Trail map and a trail |
| Open the move list | H before a race, after a finish or while paused | Tap Tricks |
| Set your edge | Hold A or D, or use the arrow keys | Hold either arrow and slide across to switch edges |
| Brake | Down arrow | Hold both arrows |
| Tuck and use boost | Shift or S | Hold Boost |
| Shoulder check or counter | F or K | Tap Hit or Counter when a rival is in reach |
| Brace for a check | Tap ↓ as the warning turns gold | Tap Brace when it turns gold |
| Recover from a hit | Steer against the slide | Hold the arrow opposite the slide |
| Tail press | B on the snow | Tap Press |
| Butter 180° | Turn + B on the snow | Turn + Press |
| Jump | Space, W or Up arrow | Tap Jump |
| Add a half turn | Space again early in the air | Tap the degree number on the Jump button |
| Grab | F or K in the air | Tap Grab |
| Flip | B or tap Shift in the air | Tap Flip, which replaces Boost on big jumps |
| Absorb a landing | Space, W or Up arrow in gold | Tap Land in gold |
| Balance on a rail | Tap left or right against the lean | Tap the opposite arrow |
| Pop off a rail | Space, W or Up in the gold zone | Tap Jump in the gold zone |
| Pause | Esc or P | Tap the pause button |
| Return to trail selection | Pause and select Quit run | Pause and tap Quit run |
| Toggle wind, board and race effects | M | Tap Sound on the menu or while paused |
| Watch the highlight | R on the results screen | Tap Best Moment |

**Carving.** Hold an edge long enough to cross the slope, then switch edges and draw an S. Each linked turn charges boost. Aim through the middle of an orange gate as you come out of a turn for extra points and boost. Release your edge on the straight. Braking, a jump, powder or a collision breaks the link. Listen for the board scraping on the engaged edge and a softer sound in powder.

**Rivals.** Nova drafts and passes, Slate closes in for checks, Frost cuts inside the bends and Ember aims for ramps. Draft to charge boost. A brush can nudge both riders off line. For a stronger check, carve toward the rider as you make contact. Reaching for someone pulling away costs momentum. The warning arrow and stereo cue give away the approaching side. Counter when the rider comes within reach or carve away. Rivals can also check one another.

**Brace and recover.** The red warning turns gold for the final 0.3 seconds. Tap ↓ or **Brace** then to keep your Flow and most of your speed. On touch, **Brace** replaces **Press** during the warning. Holding the brake early slows you down and the brace expires. Release it and tap again on gold. Most checks cause a short skid. A strong crossing hit against a loaded edge can take a rider down. Steer against the slide to regain your edge sooner.

**Flatland.** At speed on packed snow, release Boost and tap Press to shift your weight onto the tail. Start turning as you press to pivot into a butter 180°. Your other foot now leads. This is called riding switch. Steering still follows the arrows, with a slightly slower edge change. Butter back or land an odd half turn to return to your usual stance. Repeat presses and butters within 48 m of a scored one let you change stance without adding points. Hold a deep carve at speed to skim a glove across the snow.

**Rails.** Steer onto the cyan arrows with your board on the snow. Ease off the turn as you lock on. Keep the marker near the middle with short taps against the lean. Ride off the end for a clean slide or jump from the gold section while balanced. A well-timed pop gives you enough height for a spinning grab. Jumping early lets you leave safely but costs the rail bonus.

**Takeoff.** Ride between the blue lines to launch automatically. Tap Jump as you approach the lip to load the board, bend your knees and spring from the crest. The speed, ramp shape and slope below determine your airtime. Flat-ground jumps allow a single grab and a 180°. Your first flat trick earns a bonus. Pass a gate, take a ramp or complete a rail to refresh it.

**Trick combinations.** Start early on the taller jumps. Each new rotation needs enough time to finish. You can combine a flip with a spinning grab.

| Move | How to do it |
| --- | --- |
| Indy | Grab with the arrows released. |
| 180° | Tap Jump again early in the air. Turn as you tap to choose the direction. You land switch. |
| 540° or 900° | Start a 360° or 720° spinning grab and tap Jump once while you still have enough air. The landing window is reserved for bracing. |
| Nose or tail | Hold left for nose or right for tail as you grab. Start early on a ramp for a 360°. |
| 720° or 1080° | Keep turning in the same direction and tap Grab again for each extra rotation. |
| Method | Release the turn after a spinning grab and tap Grab again. |
| Melon | Switch to the opposite direction after a spinning grab and tap Grab again. |
| Backflip or frontflip | Tap Flip early. Hold right for a frontflip. Holding Boost through takeoff leaves the board upright. |

**Touchdown.** Tap Land as the white marker crosses gold for a perfect landing. An early brace still helps. A hard impact scrubs speed and an unfinished rotation can catch an edge and break your combo. Tap just once to brace. Impact depends on how fast you meet the slope, so a steep landing can feel surprisingly soft.

**Records and ghosts.** Finish order decides the race. Each trail and distance saves a best time, score and stars on this device. Scores and stars carry over. The trail map shows your prior time until you set a time under the new physics. Finish a new run to record a compatible ghost. Ride again on the same seed to race your fastest ghost. The gap shows how far ahead or behind you are in metres. The ghost cannot check you or give you a draft. Toggle **Ghost on** or **Ghost off** before a run. On a different seed, **Race best ghost** loads the course from your record.

**Best Moment** replays a highlight of your latest run until you start another. Reduced motion keeps the chase view steady and awards rotations without spinning the rider. Summit uses your Locker colors and leaves Cup standings, unlocks and Daily records alone.

## Compatibility mode

The following controls and races apply to the older renderer for devices without WebGL 2.

## Reading the classic slope

On a Mountain Run, Daily or Cup race, watch the angle below your pace.
On steep pitches your rider tucks automatically as you pick up speed. Each
turn costs a little momentum, so choose a clear line early and let the board
run straight out of a carve. Save boost for gentle stretches. The camera looks
down the slope toward your landing. Reduced motion disables camera roll and
lateral lag. Practice and Trick Park keep their fixed training layouts.

## Classic modes and Locker

- **Drop In:** race any generated mountain. New Mountain selects another seed; `?seed=42` repeats a course.
- **Big Air** (B) is a solo downhill line with six cliff jumps. Jump between green flags, grab in the gold zone, then tap SPIN or press F or K again while the spin prompt is visible to add a 360. Each landed spin earns 350 extra points. Consecutive grabs add 100 more points per link. Ride the blue strip between rocks for 300 points and a faster crossing, or take the open powder on the other side. Only perfect grabs off the flagged jumps count toward medals. Your session best stays separate from Trick Park.
- **Trick Park** (T) gives you six flagged jumps. Steer between each pair of flags and jump when they turn green. Land 1, 3, 5 or 6 perfect grabs for Bronze, Silver, Gold or Diamond. Replay to chase your session best. Park medals stay separate from Cup medals.
- **Practice:** four replayable, guided lessons teach a timed evade/counter, a clean pass around a defender, a trick jump beside a daredevil, and a shove into the rocks. Practice never changes competitive records or rewards.
- **Cup Series:** three races against the same four named rivals. Standings save between rounds and an interrupted round can be resumed from base camp. Placement points are 10 / 7 / 5 / 3 / 1; a wipeout (a second tree) scores zero. Final standings award gold, silver or bronze for a podium finish. Rivals remember: knock one down or land three hits and it holds a grudge (rides harder, wears a GRUDGE tag and taunts you on the start line); a rival that lands two hits on you leaves a score to settle, worth a one-time +500 SETTLED bonus when you knock it down. Grudges live only inside a Cup and fade when a race gives a rival nothing to resent.
- **Daily Run:** everyone on the same rules version gets the same course and rivals for the UTC date. Retry today's challenge, then share its seed, date, time and score. Older shared dates are clearly labelled practice.
- **Locker:** earn and equip four board and four jacket colorways through six challenges. Finish a race, land three tricks, land five hits, finish a whole cup, reach a podium or win gold. Equipment is cosmetic only; there is no shop or currency.

Snow squalls come and go at the same locations on each replay. Wind rises in a squall and the board edge scrapes through a carve. Reduced motion keeps the spin bonus while disabling the rotation, extra snow streaks, final jump slow motion and celebration animation.

## Grabs and drafting

Follow a moving rival in their lane for a quarter second. The blue wake earns 18 boost per second while you stay close. Jumping, boosting or changing leaders breaks the draft.

Press F or K in midair, or tap GRAB. You get one try per jump. Aim for the gold center of the bar. Hold a direction for a tail grab or release the steering controls for an Indy. An earned counter takes priority.

Land cleanly after clearing a rock or mogul, or taking a big launch. A grab adds 100 points and a perfect grab adds 200, before Flow. Those landings give 20 or 30 boost respectively, including the standard trick reward. Extended jumps still earn the original 250 points without a grab. A perfect flat-ground grab gives 5 boost and no score.

## Simple controls, skillful combat

| Keyboard | Action |
| --- | --- |
| `←` / `A`, `→` / `D` | Carve one lane per tap; hold to keep carving |
| `Space` / `↑` / `W` | Jump; time a mogul for extended trick air |
| `F` / `K` | Hit: attack the marked rival, or take an earned counter |
| `G` / `L` | Shove: push the marked rival one lane, in a direction you choose (see below) |
| `Shift` / `S` / `↓` (hold) | Boost: burn the boost meter for 20% more top speed. The meter fills from near misses, trick landings, hits, counters and knockouts; needs 20 to start. Boost cuts out in the air (the flames sputter out on takeoff and relight on landing if you are still holding it), and rocks or lost fights drain it. While it burns, twin rocket flames pour out behind the board and the screen-edge streaks turn warm; with reduced motion set, you get two steady flames and nothing flickers |
| `Esc` / `P` | Pause / resume |
| `M` | Toggle sound |
| `R` while paused | Retry the current race or lesson |
| `Tab` / `Shift+Tab`, `Enter` | Choose and activate a menu button |

Touch controls appear on touch devices or with `?touch=1`. Carving is two big zones, `‹` and `›`, filling the bottom-left corner of the screen from edge to edge; the whole zone is live, not just the drawn face. Your thumb's position decides the direction: slide it across the middle to switch sides without lifting, and if it drifts off the zone it keeps its last direction until you lift. Tap to change one lane; hold to keep carving. **BOOST**, **JUMP** and **HIT** sit on the right and their tap areas reach beyond the drawn faces, so a near miss still counts, and a held BOOST survives the thumb rolling off the button. Landscape gives the largest controls.
There is one attack button on touch. **HIT** does the most useful thing at that moment: it takes an open counter, **shoves** when a rival is beside a tree or rock (the button then reads **SHOVE !** and the arrow cue shows the "!"), hits a rival in reach, or throws a held snowball (it then reads **THROW**). It never fires a shove with nothing to push the rival into. In the air, HIT becomes GRAB unless a counter is ready.

Rivals visibly **wind up before striking**. Jump or carve late in the tell to earn a short green
**COUNTER** window, then use the ordinary Attack button. A counter can beat a faster opponent,
and can be taken while airborne. An early dodge is safe but does not earn the timing bonus.
Normal attacks still favor speed or a ski pole; each pole has three charges. Attacking commits
your steering/jump briefly, so choose your line before swinging.

## Pickups

About seven pickups sit on every mountain, always on a lane you can reach without crossing a tree.
Each has its own shape and a letter, so none depends on colour. Drive over one to collect it,
airborne or not. Rivals never collect them.

| Pickup | Letter | Effect |
| --- | --- | --- |
| Ski pole | P | Three charges. A deliberate attack auto-wins and knocks the rival two lanes. |
| Shield | S | Absorbs the next lost combat exchange or the next rock hit, then breaks. Never stops a tree. One at a time. |
| Speed wax | W | Adds 60 to the boost meter instantly. |
| Snowball | B | One throw. Press Attack with no melee target in reach to hit the nearest rival ahead in your lane or an adjacent one, up to 12 segments away. A blue chevron marks who it will hit. With a melee target in reach, Attack stays a melee hit and the snowball is kept. |

The pole and the snowball share one weapon slot, so picking up one replaces the other. A snowball
hit pays as a clean hit and adds one stagger pip. The first tree (a heavy crash) drops the pole or
snowball but keeps a shield; the second ends the run. The HUD strip under the score shows the weapon
and the shield you are holding.

Every rival has a **stagger meter** of three pips, drawn as three squares in its nameplate (filled
means damage taken). An unarmed hit adds 1, a ski-pole hit adds 2, a counter adds 2, and a passive
body check adds none. A rival that goes 6 seconds without being hit recovers a pip. At three pips
it is **knocked down**: it tumbles to a stop for 2.5 seconds, then gets up with 1.5 seconds of
immunity and an empty meter, well behind the pack. A knockdown pays the 500-point knockout and shows
`KNOCKOUT · NAME`. It is not a tree strike and never eliminates a rival, and a rival that has
finished can no longer be staggered. Shoving a rival into a tree still pays the same single
knockout. You have no stagger meter: a lost exchange costs you a lane and speed, as before.

**Two attacks, two jobs.** The Hit (`F` / `K`) is quick: 250 ms of steering lock, a 600 ms cooldown,
speed loss and a stagger pip, worth 250 points, and the game picks the knockback direction (it
never knocks a rival toward a tree it could avoid). The **Shove** (`G` / `L`) is slow and sure:
400 ms lock, 900 ms cooldown, always lands on a marked rival (no speed contest, and it cannot be
used as a counter), costs the rival 20% speed, adds no stagger pip and is worth 100 points. What
it gives you is aim. A rival in the next lane is pushed directly away from you; a rival in your
lane is pushed to the side you are holding (toward the centre of the road if you hold nothing);
at the road edge the push flips inward. A shove ignores the tree clamp, so you can push a rival
into a tree or rock on purpose. A tree pays the usual knockout if it follows within 2 seconds. With
the ski pole a shove pushes two lanes and spends a charge, but ends at the first tree in its path.
On touch the single HIT button turns into SHOVE exactly when that "!" is showing. The target marker shows a **small arrow** beside the chevron in the direction a shove would push,
and a **"!"** on it, with TREE/ROCK AHEAD in the hint bar, when a tree or rock sits in that lane
within about a second of the rival's travel. An alert rival can steer out of the way once its 350 ms
hit reaction ends, so the shove rewards timing: it reliably lands a rival in a tree within about
five segments. The Hit and Shove have separate cooldowns, and a rival you just struck by either is
immune to both for half a second.

- **Bully:** follows your lane and hunts a fight. Bait its tell, evade and counter.
- **Line defender:** protects its starting line. Pass on another lane or draw it into a strike.
- **Daredevil:** seeks moguls and rocks, takes real jumps and can clash in the air. Watch its landing line.

The first tree in a race is a heavy crash: you stop dead, tumble for 1.5s, then get 1.5s of immunity while you accelerate away, and it clears your ski pole, Flow chain and boost meter. A "LAST CHANCE" tag shows until the finish. The second tree ends the run, even while airborne. Rivals follow the same rule. Jump rocks, use moguls and crests for trick air, and chain
clean hits, near misses and landings to build Flow. Damage breaks the chain.

## Mountains, ghosts and fair challenges

Each seeded mountain combines six named features: forest slaloms with changing openings and a tree chute,
exposed ridge launches with clear landing zones, and broad bowls with space to fight.
Warm-up, transitions and finish runout remain protected. Course geometry, setpieces,
obstacles, pickups and rival decision streams reproduce for a seed.

Terrain rides differently, not just looks different: bowls hold powder, ridges hold ice and each course
has one tree chute in a forest. Each bowl holds one **powder field**,
15 to 25 segments of deep powder in the entry hill or the exit curve (never the combat arena).
On the ground, top speed is capped at 80% of normal, and the boost cap shrinks by the same ratio;
dropping in above the cap bleeds speed off over about half a second rather than snapping.
Airborne riders ignore powder, and every field opens with moguls in two or three lanes on its
first segment, so a well-timed trick jump (18 segments of reach) clears most of it. Rivals are
capped the same way. Powder reads as a bright, wind-rippled surface with blue-grey flecks and softer
lane lines, and the HUD says **POWDER · JUMP IT** on entry and **PACE CAPPED 80%** beside the
pace readout. Fields are placed from their own seed-derived stream, so adding them re-rolled
no geometry, obstacle or rival: the only new obstacles are the entry moguls, and those are
ordinary placed obstacles that pass the same solvability checks as any other row.

Each ridge holds one **ice sheet**, 20 to 30 segments of glare ice in a stretch of the ridge that
is not a take-off, apex, landing or transition (so nobody is ever airborne over ice). A lane
change that starts on ice takes 300 ms instead of 150 ms, and the duration is fixed when the
slide starts: a steer begun on ice finishes as a slide even if you leave the ice mid-way, and a
steer pressed during a slide waits for it. That covers your own steering and hold-to-carve
repeats, rivals' steering and dodging, knockbacks and the directional shove. Jumps, airtime and
speed are untouched, and a close call on ice pays double (the boost gained stays +8). Because a
slide is 4.5 segments at top speed, course generation charges 5 segments per lane change across
ice instead of 3, through one shared helper (`gapLaneChangeSegments`) that placement, the pickup
reachability replay and the solvability verifier all read; a gap that is only partly on ice is
charged the ice cost throughout. Ridges place no trees, no tree stands on ice or within 10
segments after it, and sheets are placed from their own seed-derived stream where the existing
rows already pass the stricter cost, so no geometry, obstacle or rival changes (if a sheet ever
had to go where they do not, the offending obstacles inside it are thinned, never the course
re-rolled). Ice reads as a pale-blue glaze with long streak marks, sheen patches and a frozen
threshold where it begins (not powder's white stipple); the HUD says **ICE · SLOW CARVE** on
entry and **SLOW CARVE · CLOSE CALLS x2** beside the pace readout.

Each course also has exactly one **tree chute**, in one of its two forests (never the warm-up lodge):
a stretch of 20 to 30 segments where the two outer lanes are walled with real trees on every second
segment, so only the three inner lanes are rideable. A 10-segment **entry funnel** comes first. It is
obstacle-free, its shading tapers in toward the walls and red-and-white marker poles stand every second
segment, so the narrowing reads from far up the course, and it is where the HUD says **CHUTE · THREE
LANES**. A rider arriving in lane 0 or 4 has the whole funnel to move inward (it lasts 556 ms at boost
speed; a lane change takes 150 ms). Inside, the only obstacles are a few rocks and moguls in lanes 1 to 3,
never a tree, always leaving an inner lane clear. The walls are ordinary `tree` obstacles, so collision,
two-strike crashes, rival dodging and the directional shove's "TREE AHEAD" cue all work unchanged: a first
wall hit is a heavy crash (steer inward at the first moment you can and it is only ever one), a rival's
attack still cannot knock you into the wall (the tree clamp always finds a wall tree ahead of lane 0 or 4
inside the chute), and **you can shove a rival into it**. Rivals in a wall lane move inward in the funnel
whatever their personality prefers, and one that crashes into the wall gets back inward after it recovers.
Wall trees pay no near misses (riding between them is the course, not a close call), nothing is picked up
in a wall lane or in the last 7 segments of the funnel, and the chute is placed from its own seed-derived
stream: geometry, sections, rivals and every obstacle outside the funnel and walls are those of a course
without one (it replaces the 7 or so obstacles that stood in its stretch). It is judged by the same
reachability model as the rest of the field with the outer lanes closed from the first wall to the last,
the funnel leaving any lane able to reach an inner one, and the rows after it passable for a rider leaving
in any inner lane. Because a trick jump flies straight and a boosted one flies furthest, no mogul stands in
a wall lane within 22 segments of the first wall tree. `npm run verify:chute` covers all of it.

A successful finish saves your fastest **personal ghost**. Replay the same mountain to see its
translucent rider and signed checkpoint splits at 25%, 50% and 75%. The ghost never collides,
affects standings or consumes gameplay randomness. Ghosts stay on your device; only the latest
8 mountain ghosts are retained. Score/time records keep the most recent 64 mountains.

Gameplay uses fixed 60 Hz simulation steps and independent seeded opponent randomness.
Shared results include the rules/course versions and are **self-reported**, not an online leaderboard.
There is no live multiplayer or server verification. The native app shares reproducible text; a browser
also includes the current game's challenge URL. If sharing or clipboard access is unavailable,
a selectable text dialog is provided.

Current competitive identity is `fixed60-v5 / mountain-v5`. Earlier records remain stored but
are kept separate because scoring and boost rules changed. Corrupt or full storage never prevents
playing; unsaved progress remains available for the current session. Browser multi-tab updates
are reconciled where possible, but localStorage is not a cross-process transaction system.

## Accessibility and performance

- Attacks use text, shapes and progress bars as well as color
- Menus support keyboard focus, mouse and touch
- OS reduced-motion preference reduces camera roll, shake, flashes, slow motion, zooms and decorative movement
- Sound can be muted; leaving the app/tab pauses and requires explicit Resume
- Native controls respect the notch and home indicator
- Canvas fallback works without WebGL; request it with `?renderer=canvas`
- Long frames are capped for collision safety, so very slow devices can run below real time

## Development and verification

```bash
npm run verify:models  # build + all deterministic model/storage/art checks; no browser
npx playwright install chromium webkit
npm run measure:summit # compare 3D graphics and HUD work per frame after a build
npm run verify         # full production build + model + Chromium/WebKit acceptance
npm run verify:ios     # macOS/Xcode: unsigned Release launch + real WKWebView XCTest
npm run lab            # illustrated sprite contact sheet
```

The Summit benchmark runs the same seeded start, turn and jump on all three trails.
It reports WebGL submissions, triangles, dynamic buffer uploads and HUD visibility
writes per frame. Use `npm run measure:summit -- <build-directory>` to compare
another build. These counts measure rendering work. Frame rate depends on the device.

GitHub Actions runs the full browser and iPhone simulator gates on pull requests and main.
Workflow artifacts contain screenshots, reports and the production build. Browser tests distinguish
real input flows from labelled accelerated/finish fixtures; model tests cover complete deterministic
runs and broad seeded generation. Simulator evidence is not a claim of physical iPhone validation.

- [Gameplay guide and engineering notes](GAMEPLAY_EXPANSION.md)
- [iPhone build, verification and device checklist](IPHONE.md)
- [Earlier implementation and release evidence](OVERNIGHT_REPORT.md)
- [Original design](design-spec.md) and [implementation plan](implementation-plan.md)
