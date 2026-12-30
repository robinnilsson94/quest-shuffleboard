import { CanvasTexture, Quaternion, Ray, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3, type Matrix4, type PerspectiveCamera, type WebGLRenderer } from 'three';
import type { GameAudio } from '../audio/gameAudio';
import { BOARD_WIDTH, GUTTER_DEPTH, GUTTER_END, GUTTER_SIDE, PUCK, TABLES, WAX, type TableSpec } from '../physics/spec';
import { createPuck, launch, lay, moving, step, type Hit, type Owner, type Puck, type Shot } from '../physics/world';
import type { Kim } from '../view/kim';
import { Label, TITLE_FONT } from '../view/panel';
import { PUCK_POSE } from '../view/playerHand';
import { gripRotation } from '../view/puckGrip';
import { PuckView } from '../view/puckView';
import { updateReflections } from '../view/reflection';
import { SandView } from '../view/sandView';
import { Scoreboard } from '../view/scoreboard';
import { floorShadow, TableView, type TableMaterials } from '../view/tableView';
import { shake, think } from './ai';
import { aimRay, pulse, showBeam, type HandInput, type Hands } from './hands';
import { Menu, type MenuAction } from './menu';
import { Room } from './room';
import { nextStarter, other, pastFoul, PUCKS_EACH, scoreFrame, valueOf } from './rules';
import { loadSettings, saveSettings } from './settings';
import { tableSolids, type Solid } from './touch';
import { SlideTracker } from './tracker';

const { radius: R, height: H } = PUCK;
const STEP = 0.001;
const HALF = BOARD_WIDTH / 2;
/** Pucken måste släppas innan den kommit så här långt in på bordet. */
const RELEASE_LIMIT = 0.85;
/** Långsammare än så räknas som att pucken ställs ned för att siktas om. */
const MIN_SHOT = 0.22;
/** Pucken landar när handen är nere vid bordet och lyfter först när handen tydligt höjs. */
const LAND = 0.012;
const LIFT = 0.055;
const THINK_BUDGET = 3; // ms per bildruta

type State = 'placing' | 'player' | 'kim' | 'rolling' | 'scored' | 'collect' | 'over';

/** En hand eller musen, i bordets koordinater. */
interface Grab {
  puck: Puck;
  input: HandInput | null;
  /** Från pucken till handen när den togs; går snabbt mot noll så att handen aldrig flyttas från kontrollen. */
  pull: Vector3;
  since: number;
  grounded: boolean;
  tracker: SlideTracker;
}

interface Flight { puck: Puck; from: Vector3; to: Vector3; t: number; time: number; mode: 'out' | 'air' }

interface KimTurn {
  puck: Puck;
  phase: 'fetch' | 'carry' | 'aim' | 'back' | 'push' | 'follow';
  t: number;
  shot: Shot | null;
  thinking: Generator<void, Shot>;
  start: Vector3;
  from: Vector3;
}

export interface GameParts {
  renderer: WebGLRenderer;
  camera: PerspectiveCamera;
  hands: Hands;
  kim: Kim;
  audio: GameAudio;
  materials: TableMaterials;
  onQuit(): void;
}

const v = new Vector3(), w = new Vector3();
const ray = new Ray();
const gripTurn = new Quaternion();

export class Game {
  readonly room: Room;
  readonly settings = loadSettings();
  readonly pucks: Puck[] = Array.from({ length: PUCKS_EACH * 2 }, (_, i) => createPuck(i, i < PUCKS_EACH ? 'player' : 'kim'));
  state: State = 'over';
  readonly score: Record<Owner, number> = { player: 0, kim: 0 };
  private table: TableSpec = TABLES[this.settings.table]!;
  private tableView: TableView | null = null;
  private sand: SandView | null = null;
  private solids: Solid[] = [];
  private shadow: ReturnType<typeof floorShadow> | null = null;
  private readonly puckView = new PuckView(this.pucks);
  private readonly board = new Scoreboard();
  private readonly menu: Menu;
  private readonly hint = new Label();
  private readonly marks: Sprite[] = [];
  private readonly markTextures = [1, 2, 3, 4].map(markTexture);
  private readonly shotPucks = new Set<Puck>();
  private readonly hits: Hit[] = [];
  private flights: Flight[] = [];
  private grab: Grab | null = null;
  private kimTurn: KimTurn | null = null;
  private starter: Owner = 'player';
  private turn: Owner = 'player';
  private message = '';
  private wait = 0;
  private rest = 0;
  private pendingFrame = false;
  private matchOver = false;
  private startedPlacing = false;
  private readonly head = new Vector3();
  private readonly forward = new Vector3();
  private readonly mouse = { at: new Vector2(), down: false, pressed: false, released: false };

