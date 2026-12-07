import { Renderer } from '../gl/renderer';
import { Globe } from '../gl/globe';
import { CameraRig } from '../gl/rig';
import { Trails } from '../gl/trails';
import { Labels } from '../gl/labels';
import { FpsMeter } from '../ui/fps';
import { TimelineUI } from '../ui/timeline';
import { SentenceLine } from '../ui/sentence';
import { Director, discDistance } from './choreography';
import type { Stage, StageHooks } from './stage';

/** The full experience: WebGL globe, light trails, labels, timeline. */
export function createGlobeStage(canvas: HTMLCanvasElement, hooks: StageHooks, showFps: boolean): Stage & { debug: Record<string, unknown> } {
  const renderer = new Renderer(canvas);
  const globe = new Globe(renderer.pixelRatio);
  renderer.scene.add(globe.group, globe.stars);
  const trails = new Trails(renderer.pixelRatio);
  renderer.scene.add(trails.group);
  const rig = new CameraRig(renderer.camera, canvas);
  const labels = new Labels(document.getElementById('labels')!, renderer.camera);
  const sentence = new SentenceLine();
  const fps = new FpsMeter(showFps);
  let director: Director;
  const timeline = new TimelineUI({
    onScrub: (p) => director.scrub(p),
    onScrubEnd: () => director.scrubEnd(),
    onTogglePause: () => director.togglePause(),
    onSkip: () => director.skip(),
  });
  director = new Director({ renderer, rig, globe, trails, labels, timeline, sentence, ...hooks });
  const still = hooks.reducedMotion();
  rig.drift = still ? 0 : 3.2;
  rig.stiffness = 0.8;
  rig.setTarget(28, 10, 4.6 * director.distScale, true);
  rig.snap();
  document.body.classList.add('tier-' + renderer.tier);
  // the coastlines (one small file for the whole world and a sharper Europe); the land fades in once loaded
  let coastReady = false;
  globe.loadCoast().then(() => (coastReady = true), (e: unknown) => console.warn('[babel-atlas] coast', e));

  // automatic quality fallback: if the frame rate stays low, step down a tier (at most twice)
  let lowFor = 0;
  let warm = 0;
  const checkQuality = (dt: number) => {
    warm += dt;
    if (warm < 3 || document.hidden) return;
    lowFor = fps.avg < 40 ? lowFor + dt : 0;
    if (lowFor > 2.5) {
      lowFor = 0;
      warm = 0;
      const was = renderer.tier;
      if (renderer.degrade()) {
        globe.setPixelRatio(renderer.pixelRatio);
        trails.setPixelRatio(renderer.pixelRatio);
        document.body.classList.replace('tier-' + was, 'tier-' + renderer.tier);
        console.info(`[babel-atlas] low frame rate: quality ${was} → ${renderer.tier}`);
      }
    }
  };

  let land = still ? 1 : 0;
  return {
    kind: '3d',
    get phase() {
      return director.phase;
    },
    play: (w, t) => director.play(w, t),
    skip: () => director.skip(),
    togglePause: () => director.togglePause(),
    reset() {
      director.reset();
      sentence.clear();
      if (hooks.reducedMotion()) rig.drift = 0;
    },
    highlight(i) {
      trails.selected = i;
    },
    select(i) {
      trails.selected = i;
      if (director.phase === 'atlas') director.frameAll(hooks.reducedMotion(), i);
    },
    resize() {
      renderer.resize();
      trails.res.set(window.innerWidth, window.innerHeight);
      director.applyLayout(true);
      if (director.phase === 'atlas') director.frameAll(true, trails.selected);
    },
    frame(dt, t) {
      if (coastReady) land = Math.min(1, land + dt * 1.4); // land fully drawn ~0.7 s after the coast data arrives
      director.update(dt, t);
      rig.update(dt);
      // 0 when the whole globe is in view, 1 in a close regional view. Measured against the distance at
      // which the whole disc fits this screen's free space, so a phone (whose whole-globe view sits much
      // further out) gets the sharper Europe coast and the 5° lines at the same apparent zoom as a desktop
      const whole = discDistance(Math.max(120, Math.min(director.frame.hw, director.frame.hh)));
      globe.zoom = Math.min(1, Math.max(0, (whole * 0.92 - rig.dist) / (whole * 0.3)));
      globe.update(t, dt, land);
      renderer.render(t);
      fps.tick(renderer.tier);
      checkQuality(dt);
    },
    debug: { director, trails, renderer, rig, globe },
  };
}
