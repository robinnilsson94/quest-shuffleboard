import { ACESFilmicToneMapping, Color, PCFShadowMap, PerspectiveCamera, WebGLRenderer } from 'three';
import { GameAudio } from './audio/gameAudio';
import { Game } from './game/game';
import { Hands } from './game/hands';
import { browserStorage, Sharpness } from './sharpness';
import { Kim } from './view/kim';
import { loadFonts } from './view/panel';
import { PlayerHand } from './view/playerHand';
import { loadTableMaterials } from './view/tableView';

const status = document.querySelector<HTMLParagraphElement>('#status')!;
const button = document.querySelector<HTMLButtonElement>('#enter')!;

async function start(): Promise<void> {
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor'); // y = 0 är det riktiga golvet
  const sharpness = new Sharpness(renderer.xr, browserStorage());
  document.body.prepend(renderer.domElement);

  const camera = new PerspectiveCamera(55, 1, 0.03, 60);
  // Gäller bara på webbsidan. I headsetet styr huvudet.
  const resetCamera = (): void => {
    camera.fov = 55;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.position.set(-0.1, 1.62, 0.25);
    camera.rotation.set(-0.42, 0, 0);
    camera.scale.setScalar(1);
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  };
  resetCamera();

  const [kim, left, right, materials] = await Promise.all([
    Kim.load(), PlayerHand.load('left'), PlayerHand.load('right'), loadTableMaterials(renderer.capabilities.getMaxAnisotropy()), loadFonts(),
  ]);
  const audio = new GameAudio();
  let hands: Hands;
  const quit = (): void => void renderer.xr.getSession()?.end().catch(showError);
  const game = new Game({
    renderer, camera, kim, audio, materials, onQuit: quit,
    get hands() {
      return hands;
    },
  });
  hands = new Hands(renderer, game.room.scene, left, right);
  const { scene } = game.room;
  const backdrop = new Color(0x5b6066);
  scene.background = backdrop;
  game.sessionEnded();
  await renderer.compileAsync(scene, camera);

  const { xr } = navigator;
  const supported = (await xr?.isSessionSupported('immersive-ar').catch(() => false)) ?? false;
  status.textContent = supported ? 'Ta upp kontrollerna och ställ dig där du vill spela.'
    : 'Inget headset hittades. Prova här: håll ned musknappen, dra uppåt och släpp för att skjuta. M öppnar menyn.';
  button.disabled = !supported;

  button.addEventListener('click', async () => {
    if (!xr) return;
    button.disabled = true;
    audio.unlock();
    let session: XRSession | undefined;
    try {
      session = await xr.requestSession('immersive-ar', { requiredFeatures: ['local-floor'], optionalFeatures: ['anchors'] });
      session.addEventListener('end', () => {
        button.disabled = false;
        status.textContent = 'Välkommen tillbaka.';
        scene.background = backdrop;
        game.sessionEnded();
        setTimeout(resetCamera); // Three.js släpper sessionen först efter den här händelsen
      });
      await renderer.xr.setSession(session);
      scene.background = null; // rummet syns genom kameran
      sharpness.begin(session);
      game.sessionStarted();
    } catch (error) {
      await session?.end().catch(() => {});
      button.disabled = false;
      status.textContent = `Spelet kunde inte starta: ${error instanceof Error ? error.message : error}`;
    }
  });

  setupMouse(renderer, game, audio);
  window.addEventListener('resize', () => {
    if (!renderer.xr.isPresenting) resetCamera();
  });

  let last = 0, frames = 0, since = 0;
  renderer.setAnimationLoop((milliseconds) => {
    const time = milliseconds / 1000;
    const dt = last ? Math.min(0.1, Math.max(0, time - last)) : 0;
    last = time;
    if (renderer.xr.isPresenting) sharpness.apply();
    game.update(time, dt);
    renderer.render(scene, camera);
    frames++;
    if (time - since < 1) return;
    if (renderer.xr.isPresenting) sharpness.measured(Math.round(frames / (time - since)));
    frames = 0;
    since = time;
  });
  if (import.meta.env.DEV) Object.assign(window, { game, renderer, camera, ready: true });
}

/** Så att spelet går att prova på en vanlig dator. */
function setupMouse(renderer: WebGLRenderer, game: Game, audio: GameAudio): void {
  const { domElement: canvas } = renderer;
  const move = (event: PointerEvent): void => game.mouseMove((event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerdown', (event) => {
    audio.unlock();
    canvas.setPointerCapture(event.pointerId);
    move(event);
    game.mouseButton(true);
  });
  canvas.addEventListener('pointerup', () => game.mouseButton(false));
  window.addEventListener('keydown', ({ key }) => {
    if (key.toLowerCase() === 'm' && !renderer.xr.isPresenting) game.openMenu();
  });
}

function showError(error: unknown): void {
  console.error(error);
  status.textContent = `Spelet kunde inte laddas: ${error instanceof Error ? error.message : error}`;
}

start().catch(showError);