  constructor(private readonly parts: GameParts) {
    this.room = new Room(parts.renderer);
    this.menu = new Menu(this.settings);
    const { scene, root } = this.room;
    root.add(this.puckView.group, this.board.group, parts.kim.group);
    scene.add(this.menu.mesh, this.hint.mesh);
    for (let i = 0; i < PUCKS_EACH; i++) {
      const sprite = new Sprite(new SpriteMaterial({ map: this.markTextures[0]!, depthTest: false, toneMapped: false }));
      sprite.visible = false;
      sprite.scale.setScalar(0.085);
      this.marks.push(sprite);
      root.add(sprite);
    }
    this.build();
    this.restart();
  }

  private get mu(): number {
    return WAX[this.settings.wax];
  }

  /** Bygger bordet i vald längd. */
  private build(): void {
    this.table = TABLES[this.settings.table]!;
    this.tableView?.dispose();
    this.shadow?.removeFromParent();
    this.shadow?.geometry.dispose();
    this.shadow?.material.map?.dispose();
    this.shadow?.material.dispose();
    this.tableView = new TableView(this.table, this.parts.materials);
    this.shadow = floorShadow(this.table);
    this.sand?.dispose();
    this.sand = new SandView(this.table, this.parts.materials.sand);
    this.solids = tableSolids(this.table);
    this.room.root.add(this.tableView.group, this.shadow, this.sand.mesh);
    this.room.fit(this.table);
    this.board.place(this.table);
    this.parts.kim.place(this.table, this.kimSide);
  }

  private get kimSide(): 1 | -1 {
    return this.settings.side === 'höger' ? 1 : -1;
  }

  restart(): void {
    this.score.player = this.score.kim = 0;
    this.pendingFrame = this.matchOver = false;
    this.starter = Math.random() < 0.5 ? 'player' : 'kim';
    this.startFrame(true);
  }

  private startFrame(now: boolean): void {
    this.drop();
    this.kimTurn = null;
    this.parts.kim.reach = null;
    this.shotPucks.clear();
    this.sand?.spread(now ? 1 : 0.55);
    this.flights = [];
    for (const mark of this.marks) mark.visible = false;
    for (const puck of this.pucks) {
      const to = this.rackSpot(puck);
      if (now) lay(puck, to.x, to.z, to.y, 'out');
      else this.fly(puck, to, 0.9, 'out');
    }
    this.turn = this.starter;
    this.state = 'collect';
  }

  /** Puckarna väntar i rännan vid skjutänden: Kims på Kims sida, spelarens på den andra. */
  private rackSpot({ id, owner }: Puck): Vector3 {
    const side = owner === 'kim' ? this.kimSide : -this.kimSide;
    return new Vector3(side * (0.075 + (id % PUCKS_EACH) * (2 * R + 0.007)), -GUTTER_DEPTH + H / 2, this.table.length / 2 + GUTTER_END / 2);
  }

  private fly(puck: Puck, to: Vector3, time: number, mode: Flight['mode']): void {
    this.flights.push({ puck, from: new Vector3(puck.x, puck.y, puck.z), to, t: 0, time, mode });
    puck.mode = 'out';
  }

  private left(owner: Owner): number {
    return this.pucks.filter((p) => p.owner === owner && !this.shotPucks.has(p)).length;
  }

  // ---- Session och placering ----

  sessionStarted(): void {
    this.startedPlacing = false;
    this.menu.hide();
    this.beginPlacing();
  }

  sessionEnded(): void {
    this.room.unpin();
    this.drop();
    this.menu.hide();
    this.hint.hide();
    if (this.state === 'placing') this.resume();
    this.room.put(0, -(this.table.length / 2 + 0.55), 0);
  }

  private beginPlacing(): void {
    this.drop();
    this.room.unpin();
    if (this.kimTurn) this.abortKim();
    if (this.state === 'over') this.matchOver = true;
    this.state = 'placing';
  }

