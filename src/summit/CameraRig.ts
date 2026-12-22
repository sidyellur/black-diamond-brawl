import * as T from 'three';
import { center, clamp, elevation, height, smooth } from './course';
import type { SummitRun } from './run';

/** Everything the viewer's eye does. Reads the simulation, never changes it. */
export class CameraRig {
  private followX = 0;
  private pitch = -0.29;
  private zoom = 0;
  private roll = 0;
  private compression = 0;
  private readonly targetPose = new T.Quaternion();
  private readonly forward = new T.Quaternion();
  private readonly watchPoint = new T.Vector3();

  constructor(private readonly reduced: boolean) {}

  reset() {
    this.followX = 0;
    this.pitch = -0.29;
    this.compression = this.zoom = this.roll = 0;
  }

  update(
    cam: T.PerspectiveCamera,
    run: SummitRun,
    dt: number,
    wind: number,
    soil: number,
    intro: number,
    finish: number,
    replay?: number
  ) {
    const p = run.player,
      d = p.d;
    const lerp = (a: number, b: number, rate: number) => a + (b - a) * (1 - Math.exp(-dt * rate));
    const portrait = cam.aspect < 1;
    this.followX = clamp(lerp(this.followX, p.x, this.reduced ? 50 : 11), p.x - 1, p.x + 1);
    const grade = (elevation(d + 17) - elevation(d - 1)) / 18;
    this.pitch = lerp(this.pitch, Math.atan(grade), 4.5);
    this.zoom = lerp(this.zoom, this.reduced ? 0 : run.boosting ? 1 : clamp((p.speed - 11) / 29, 0, 0.42), 4);
    this.roll = lerp(this.roll, this.reduced ? 0 : -p.edge * 0.044, 5);
    const orbit = finish * 2.55;
    const flight = smooth(0.1, 4.8, p.clearance);
    const strike = this.reduced ? 0 : p.contact.kick;
    // Keep the sightline on the next feature during contact. Only the
    // optional end-of-race replay reframes around a passing rival.
    const back = (portrait ? 5.65 : 4.3) + this.zoom * 0.48 + intro * 0.32 + flight * 0.64;
    const swing = this.reduced ? 0 : intro * (0.39 + 0.08 * Math.sin(wind * 0.41)) + orbit;
    const dir = (center(d + 22) - center(d)) / 22;
    const lift = p.clearance * (0.6 + 0.23 * flight) + (p.grind ? Math.max(0, p.y - soil) * 0.65 : 0);
    const stable = elevation(d);
    this.compression = lerp(this.compression, this.reduced ? 0 : p.load, 18);
    const floor = stable - this.compression * 0.29 + clamp(soil - stable, -0.65, 2) * 0.55;
    const camX = this.followX - strike * 0.09 + back * Math.sin(swing) - dir * back * 0.46;
    const camZ = -d + back * Math.cos(swing);
    cam.position.set(
      camX,
      Math.max(
        height(camX, -camZ) + 0.95,
        floor + lift + back * (0.49 - Math.sin(this.pitch) * Math.cos(swing)) + 0.1 - intro * 0.52
      ),
      camZ
    );
    const yaw = Math.atan(dir * 0.69 + p.vx * 0.004);
    cam.rotation.set(
      this.pitch - 0.058 + intro * 0.078 + smooth(0, 3, p.clearance) * 0.07,
      swing - yaw,
      this.roll - strike * 0.024,
      'YXZ'
    );
    cam.fov = (portrait ? 70 : 58) + this.zoom * 7 + (this.reduced ? 0 : flight * 2.3);
    if (finish > 0 && !this.reduced) {
      this.forward.copy(cam.quaternion);
      cam.lookAt(p.x, p.y + 1.05, -d);
      this.targetPose.copy(cam.quaternion);
      cam.quaternion.copy(this.forward).slerp(this.targetPose, smooth(0, 0.36, finish));
      cam.rotateY(0.11 * finish);
    }
    if (replay !== undefined && !this.reduced) {
      // Swing from a low three-quarter view to the tail. Keep clear of
      // the slope even on landings beside an elevated powder bank.
      const spin = 1.99 - 1.84 * smooth(0, 1, replay);
      const elapsed = run.time - run.lastCheck;
      const foe = run.racers[run.checkedId];
      const accent = run.lastPower * smooth(0, 0.25, elapsed) * (1 - smooth(0.48, 1.2, elapsed));
      const frame = accent * clamp((foe.x - p.x) * 0.36, -1.8, 1.8);
      const radius = portrait ? 4.55 : 3.62;
      const x = p.x + (radius + accent * 1.5) * Math.sin(spin),
        back = (radius + accent * 1.5) * Math.cos(spin);
      const y = Math.max(height(x, d - back) + 0.64, p.y + 1.36 + 0.28 * back - 0.38 * p.clearance);
      cam.position.set(x, y, -d + back);
      cam.lookAt(this.watchPoint.set(p.x + frame * 0.8, p.y + 0.86, -d - 0.24 + accent * 0.7));
      cam.fov = portrait ? 65 : 48;
    }
    cam.updateProjectionMatrix();
  }
}
