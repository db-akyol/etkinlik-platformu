/**
 * Renders a post's pages (scripts/social/slides.ts) to files.
 *
 * Pages are HTML drawn in headless Chromium, as scripts/generate-icons.ts
 * does and for the same reason: real fonts, so Turkish and Kurdish letters
 * cannot come out as boxes.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

import { buildMatchCaption, type MatchPost } from "./match-post";
import { fetchPosters } from "./posters";
import { matchScenes, matchSlides, POST_SIZE, postSlides, REEL_SIZE, reelScenes, SCENE_EXIT_MS, type Scene } from "./slides";
import { buildCaption, posterUrls, withPosters, type WeekendPost } from "./weekend-post";

const FPS = 30;

async function load(tab: Page, html: string) {
  await tab.setContent(html, { waitUntil: "networkidle" });
  await tab.evaluate(() => document.fonts.ready);
}

async function drawPost(browser: Browser, slides: string[], outDir: string): Promise<number> {
  const tab = await browser.newPage({ viewport: POST_SIZE });
  for (const [i, html] of slides.entries()) {
    await load(tab, html);
    await tab.screenshot({ path: path.join(outDir, `${String(i + 1).padStart(2, "0")}.png`) });
  }
  await tab.close();
  return slides.length;
}

/** Puts every CSS animation on the page at `ms`, so a frame never depends on how fast it is drawn. */
async function seek(tab: Page, ms: number) {
  await tab.evaluate((time) => {
    for (const animation of document.getAnimations()) {
      animation.pause();
      animation.currentTime = time;
    }
  }, ms);
}

/**
 * Draws the reel frame by frame into ffmpeg. Frames between a scene's
 * arrival and its exit are all alike, so one is drawn and repeated.
 * The sound track is silent: some players reject a video without one.
 */
async function drawReel(browser: Browser, scenes: Scene[], outDir: string): Promise<number> {
  const tab = await browser.newPage({ viewport: REEL_SIZE });
  const ffmpeg = spawn(
    "ffmpeg",
    [
      "-y", "-loglevel", "error",
      "-f", "image2pipe", "-framerate", String(FPS), "-c:v", "mjpeg", "-i", "-",
      "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
      "-shortest",
      "-vf", "scale=in_range=full:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709,format=yuv420p",
      "-c:v", "libx264", "-preset", "medium", "-crf", "18",
      "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart",
      path.join(outDir, "reel.mp4"),
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const finished = new Promise<void>((resolve, reject) => {
    ffmpeg.on("error", (err) => reject(new Error(`could not run ffmpeg: ${err.message}`)));
    ffmpeg.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with code ${code}`))));
  });
  // Reported through `finished`; without a listener a closed pipe would crash the process first.
  ffmpeg.stdin.on("error", () => {});

  const drawFrames = async () => {
    let frames = 0;
    for (const [index, scene] of scenes.entries()) {
      await load(tab, scene.html);
      const exitAt = scene.ms - SCENE_EXIT_MS;
      let held: Buffer | null = null;
      for (let frame = 0; frame < Math.round((scene.ms / 1000) * FPS); frame++) {
        const ms = (frame * 1000) / FPS;
        const still = ms >= scene.settledAt && ms <= exitAt;
        let image: Buffer | null = still ? held : null;
        if (!image) {
          await seek(tab, ms);
          image = await tab.screenshot({ type: "jpeg", quality: 95 });
          if (still) {
            held = image;
            if (index === 0) await tab.screenshot({ path: path.join(outDir, "reel-cover.png") });
          }
        }
        if (!ffmpeg.stdin.write(image)) await once(ffmpeg.stdin, "drain");
        frames++;
      }
    }
    ffmpeg.stdin.end();
    await finished;
    return frames / FPS;
  };

  // Whichever comes first: a missing ffmpeg must not leave the drawing waiting on its pipe.
  const seconds = await Promise.race([drawFrames(), finished.then(() => new Promise<never>(() => {}))]);
  await tab.close();
  return seconds;
}

/** Writes the images, the reel with its cover, and the caption; returns what it drew. */
async function drawAll(slides: string[], scenes: Scene[], caption: string, outDir: string): Promise<string> {
  await mkdir(outDir, { recursive: true });
  await writeFile(path.join(outDir, "caption.txt"), caption, "utf8");
  const browser = await chromium.launch();
  try {
    const count = await drawPost(browser, slides, outDir);
    const seconds = await drawReel(browser, scenes, outDir);
    return `${count} slide(s), a ${seconds.toFixed(1)} s reel and caption.txt in ${outDir}`;
  } finally {
    await browser.close();
  }
}

export async function draw(post: WeekendPost, outDir: string) {
  // The posters come first, so that no page waits on a host while it is drawn (see posters.ts).
  const { pictures, missing } = await fetchPosters(posterUrls(post));
  const shown = withPosters(post, pictures);
  const drawn = await drawAll(postSlides(shown), reelScenes(shown), buildCaption(post), outDir);
  console.log(`${post.total} event(s) for ${post.range}, ${pictures.size} poster(s): ${drawn}`);
  if (missing.length > 0) {
    // ::warning:: shows on the run's summary page without failing it.
    console.log(`::warning::Drawn without ${missing.length} poster(s) that did not come: ${missing.join(", ")}`);
  }
}

export async function drawMatch(post: MatchPost, outDir: string) {
  const drawn = await drawAll(matchSlides(post), matchScenes(post), buildMatchCaption(post), outDir);
  console.log(`${post.home} – ${post.away}, ${post.date}: ${drawn}`);
}