  /** Tillbaka till det som pågick innan bordet flyttades. */
  private resume(): void {
    this.state = this.matchOver ? 'over' : this.pendingFrame ? 'scored' : moving(this.pucks) ? 'rolling' : 'collect';
    this.matchOver = false;
  }

  private place(dt: number): void {
    if (!this.startedPlacing) {
      if (!this.parts.renderer.xr.getFrame()?.getViewerPose(this.parts.renderer.xr.getReferenceSpace()!)) return;
      this.room.putInFront(this.head, this.forward, this.table);
      this.startedPlacing = true;
    }
    this.hint.show('Peka på golvet dit bordet ska\nVrid: spak i sidled   Längd: spak upp/ned   Ställ ut: avtryckaren');
    this.hint.mesh.position.copy(this.head).addScaledVector(v.set(this.forward.x, 0, this.forward.z).normalize(), 1.2);
    this.hint.mesh.position.y -= 0.02;
    this.hint.mesh.lookAt(this.head);
    let { x, z, yaw } = this.room.placement;
    for (const input of this.parts.hands.all) {
      if (!input.gamepad) {
        showBeam(input, 0);
        continue;
      }
      yaw -= input.rawX * dt * 1.4;
      if (input.stickY) {
        const next = Math.max(0, Math.min(TABLES.length - 1, this.settings.table + input.stickY));
        if (next !== this.settings.table) {
          this.settings.table = next;
          saveSettings(this.settings);
          this.build();
          this.startFrame(true);
          this.state = 'placing';
          pulse(input, 0.3, 20);
        }
      }
      aimRay(input, ray);
      const leads = input === this.pointer();
      showBeam(input, leads ? Math.min(6, ray.direction.y < -0.05 ? ray.origin.y / -ray.direction.y : 6) : 0);
      if (leads && ray.direction.y < -0.05) {
        Room.onFloor(ray.origin, ray.direction, this.head, v);
        const k = 1 - Math.exp(-dt * 14);
        x += (v.x - x) * k;
        z += (v.z - z) * k;
      }
      if (input.trigger) {
        this.room.put(x, z, yaw);
        this.room.pin();
        this.hint.hide();
        for (const each of this.parts.hands.all) showBeam(each, 0);
        pulse(input, 0.7, 60);
        this.resume();
        return;
      }
    }
    this.room.put(x, z, yaw);
  }

  /** Den hand som pekar: den som senast tryckte, från början höger. */
  private lastHand: HandInput | null = null;
  private pointer(): HandInput | null {
    const { all } = this.parts.hands;
    for (const input of all) if (input.pressed) this.lastHand = input;
    if (this.lastHand?.gamepad) return this.lastHand;
    return all.find((i) => i.side === 'right' && i.gamepad) ?? all.find((i) => i.gamepad) ?? null;
  }

  // ---- Varje bildruta ----

  update(time: number, dt: number): void {
    const { renderer, camera, hands, kim, audio } = this.parts;
    const { xr } = renderer;
    const eye = xr.isPresenting ? xr.getCamera() : camera;
    eye.updateWorldMatrix(true, false);
    this.head.setFromMatrixPosition(eye.matrixWorld);
    this.forward.set(0, 0, -1).transformDirection(eye.matrixWorld);
    audio.listen(this.head, this.forward, v.set(0, 1, 0).transformDirection(eye.matrixWorld));
    hands.update();
    this.room.follow();

    if (this.menu.open) this.runMenu();
    else if (hands.all.some((i) => i.lower)) this.openMenu();
    else if (this.state === 'placing') this.place(dt);
    else this.play(time, dt);

    this.showHands(dt);
    this.watch();
    kim.update(dt);
    this.puckView.update(this.table, this.menu.open ? 0 : this.rest);
    this.sand?.update(this.pucks);
    updateReflections(this.room.root, this.table);
    this.board.show({
      score: { ...this.score }, left: { player: this.left('player'), kim: this.left('kim') },
      turn: this.state === 'player' || this.state === 'kim' ? this.turn : null, hammer: other(this.starter), target: this.settings.target, message: this.message,
    });
    this.mouse.pressed = this.mouse.released = false;
  }

