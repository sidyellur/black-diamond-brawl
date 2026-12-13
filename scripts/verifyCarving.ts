import assert from 'node:assert/strict';
import { Carving } from '../src/summit/Carving';

const dt = 1 / 120;
function rig() {
  const carving = new Carving();
  const board = { d: 0, u: 0, air: 0, stun: 0, speed: 20, powder: false, edge: 0 };
  const travel = (seconds: number, edge: number, across = edge * 8, blocked = false) => {
    let charge = 0;
    board.edge = edge;
    for (let tick = 0; tick < Math.round(seconds / dt); tick++) {
      board.d += board.speed * dt;
      board.u += across * dt;
      const boost = carving.step(board, dt, blocked);
      assert.ok(boost >= 0 && boost <= 6);
      charge += boost;
    }
    return charge;
  };
  return { carving, board, travel };
}

{
  const { carving, travel } = rig();
  assert.equal(travel(0.5, 1), 0);
  assert.equal(carving.chain, 1);
  assert.equal(carving.gate(-1.09), true);
  assert.equal(carving.gate(0), false, 'one turn cannot upgrade the next gate too');
  travel(1.1, 0);
  assert.equal(travel(0.5, -1), 6, 'a wide S-turn earns a full charge');
  assert.equal(carving.links, 1);
  assert.equal(carving.chain, 2);
  assert.ok(carving.pulse > 0);
  assert.equal(carving.gate(1.2), false, 'clipping a flag does not earn the precision bonus');
  travel(0.8, 0);
  assert.equal(carving.pulse, 0);
  assert.equal(travel(0.5, -1), 0, 'leaning on the same edge again cannot extend a chain');
  assert.equal(carving.chain, 2);
  travel(3.5, 0);
  assert.equal(carving.chain, 0);
  assert.equal(travel(0.5, 1), 0);
  travel(2, 0);
  assert.equal(carving.gate(0), false, 'coasting straight into a late gate is a regular pass');
}

for (const reason of ['air', 'powder', 'stun', 'slow', 'brake or rail']) {
  const { carving, board, travel } = rig();
  travel(0.5, -1);
  if (reason === 'air') board.air = 0.4;
  if (reason === 'powder') board.powder = true;
  if (reason === 'stun') board.stun = 0.2;
  if (reason === 'slow') board.speed = 8;
  travel(0.1, 0, 0, reason === 'brake or rail');
  assert.equal(carving.chain, 0, reason);
  assert.equal(carving.gate(0), false, reason);
  Object.assign(board, { air: 0, powder: false, stun: 0, speed: 20 });
  assert.equal(travel(0.5, 1), 0, reason);
}

{
  const { carving, travel } = rig();
  travel(1, 0, 4); // The mountain turns under an idle rider.
  travel(1, 1, 0); // No displacement relative to the piste.
  travel(1, -1, 3); // Sliding the wrong way under a correction.
  for (let i = 0; i < 100; i++) travel(0.1, i % 2 ? -1 : 1);
  assert.equal(carving.chain, 0);
  assert.equal(carving.links, 0);
  assert.equal(carving.gate(0), false);
}

{
  const { carving, travel } = rig();
  travel(0.5, 1);
  travel(3.5, 1, 0);
  assert.equal(carving.gate(0), false, 'an expired turn cannot qualify again by holding the same edge');
}

function series() {
  const { board, carving, travel } = rig();
  let charge = 0;
  for (let n = 0; n < 30; n++) charge += travel(0.45, n % 2 ? -1 : 1);
  assert.equal(carving.links, 29);
  assert.ok(charge > 0 && charge <= board.d * 0.2, 'short turns are limited by downhill travel');
  return { board, carving, charge };
}
assert.deepEqual(series(), series());
console.log('Carving passed edge changes, precision gates, interruptions, input spam and repeatability.');
