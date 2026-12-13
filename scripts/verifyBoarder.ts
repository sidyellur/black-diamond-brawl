import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { Boarder, type BoarderPose } from '../src/summit/Boarder';
import { SLAM_PROGRESS } from '../src/summit/Contact';
import { smooth } from '../src/summit/course';

// Run the actual articulated rig in board space without a WebGL context.
const rider = new Boarder();
const helmet = rider.root.getObjectByName('Helmet')!;
const hips = rider.root.getObjectByName('Bib')!;
const gloves = rider.root.children.filter((part) => part.name === 'Glove');
const boots = rider.root.children.filter((part) => part.name === 'Shin');
const bindings = boots.map((part) => part.position.clone());
function pose(changes: Partial<BoarderPose>) {
  rider.pose({ time: 1, edge: 0, tuck: 0, air: 0, grab: 0, load: 0, speed: 20, wipe: 0, ...changes });
  rider.root.updateMatrixWorld();
  boots.forEach((shin, i) => assert.ok(shin.position.distanceTo(bindings[i]) < 1e-5));
  for (const part of rider.root.children) {
    assert.ok(part.matrixWorld.elements.every(Number.isFinite));
    assert.ok(Math.abs(part.scale.y - 1) < 1e-5, 'limbs retain their length');
  }
}

for (const switched of [false, true]) {
  const stance = switched ? -1 : 1;
  const base = { switch: switched };
  pose(base);
  assert.ok(helmet.getWorldDirection(new Vector3()).z * stance < -0.8, 'look downhill');
  pose({ ...base, press: 1 });
  assert.ok(hips.position.z * stance > 0.21, 'load the rear binding');

  // Keep hold of the original tip even while swapping the leading shoulder.
  for (const t of [0, 0.25, 0.5, 0.75, 1]) {
    pose({ ...base, switchBlend: switched ? 1 - t : t, air: 1, grab: 1, trick: 'nose' });
    const tip = new Vector3(0, 0.076, -0.773 * stance);
    assert.ok(gloves.some((g) => g.localToWorld(new Vector3(0, -0.124, 0)).distanceTo(tip) < 0.02));
  }

  pose({ ...base, bracing: 1 });
  assert.ok(hips.position.y < 0.65, 'plant the legs while bracing');

  for (const side of [-1, 1]) {
    pose({ ...base, edge: side });
    assert.ok(gloves.some((g) => side * g.position.x > 0.7 && g.position.y < 0.4), 'drag the inside glove');
    pose({ ...base, swing: 0.8, swingSide: side, recoil: -0.35 * side });
    assert.ok(gloves.some((g) => side * g.position.x > 0.75), 'commit the checking arm');
    pose({ ...base, skid: 0.58 * side, progress: SLAM_PROGRESS });
    assert.ok(hips.position.y > 0.58, 'routine checks stay on the feet');

    // A caught edge should plant one hand, carry the hips close to the
    // snow, and stand back up without snapping the knees or shoulders.
    const last = new Vector3();
    for (let frame = 0; frame <= 100; frame++) {
      const progress = frame / 100;
      const skid = side * smooth(0, 0.25, progress) * (1 - smooth(0.46, 1, progress));
      const recoil = side * Math.exp(-6 * progress);
      pose({ ...base, skid, knockdown: true, progress, recoil });
      if (frame) assert.ok(helmet.position.distanceTo(last) < 0.1, 'continuous recovery');
      last.copy(helmet.position);
      if (progress === SLAM_PROGRESS) {
        assert.ok(hips.position.x * side > 0.43 && hips.position.y < 0.25, 'hips settle by the impact cue');
        assert.ok(helmet.position.y > 0.46 && helmet.position.y < 0.8, 'head remains clear of the snow');
        const roll = 0.14 * recoil - 0.12 * skid;
        const palms = gloves.map((g) => g.localToWorld(new Vector3(0, -0.124, 0)));
        const support = palms.filter((v) => side * v.x > 0.85 && v.y < 0.33);
        assert.equal(support.length, 1);
        const clearance = support[0].y + support[0].x * roll + 0.047;
        assert.ok(clearance > 0 && clearance < 0.07, 'the supporting mitten meets the snow plane');
      }
    }
    assert.ok(helmet.position.y > 1.3, 'recover before the skid ends');
  }
}
console.log('PASS Summit stance, press, switch grip, hand drag, check and skid recovery.');