  private play(time: number, dt: number): void {
    this.simulate(dt);
    this.updateFlights(dt);
    switch (this.state) {
      case 'collect':
        this.message = '';
        if (!this.flights.length) this.nextTurn();
        break;
      case 'player':
        this.playerTurn(time, dt);
        break;
      case 'kim':
        this.playKim(dt);
        break;
      case 'rolling':
        if (this.kimTurn) this.playKim(dt);
        if (!moving(this.pucks) && !this.flights.length) this.settle();
        break;
      case 'scored':
        this.wait -= dt;
        if (this.wait <= 0) {
          this.pendingFrame = false;
          this.startFrame(false);
        }
        break;
      case 'over':
        this.wait -= dt;
        if (this.wait <= 0 && (this.mouse.pressed || this.parts.hands.all.some((i) => i.pressed))) this.restart();
        break;
      default:
    }
  }

  private simulate(dt: number): void {
    if (!moving(this.pucks)) {
      this.rest = 0;
      this.parts.audio.slide(0, this.room.root.position);
      return;
    }
    this.rest += dt;
    while (this.rest >= STEP) {
      step(this.pucks, this.table, this.mu, STEP, { hits: this.hits });
      this.rest -= STEP;
    }
    let count = 0;
    for (const hit of this.hits.sort((a, b) => b.speed - a.speed)) {
      if (count++ > 3) break;
      this.parts.audio.hit(hit.type, hit.speed, this.world(hit.x, hit.y, hit.z));
    }
    this.hits.length = 0;
    let fastest: Puck | null = null, top = 0;
    for (const p of this.pucks) {
      const speed = p.mode === 'board' && !p.asleep ? Math.hypot(p.vx, p.vz) : 0;
      if (speed > top) {
        top = speed;
        fastest = p;
      }
    }
    if (fastest) this.parts.audio.slide(top, this.world(fastest.x, fastest.y, fastest.z));
    else this.parts.audio.slide(0, this.room.root.position);
  }

  private world(x: number, y: number, z: number): Vector3 {
    return this.room.root.localToWorld(w.set(x, y, z));
  }

  private updateFlights(dt: number): void {
    this.flights = this.flights.filter((flight) => {
      flight.t = Math.min(1, flight.t + dt / flight.time);
      const { puck, from, to, t } = flight;
      const k = t * t * (3 - 2 * t);
      v.lerpVectors(from, to, k);
      v.y += Math.sin(Math.PI * k) * Math.min(0.22, 0.06 + from.distanceTo(to) * 0.08);
      lay(puck, v.x, v.z, v.y, t === 1 ? flight.mode : 'out');
      return t < 1;
    });
  }

  private nextTurn(): void {
    if (this.shotPucks.size === this.pucks.length) {
      this.finishFrame();
      return;
    }
    // Den som börjar skjuter varannan gång, så turen följer av antalet skjutna puckar.
    this.turn = this.shotPucks.size % 2 ? other(this.starter) : this.starter;
    if (this.turn === 'player') {
      this.state = 'player';
      this.message = this.left('player') === PUCKS_EACH ? 'Din tur: ta en röd puck' : 'Din tur';
    } else {
      this.state = 'kim';
      this.message = 'Kims tur';
      this.beginKim();
    }
  }

  /** Allt ligger still: plocka bort puckar som inte nådde foul-linjen. */
  private settle(): void {
    let removed = false;
    for (const puck of this.shotPucks) {
      if (puck.mode !== 'board' || pastFoul(puck, this.table)) continue;
      const side = puck.x < 0 ? -1 : 1;
      this.fly(puck, new Vector3(side * (HALF + GUTTER_SIDE / 2), -GUTTER_DEPTH + H / 2, puck.z), 0.6, 'air');
      removed = true;
    }
    if (removed) {
      this.message = 'För kort: pucken räknas inte';
      return;
    }
    if (!this.kimTurn) this.nextTurn();
  }

  private finishFrame(): void {
    const result = scoreFrame(this.pucks, this.table);
    result.counting.forEach((puck, i) => {
      const mark = this.marks[i]!;
      mark.material.map = this.markTextures[valueOf(puck, this.table) - 1]!;
      mark.material.needsUpdate = true;
      mark.position.set(puck.x, puck.y + 0.09, puck.z);
      mark.visible = true;
    });
    const { kim, audio } = this.parts;
    if (result.winner) {
      this.score[result.winner] += result.points;
      audio.result(result.winner === 'player', this.world(0, 0.3, -this.table.length / 2));
      if (result.winner === 'kim') kim.feel('celebrate');
      else if (result.points >= 3) kim.feel('disappointed');
      this.message = `${result.winner === 'player' ? 'Du' : 'Kim'} får ${result.points} poäng`;
    } else this.message = 'Ingen poäng den här omgången';
    this.starter = nextStarter(result, this.starter);
    if (result.winner && this.score[result.winner] >= this.settings.target) {
      this.message = `${result.winner === 'player' ? 'Du vann!' : 'Kim vann.'} Tryck för ny match`;
      this.state = 'over';
      this.wait = 1.5;
    } else {
      this.state = 'scored';
      this.pendingFrame = true;
      this.wait = 3.5;
    }
  }

