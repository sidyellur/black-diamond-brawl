import { titleLogo } from '../render/titleArt';
import Phaser from 'phaser';
import { getRaceAudio } from '../audio/RaceAudio';
import { SCREEN_H, SCREEN_W } from '../config';
import { SkyRenderer } from '../render/SkyRenderer';
import { UI } from '../render/palette';
import { randomSeed, resolveSeed } from '../track/seed';
import { RIDER_FRAME_SIZE } from '../entities/riderArt';
import { AI_RIDER_TEXTURE_KEYS, getSelectedPlayerTexture } from '../entities/playerSprite';
import { createQuickRace, dailyRace, getBestScore, getCourseRecord, getCup, parseChallenge, RaceOptions, utcDate } from '../progression';
import { formatPoints, formatTime, menuButton, menuKeys, menuText, mountainName, MONO } from '../frontend/menu';

export class TitleScene extends Phaser.Scene {
  private seed = 0;
  private sky!: SkyRenderer;
  private drift = 0;
  private leaving = false;
  private courseLabel!: Phaser.GameObjects.Text;
  private courseRecord!: Phaser.GameObjects.Text;
  private sharedChallenge: RaceOptions | null = null;
  private invalidChallenge = false;
  private reducedMotion = false;
  private dailyDateText!: Phaser.GameObjects.Text;
  private lastDateCheck = 0;
  private dropInButton!: Phaser.GameObjects.Container;
  private musicLabel!: Phaser.GameObjects.Text;

  constructor() {
    super({ key: 'TitleScene' });
  }

  create(data?: { seed?: number }): void {
    this.sharedChallenge = typeof data?.seed === 'number' ? null : parseChallenge(window.location.search);
    this.invalidChallenge = typeof data?.seed !== 'number' && new URLSearchParams(window.location.search).has('daily') && !this.sharedChallenge;
    this.seed = typeof data?.seed === 'number' ? data.seed >>> 0 : this.sharedChallenge?.seed ?? resolveSeed();
    this.drift = 0;
    this.lastDateCheck = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.leaving = false;
    this.sky = new SkyRenderer(this);
    this.addBackdrop();
    this.addRiders();
    this.addTitle();
    this.addMusicToggle();
    this.addModes();
    this.addControls();
    this.refreshCourse();
    if (!this.reducedMotion) this.cameras.main.fadeIn(240, 12, 20, 30);

    menuKeys(this, (code) => {
      if (code === 'Enter' || code === 'Space') this.startRace();
      if (code === 'KeyN') this.newMountain();
      if (code === 'KeyC') this.openMenu('CupScene');
      if (code === 'KeyD') this.startRace(dailyRace());
      if (code === 'KeyB') this.startPark(true);
      if (code === 'KeyR') this.startSummit();
      if (code === 'KeyT') this.startPark();
      if (code === 'KeyP') this.startRace({ ...createQuickRace(this.seed), mode: 'practice' });
      if (code === 'KeyL') this.openMenu('LockerScene');
      if (code === 'KeyM') this.toggleMusic();
    });
  }

  /** The music preference, saved with the mute preference. Race music starts on DROP IN!, not here. */
  private addMusicToggle(): void {
    const audio = getRaceAudio();
    const x = 560, y = 20, w = 168, h = 40;
    const plate = this.add.rectangle(x, y, w, h, UI.panel, 0.94).setOrigin(0, 0).setStrokeStyle(1, UI.panelEdge).setInteractive({ useHandCursor: true });
    this.musicLabel = menuText(this, x + w / 2, y + h / 2, '', 13, UI.inkHigh, true).setOrigin(0.5);
    plate.on('pointerover', () => plate.setFillStyle(UI.panelEdge, 0.94));
    plate.on('pointerout', () => plate.setFillStyle(UI.panel, 0.94));
    plate.on('pointerdown', () => this.toggleMusic());
    this.paintMusic(audio.isMusicOn);
  }

  private toggleMusic(): void {
    const audio = getRaceAudio();
    this.paintMusic(audio.toggleMusic());
  }

  private paintMusic(on: boolean): void {
    this.musicLabel.setText(on ? 'MUSIC ON   M' : 'MUSIC OFF   M');
  }

  private addBackdrop(): void {
    const art = this.add.graphics().setDepth(-1_000_000_000);
    art.fillStyle(0xe4eaff);
    art.fillTriangle(400, 326, 960, 208, 960, 448);
    art.fillRect(490, 310, 470, 138);
    art.fillStyle(0xfffef4);
    art.fillTriangle(435, 327, 960, 205, 960, 220);
    art.fillStyle(0x9fc6e1);
    for (let i = 0; i < 13; i++) {
      const y = 270 + i * 12;
      art.fillTriangle(520, y + 64, 960, y - 64, 960, y - 57);
    }
    // Diagonal cut and speed lines echo the pitch of the wordmark.
    const shade = this.add.graphics().setDepth(-900_000_000);
    shade.fillStyle(0x101a31);
    shade.fillRect(0, 0, 448, 448);
    shade.fillTriangle(447, 0, 571, 0, 447, 448);
    for (let i = 0; i < 4; i++) {
      shade.fillStyle(0x101a31, 0.8 - i * 0.17);
      shade.fillTriangle(445, 448, 566 + i * 16, 0, 583 + i * 16, 0);
    }
    shade.fillStyle(0x101a31);
    shade.fillTriangle(419, 336, 960, 277, 960, 448);
    shade.fillRect(421, 336, 539, 112);
    shade.fillRect(400, 315, 159, 40);
    const decoration = this.add.graphics();
    decoration.fillStyle(UI.accentWarn);
    decoration.fillPoints([{ x: 50, y: 29 }, { x: 58, y: 40 }, { x: 50, y: 51 }, { x: 42, y: 40 }], true);
    menuText(this, 70, 40, 'ALPINE CIRCUIT', 12, UI.inkMid, true).setOrigin(0, 0.5);
    this.add.rectangle(861, 40, 140, 52, UI.panel, 0.92);
    menuText(this, 917, 33, 'PERSONAL BEST', 10, UI.inkMid, true).setOrigin(1, 0.5);
    menuText(this, 917, 54, formatPoints(getBestScore()), 23, UI.inkHigh, true).setOrigin(1, 0.5);
  }