  // ---- Spelarens skott ----

  private playerTurn(time: number, dt: number): void {
    const { grab } = this;
    if (grab) {
      this.hold(grab, time, dt);
      return;
    }
    for (const input of this.parts.hands.all) {
      if (!input.gamepad) continue;
      if (!input.pressed) continue;
      const at = this.handPoint(input, v);
      const puck = this.nearest(at, 0.17) ?? (Math.abs(at.x) < 0.9 && at.z > this.table.length / 2 - 0.9 && at.z < this.table.length / 2 + 0.7 ? this.nearest(at, 9) : null);
      if (puck) {
        this.take(puck, input, at);
        return;
      }
    }
    if (this.mouse.pressed && this.mousePoint(v)) {
      const puck = this.nearest(v, 9);
      if (puck) this.take(puck, null, v);
    }
  }

  /** Spelarens närmaste puck som inte är skjuten. */
  private nearest(at: Vector3, within: number): Puck | null {
    let best: Puck | null = null, distance = within;
    for (const p of this.pucks) {
      if (p.owner !== 'player' || this.shotPucks.has(p)) continue;
      const d = Math.hypot(p.x - at.x, p.y - at.y, p.z - at.z);
      if (d < distance) {
        distance = d;
        best = p;
      }
    }
    return best;
  }

  /**
   * Där pucken hamnar i handen, i bordets koordinater. Handflatan stannar exakt vid kontrollen;
   * bara vinkeln ändras till ett grepp plant mot bordet. `turn` får handens vridning.
   */
  private handPoint({ hand, space, side }: HandInput, out: Vector3, turn = gripTurn): Vector3 {
    const { root } = this.room;
    gripRotation(hand.puckGrip, side === 'right' ? 1 : -1, this.handYaw(space.matrixWorld) + hand.trim, turn);
    root.worldToLocal(out.copy(hand.palm).applyMatrix4(space.matrixWorld));
    return out.add(w.copy(hand.puckGrip.middle).sub(hand.palm).applyQuaternion(turn));
  }

  /** Kontrollens riktning i bordets plan. */
  private handYaw(matrix: Matrix4): number {
    w.set(0, 0, -1).transformDirection(matrix).applyQuaternion(rootInverse(this.room.root.quaternion));
    return Math.atan2(-w.x, -w.z);
  }

  private take(puck: Puck, input: HandInput | null, at: Vector3): void {
    // En puck som redan ställts på bordet läggs tillbaka om man tar en annan.
    for (const p of this.pucks) {
      if (p !== puck && p.owner === 'player' && p.mode === 'board' && !this.shotPucks.has(p)) this.fly(p, this.rackSpot(p), 0.4, 'out');
    }
    this.grab = { puck, input, pull: new Vector3(puck.x, puck.y, puck.z).sub(at), since: 0, grounded: !input, tracker: new SlideTracker() };
    puck.held = true;
    puck.mode = 'board';
    if (input) pulse(input, 0.4, 25);
    this.parts.audio.touch(this.world(puck.x, puck.y, puck.z));
  }