  private addRiders(): void {
    const textures = [AI_RIDER_TEXTURE_KEYS[0], AI_RIDER_TEXTURE_KEYS[2], getSelectedPlayerTexture(this)];
    const poses = ['lean-right', 'lean-left', 'swing'] as const;
    const xs = [591, 872, 729];
    const ys = [285, 247, 310];
    const scales = [2.5, 2.3, 5.2];
    const shadow = this.add.graphics();
    textures.forEach((key, i) => {
      shadow.fillStyle(0x284761, i === 2 ? 0.18 : 0.13);
      shadow.fillEllipse(xs[i], ys[i] - 7, 39 * scales[i], 6 * scales[i]);
      const sprite = this.add.image(xs[i], ys[i], key, poses[i]).setOrigin(0.5, 1).setScale(scales[i] * 48 / RIDER_FRAME_SIZE);
      if (!this.reducedMotion) this.tweens.add({ targets: sprite, y: ys[i] - (i === 2 ? 5 : 3), duration: 1600 + i * 270, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
    });
    const spray = this.add.graphics();
    for (let i = 1; i <= 70; i++) {
      const side = i % 2 ? 1 : -1;
      const x = 727 + side * (60 + (i * 37) % 120);
      const y = 295 - ((i * 13) % 43) * Math.abs(x - 727) / 145;
      spray.fillStyle(0xffffff, 0.45 + (i % 6) / 12);
      spray.fillTriangle(x, y, x + side * (i % 17), y - i % 9, x, y + 1 + i % 4);
    }
  }

  private addTitle(): void {
    titleLogo(this);
    menuText(this, 49, 245, 'Four rivals. One finish line.', 18, UI.inkHigh, true);
    menuText(this, 49, 276, 'Carve, grab and fight for first.', 15, UI.inkMid);
    this.dropInButton = menuButton(this, 48, 325, 263, 'DROP IN', 'ENTER', () => this.startRace(), true);
    menuButton(this, 324, 325, 195, 'NEW MOUNTAIN', 'N', () => this.newMountain());
    const summit = menuButton(this, 324, 244, 195, 'SUMMIT 3D', 'R', () => this.startSummit());
    (summit.getAt(1) as Phaser.GameObjects.Text).setColor('#78e5ff');
    this.courseLabel = menuText(this, 49, 394, '', 12, UI.inkMid, true).setFontFamily(MONO);
    this.courseRecord = menuText(this, 49, 415, '', 12, UI.inkLow);
  }


  private startSummit(): void {
    if (this.leaving) return;
    this.leaving = true;
    const link = new URL(location.href);
    link.searchParams.set('summit', '1');
    link.searchParams.set('seed', String(this.seed));
    location.assign(link.href);
  }

  private startPark(bigAir = false): void {
    this.startRace({ ...createQuickRace(this.seed), mode: 'practice', trickPark: true, bigAir });
  }

  private addModes(): void {
    const cup = getCup();
    const hasCup = cup?.status === 'active';
    menuButton(this, 550, 312, 176, hasCup ? 'RESUME CUP' : 'CUP SERIES', 'C', () => this.openMenu('CupScene'));
    menuButton(this, 738, 312, 174, 'DAILY RUN', 'D', () => this.startRace(dailyRace()));
    // Both labels sit over snow: a shared dark plate keeps small text legible.
    this.add.rectangle(731, 375, 362, 24, UI.panel, 0.94);
    menuText(this, 555, 370, hasCup ? `${cup.rounds.length}/3 rounds complete` : '3 mountains. One medal.', 11, UI.inkMid);
    this.dailyDateText = menuText(this, 743, 370, `${utcDate()} · UTC`, 10, UI.inkMid).setFontFamily(MONO);
    menuButton(this, 550, 390, 176, 'PRACTICE', 'P', () => this.startRace({ ...createQuickRace(this.seed), mode: 'practice' }));
    menuButton(this, 738, 390, 174, 'LOCKER', 'L', () => this.openMenu('LockerScene'));
    menuButton(this, 212, 9, 124, 'BIG AIR', 'B', () => this.startPark(true));
    menuButton(this, 346, 9, 170, 'TRICK PARK', 'T', () => this.startPark());
  }

  private openMenu(key: 'CupScene' | 'LockerScene'): void {
    if (this.leaving) return;
    this.leaving = true;
    this.scene.start(key, { seed: this.seed });
  }

  private addControls(): void {
    const plate = this.add.graphics();
    plate.fillStyle(UI.panel, 0.97);
    plate.fillRect(0, 448, SCREEN_W, SCREEN_H - 448);
    plate.fillStyle(UI.panelEdge);
    plate.fillRect(0, 448, SCREEN_W, 1);
    const touch = this.sys.game.device.input.touch || new URLSearchParams(window.location.search).has('touch');
    const controls = touch ? [
      { x: 24, key: 'TAP / HOLD  ← →', label: 'CARVE', hint: 'Tap a lane · hold to carve' },
      { x: 172, key: 'TAP  JUMP', label: 'JUMP', hint: 'Grab at the apex' },
      { x: 320, key: 'TAP  HIT', label: 'ATTACK', hint: 'Hit on snow · grab in air' },
      { x: 468, key: 'HOLD  BOOST', label: 'BOOST', hint: 'Earn it with risky riding' },
      { x: 790, key: 'TAP  PAUSE', label: 'PAUSE', hint: 'Take a breather' }
    ] : [
      { x: 24, key: '← →  /  A D', label: 'CARVE', hint: 'Tap a lane · hold to carve' },
      { x: 172, key: 'SPACE  /  ↑ W', label: 'JUMP', hint: 'Grab at the apex' },
      { x: 320, key: 'F  /  K', label: 'ATTACK', hint: 'Hit on snow · grab in air' },
      { x: 468, key: 'G  /  L', label: 'SHOVE', hint: 'Push a rival into trouble' },
      { x: 616, key: 'SHIFT  /  S  /  ↓', label: 'BOOST', hint: 'Earn it with risky riding' },
      { x: 790, key: 'ESC  /  P', label: 'PAUSE', hint: 'Take a breather' }
    ];
    controls.forEach(({ x, key, label, hint }) => {
      menuText(this, x, 464, key, 14, UI.accentWarn, true).setFontFamily(MONO);
      menuText(this, x, 487, label, 12, UI.inkHigh, true);
      menuText(this, x, 507, hint, 11, UI.inkLow);
    });
  }

  private refreshCourse(): void {
    (this.dropInButton.getAt(1) as Phaser.GameObjects.Text).setText(this.sharedChallenge?.dailyDate ? this.sharedChallenge.mode === 'practice' ? 'DAILY PRACTICE' : 'DAILY DROP IN' : 'DROP IN');
    this.courseLabel.setText(`${this.sharedChallenge?.dailyDate ? `DAILY ${this.sharedChallenge.dailyDate}  /  ` : `${mountainName(this.seed)}  /  `}#${this.seed}`);
    const record = getCourseRecord(this.seed);
    this.courseRecord.setText(this.invalidChallenge ? 'Invalid or outdated daily link. Choose today’s DAILY RUN.' : record
      ? `Mountain best ${formatPoints(record.bestScore)}${record.bestTimeSeconds !== null ? `  ·  Fastest ${formatTime(record.bestTimeSeconds)}` : '  ·  Finish it to set a time'}`
      : 'A fresh line. Make this mountain yours.');
  }

  private newMountain(): void {
    if (this.leaving) return;
    this.sharedChallenge = null;
    this.invalidChallenge = false;
    const previous = this.seed;
    this.seed = randomSeed();
    if (this.seed === previous) this.seed = (previous + 1) >>> 0;
    this.refreshCourse();
    if (!this.reducedMotion) this.tweens.add({ targets: this.courseLabel, alpha: { from: 0.25, to: 1 }, duration: 220 });
  }

  private startRace(options: RaceOptions = this.sharedChallenge ?? createQuickRace(this.seed)): void {
    if (this.leaving) return;
    this.leaving = true;
    if (options.mode === 'daily' && options.dailyDate !== utcDate()) options = { ...options, mode: 'practice' };
    getRaceAudio().unlock();
    this.scene.start('RaceScene', options);
  }

  update(time: number, delta: number): void {
    if (time - this.lastDateCheck >= 1000) {
      this.lastDateCheck = time;
      this.dailyDateText.setText(`${utcDate()} · UTC`);
      if (this.sharedChallenge?.mode === 'daily' && this.sharedChallenge.dailyDate !== utcDate()) {
        this.sharedChallenge = { ...this.sharedChallenge, mode: 'practice' };
        this.refreshCourse();
      }
    }
    if (!this.reducedMotion) this.drift += delta * 0.45;
    this.sky.render(this.drift, 0, SCREEN_H * 0.62);
  }
}