  private hold(grab: Grab, time: number, dt: number): void {
    const { puck, input, tracker, pull } = grab;
    let yaw = 0;
    if (input) {
      this.handPoint(input, v);
      yaw = this.handYaw(input.space.matrixWorld);
    } else if (!this.mousePoint(v)) v.set(puck.x, 0, puck.z);
    grab.since += dt;
    const left = 1 - ease(grab.since / 0.12);
    const x = v.x + pull.x * left, z = v.z + pull.z * left;
    const height = input ? v.y + pull.y * left : H / 2;
    const { length } = this.table;
    const over = Math.abs(x) < HALF && Math.abs(z) < length / 2;
    if (left <= 0) tracker.add(time, x, z, yaw);
    const { vx, vz } = tracker.release();
    const speed = Math.hypot(vx, vz);
    const was = grab.grounded;
    grab.grounded = over && (!input || height < H / 2 + (was ? LIFT : LAND));
    if (input && grab.grounded && !was) {
      pulse(input, 0.55, 22);
      this.parts.audio.touch(this.world(x, 0, z));
    }
    const target = grab.grounded ? H / 2 : Math.max(over ? H / 2 : -GUTTER_DEPTH + H / 2, height);
    puck.x = x;
    puck.z = z;
    // Dämpas bara när pucken landar eller lyfter; i luften följer den handen direkt.
    puck.y = grab.grounded || was ? puck.y + (target - puck.y) * (1 - Math.exp(-dt * 60)) : target;
    puck.q = [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)];
    this.parts.audio.slide(grab.grounded ? speed : 0, this.world(x, 0, z));
    // Sandens rasp i handen, starkare ju fortare pucken glider.
    if (input && grab.grounded && speed > 0.06) pulse(input, Math.min(0.28, 0.05 + speed * 0.08) * (0.6 + 0.8 * Math.random()), 12);
    const crossed = grab.grounded && z < length / 2 - RELEASE_LIMIT;
    if (!crossed && !(input ? input.released || !input.gamepad : this.mouse.released)) return;
    this.letGo(grab, over && height < H / 2 + 0.1, crossed);
  }

  private letGo({ puck, tracker, input }: Grab, onBoard: boolean, crossed: boolean): void {
    this.grab = null;
    puck.held = false;
    const { vx, vz, spin } = tracker.release();
    if (onBoard && -vz > MIN_SHOT) {
      launch(puck, { x: puck.x, z: puck.z, vx, vz, spin });
      this.shotPucks.add(puck);
      this.state = 'rolling';
      this.message = '';
      if (input) pulse(input, 0.3, 30);
    } else if (onBoard && !crossed) lay(puck, puck.x, puck.z);
    else this.fly(puck, this.rackSpot(puck), 0.45, 'out');
  }

  /** Avbryter ett grepp utan att skjuta. */
  private drop(): void {
    if (!this.grab) return;
    const { puck } = this.grab;
    this.grab = null;
    const to = this.rackSpot(puck);
    lay(puck, to.x, to.z, to.y, 'out');
  }

  // ---- Kims skott ----

  private beginKim(): void {
    const puck = this.pucks.find((p) => p.owner === 'kim' && !this.shotPucks.has(p))!;
    const start = new Vector3(this.kimSide * 0.13, H / 2, this.table.length / 2 - 0.6);
    const thinking = think({
      pucks: this.pucks.filter((p) => this.shotPucks.has(p)), table: this.table, mu: this.mu, left: this.pucks.length - this.shotPucks.size - 1, startX: start.x, startZ: start.z,
    }, this.settings.level);
    this.kimTurn = { puck, phase: 'fetch', t: 0, shot: null, thinking, start, from: new Vector3(puck.x, puck.y, puck.z) };
  }

  private abortKim(): void {
    const { puck } = this.kimTurn!;
    this.kimTurn = null;
    this.parts.kim.reach = null;
    if (this.shotPucks.has(puck)) return;
    const to = this.rackSpot(puck);
    lay(puck, to.x, to.z, to.y, 'out');
  }

  private playKim(dt: number): void {
    const turn = this.kimTurn!;
    const { kim } = this.parts;
    const { puck, start, from } = turn;
    const go = (phase: KimTurn['phase']): void => {
      turn.phase = phase;
      turn.t = 0;
      from.set(puck.x, puck.y, puck.z);
    };
    turn.t += dt;
    if (!turn.shot) {
      const until = performance.now() + THINK_BUDGET;
      do {
        const { value, done } = turn.thinking.next();
        if (done) turn.shot = shake(value!, this.settings.level);
      } while (!turn.shot && performance.now() < until);
    }
    const { shot } = turn;
    const speed = shot ? Math.hypot(shot.vx, shot.vz) : 1;
    const swing = Math.min(0.36, Math.max(0.14, speed * 0.2));
    const dir = shot ? v.set(shot.vx / speed, 0, shot.vz / speed) : v.set(0, 0, -1);
    const reach = (kim.reach ??= new Vector3(puck.x, puck.y, puck.z));
    switch (turn.phase) {
      case 'fetch':
        if (kim.there) {
          puck.held = true;
          this.parts.audio.touch(this.world(puck.x, puck.y, puck.z));
          go('carry');
        }
        break;
      case 'carry': {
        const k = ease(turn.t / 0.75);
        // Upp ur rännan först, sedan in över bordet.
        w.set(start.x, H / 2, start.z + 0.1);
        puck.x = from.x + (w.x - from.x) * k;
        puck.z = from.z + (w.z - from.z) * k;
        puck.y = from.y + (H / 2 - from.y) * ease(Math.min(1, turn.t / 0.35)) + Math.sin(Math.PI * k) * 0.05;
        puck.mode = 'board';
        if (turn.t >= 0.75) {
          puck.y = H / 2;
          this.parts.audio.touch(this.world(puck.x, puck.y, puck.z));
          go('aim');
        }
        break;
      }
      case 'aim':
        if (shot && turn.t > 0.6) go('back');
        break;
      case 'back': {
        const k = ease(turn.t / 0.55);
        puck.x = from.x + (start.x - dir.x * swing - from.x) * k;
        puck.z = from.z + (start.z - dir.z * swing - from.z) * k;
        this.parts.audio.slide(turn.t < 0.55 ? 0.25 : 0, this.world(puck.x, 0, puck.z));
        if (turn.t >= 0.62) go('push');
        break;
      }
      case 'push': {
        // Jämn acceleration från stilla till exakt skottets fart i släppet.
        const time = (2 * swing) / speed;
        const s = swing * Math.min(1, turn.t / time) ** 2;
        puck.x = start.x - dir.x * (swing - s);
        puck.z = start.z - dir.z * (swing - s);
        this.parts.audio.slide((speed * turn.t) / time, this.world(puck.x, 0, puck.z));
        if (turn.t >= time) {
          launch(puck, shot!);
          this.shotPucks.add(puck);
          this.state = 'rolling';
          this.message = '';
          turn.phase = 'follow';
          turn.t = 0;
          from.copy(start);
        }
        break;
      }
      case 'follow': {
        // Handen fortsätter en bit och lyfter innan armen går tillbaka.
        const k = 1 - Math.exp(-turn.t * 9);
        reach.copy(from).addScaledVector(dir, Math.min(0.16, speed * 0.07) * k);
        reach.y += 0.05 * k;
        if (turn.t > 0.45) {
          kim.reach = null;
          this.kimTurn = null;
        }
        return;
      }
    }
    reach.set(puck.x, puck.y, puck.z);
  }

  // ---- Blickar, händer, meny ----

  /** Kim tittar på det som händer: pucken i rörelse, sin egen puck, eller spelaren. */
  private watch(): void {
    const { look } = this.parts.kim;
    const roller = this.pucks.find((p) => p.mode === 'board' && !p.asleep && !p.held);
    if (roller) look.set(roller.x, roller.y, roller.z);
    else if (this.kimTurn?.phase === 'fetch' || this.kimTurn?.phase === 'carry') look.set(this.kimTurn.puck.x, this.kimTurn.puck.y, this.kimTurn.puck.z);
    else if (this.kimTurn) look.set(0, 0, -this.table.length / 2 + 0.3);
    else if (this.grab) look.set(this.grab.puck.x, 0, this.grab.puck.z - 0.4);
    else if (this.state === 'player' || this.state === 'over') this.room.root.worldToLocal(look.copy(this.head));
    else look.set(0, 0, -this.table.length / 2 + 0.3);
  }

  private showHands(dt: number): void {
    const root = this.room.root;
    for (const input of this.parts.hands.all) {
      if (!input.gamepad) continue;
      const { hand, space } = input;
      const held = this.grab?.input === input ? this.grab.puck : null;
      const goal = held ? 1 : 0;
      input.pose += (goal - input.pose) * (1 - Math.exp(-dt * (held ? 22 : 14)));
      // Fingrarna formar sig redan när en puck är inom räckhåll, men handen flyttas inte.
      const near = !held && this.state === 'player' && !this.grab && !this.menu.open && this.nearest(this.handPoint(input, v), 0.15);
      hand.setPose(PUCK_POSE * Math.max(input.pose, near ? 0.7 : 0), 0);
      space.matrixWorld.decompose(hand.group.position, hand.group.quaternion, w);
      this.feel(input, dt, !held && !this.menu.open && this.state !== 'placing');
      if (held) input.gripHeight = held.y;
      if (input.pose < 0.02) continue;
      const turn = new Quaternion();
      const at = this.handPoint(input, new Vector3(), turn);
      at.y = input.gripHeight;
      at.sub(v.copy(hand.puckGrip.middle).applyQuaternion(turn));
      root.localToWorld(at);
      turn.premultiply(root.quaternion);
      const k = ease(input.pose);
      hand.group.position.lerp(at, k);
      hand.group.quaternion.slerp(turn, k);
    }
  }

  /** Kontrollen vibrerar när handen nuddar bordet, från alla håll. */
  private feel(input: HandInput, dt: number, active: boolean): void {
    const { hand, space, touch } = input;
    const points = hand.feelers.map((point) => this.room.root.worldToLocal(point.clone().applyMatrix4(space.matrixWorld)));
    const { strength, hit } = touch.update(points, this.solids, dt);
    if (!active) return;
    if (strength > 0) pulse(input, strength, hit ? 45 : 14);
    if (hit) this.parts.audio.hit('wood', strength * 0.9, this.world(hit.x, hit.y, hit.z));
  }

  openMenu(): void {
    this.drop();
    this.hint.hide();
    this.menu.show(this.head, this.forward);
  }

  private runMenu(): void {
    const { hands, camera } = this.parts;
    let action: MenuAction | null = null;
    const pointer = this.pointer();
    for (const input of hands.all) {
      if (input !== pointer) {
        showBeam(input, 0);
        continue;
      }
      const distance = this.menu.point(aimRay(input, ray));
      showBeam(input, distance || 1.5, distance > 0);
      if (input.trigger) action = this.menu.press();
    }
    if (!pointer) {
      this.menu.pointFromScreen(this.mouse.at, camera);
      if (this.mouse.pressed) action = this.menu.press();
    }
    if (hands.all.some((i) => i.lower)) action = 'close';
    if (!action) return;
    if (pointer) pulse(pointer, 0.3, 20);
    if (action === 'changed') this.applySettings();
    else this.closeMenu(action);
  }

  private closeMenu(action: MenuAction): void {
    this.menu.hide();
    for (const input of this.parts.hands.all) showBeam(input, 0);
    if (action === 'restart') this.restart();
    else if (action === 'quit') this.parts.onQuit();
    else if (action === 'move' && this.parts.renderer.xr.isPresenting) this.beginPlacing();
  }

  private applySettings(): void {
    saveSettings(this.settings);
    const longer = this.table !== TABLES[this.settings.table];
    const side = Math.sign(this.parts.kim.group.position.x) !== this.kimSide;
    if (!longer && !side) return;
    // Omgången spelas om från början när bordet eller Kims plats ändras. Ställningen står kvar.
    const near = this.table.length / 2;
    const placing = this.state === 'placing';
    this.build();
    if (longer) {
      // Skjutänden står kvar där spelaren är; bordet växer bortåt.
      const { x, z, yaw } = this.room.placement;
      const shift = near - this.table.length / 2;
      this.room.put(x + Math.sin(yaw) * shift, z + Math.cos(yaw) * shift, yaw);
      this.room.pin();
    }
    this.pendingFrame = false;
    this.startFrame(true);
    if (placing) this.state = 'placing';
  }

  // ---- Mus, för att prova utan headset ----

  mouseMove(x: number, y: number): void {
    this.mouse.at.set(x, y);
  }

  mouseButton(down: boolean): void {
    this.mouse.down = down;
    if (down) this.mouse.pressed = true;
    else this.mouse.released = true;
  }

  private mousePoint(out: Vector3): boolean {
    const { camera } = this.parts;
    out.set(this.mouse.at.x, this.mouse.at.y, 0.5).unproject(camera).sub(this.head).normalize();
    if (out.y > -0.02) return false;
    const t = (this.room.root.position.y - this.head.y) / out.y;
    out.multiplyScalar(t).add(this.head);
    this.room.root.worldToLocal(out);
    return true;
  }
}

const inverse = new Quaternion();
const rootInverse = (q: Quaternion): Quaternion => inverse.copy(q).invert();
const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

function markTexture(value: number): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#ffb238';
  c.beginPath();
  c.arc(64, 64, 62, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#161006';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `700 104px ${TITLE_FONT}`;
  c.fillText(String(value), 64, 72);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}
