import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';

const execFileAsync = promisify(execFile);

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_CAPTURES_DIR = path.join(__dirname, 'public', 'captures');
const RAW_DIR = path.join(PUBLIC_CAPTURES_DIR, 'raw');

const BASE_URL = (process.env.PLANORA_URL || 'http://localhost:5173').replace(/\/$/, '');

const CREDENTIALS = {
  teacher: {
    email: process.env.PLANORA_TEACHER_EMAIL || '',
    password: process.env.PLANORA_TEACHER_PASSWORD || '',
    envHint: 'PLANORA_TEACHER_EMAIL / PLANORA_TEACHER_PASSWORD',
  },
  head: {
    email: process.env.PLANORA_HEAD_EMAIL || '',
    password: process.env.PLANORA_HEAD_PASSWORD || '',
    envHint: 'PLANORA_HEAD_EMAIL / PLANORA_HEAD_PASSWORD',
  },
  registrar: {
    email: process.env.PLANORA_REGISTRAR_EMAIL || '',
    password: process.env.PLANORA_REGISTRAR_PASSWORD || '',
    envHint: 'PLANORA_REGISTRAR_EMAIL / PLANORA_REGISTRAR_PASSWORD',
  },
};

const CURSOR_OVERLAY_SCRIPT = () => {
  window.addEventListener('DOMContentLoaded', () => {
    if (document.getElementById('planora-promo-cursor')) return;
    const dot = document.createElement('div');
    dot.id = 'planora-promo-cursor';
    Object.assign(dot.style, {
      position: 'fixed',
      left: '0px',
      top: '0px',
      width: '20px',
      height: '20px',
      borderRadius: '9999px',
      background: 'rgba(22, 101, 52, 0.22)',
      border: '2px solid #15803D',
      boxShadow: '0 2px 10px rgba(15, 23, 42, 0.25)',
      pointerEvents: 'none',
      zIndex: '2147483647',
      transform: 'translate(-50%, -50%) scale(1)',
      transition: 'transform 120ms ease, background 120ms ease',
      opacity: '0',
    });
    document.body.appendChild(dot);

    window.addEventListener(
      'mousemove',
      (e) => {
        dot.style.opacity = '1';
        dot.style.left = `${e.clientX}px`;
        dot.style.top = `${e.clientY}px`;
      },
      { passive: true },
    );
    window.addEventListener(
      'mousedown',
      () => {
        dot.style.transform = 'translate(-50%, -50%) scale(0.78)';
        dot.style.background = 'rgba(22, 101, 52, 0.42)';
      },
      { passive: true },
    );
    window.addEventListener(
      'mouseup',
      () => {
        dot.style.transform = 'translate(-50%, -50%) scale(1)';
        dot.style.background = 'rgba(22, 101, 52, 0.22)';
      },
      { passive: true },
    );
  });
};

async function checkServerReachable() {
  try {
    const res = await fetch(BASE_URL, { signal: AbortSignal.timeout(4000) });
    if (!res.ok && res.status >= 500) {
      throw new Error(`HTTP ${res.status}`);
    }
  } catch (err) {
    console.error(
      `[capture] Could not reach Planora at ${BASE_URL} (${err instanceof Error ? err.message : String(err)}).`,
    );
    console.error('[capture] Start the frontend & backend dev servers first, or set PLANORA_URL.');
    process.exit(1);
  }
}

async function waitForUiSettle(page, delayMs = 800) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts?.ready).catch(() => {});
  await page.waitForTimeout(delayMs);
}

async function login(context, { email, password }) {
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);

  const alertLocator = page.locator('[role="alert"]').first();
  await page.locator('button[type="submit"]').click();

  try {
    const outcome = await Promise.race([
      page
        .waitForURL((url) => !url.pathname.includes('/login'), {
          waitUntil: 'commit',
          timeout: 15000,
        })
        .then(() => 'navigated'),
      alertLocator
        .waitFor({ state: 'visible', timeout: 15000 })
        .then(() => 'error'),
    ]);

    if (outcome === 'error') {
      const msg = (await alertLocator.innerText().catch(() => '')).trim();
      throw new Error(`Login rejected for ${email}: ${msg || 'Unknown login error'}`);
    }
  } catch (err) {
    const visibleAlert = (await alertLocator.innerText().catch(() => '')).trim();
    if (visibleAlert && !(err instanceof Error && err.message.includes(visibleAlert))) {
      throw new Error(`Login failed for ${email}: ${visibleAlert} (url: ${page.url()})`);
    }
    throw err;
  }

  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await waitForUiSettle(page, 600);
  return page;
}

async function authenticateRole(browser, creds) {
  const authCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  try {
    const page = await login(authCtx, creds);
    const landedPath = new URL(page.url()).pathname.replace(/\/$/, '');
    const storageState = await authCtx.storageState();
    return { landedPath, storageState };
  } finally {
    await authCtx.close();
  }
}

async function smoothMove(page, x, y, steps = 26) {
  await page.mouse.move(x, y, { steps });
}

async function smoothClick(page, locator, pauseAfterMs = 600) {
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox();
  if (!box) return false;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  await smoothMove(page, cx, cy, 24);
  await page.waitForTimeout(160);
  await page.mouse.click(cx, cy);
  await page.waitForTimeout(pauseAfterMs);
  return true;
}

async function selectCustomOption(page, triggerSelector, optionIndex = 1) {
  const trigger = page.locator(triggerSelector).first();
  if ((await trigger.count()) === 0 || !(await trigger.isVisible())) return false;
  await smoothClick(page, trigger, 450);

  const listboxOptions = page.locator('[role="listbox"] [role="option"]');
  const count = await listboxOptions.count();
  if (count > 0) {
    const idx = Math.min(optionIndex, count - 1);
    await smoothClick(page, listboxOptions.nth(idx), 650);
    return true;
  }
  await page.keyboard.press('Escape');
  return false;
}

async function probeDurationSec(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'error',
      '-show_entries',
      'format=duration',
      '-of',
      'json',
      filePath,
    ]);
    const dur = Number(JSON.parse(stdout)?.format?.duration);
    return Number.isFinite(dur) ? dur : null;
  } catch {
    return null;
  }
}

async function finalizeVideo(rawPath, outFilename, trimStartSec) {
  const destPath = path.join(PUBLIC_CAPTURES_DIR, outFilename);
  const rawDur = await probeDurationSec(rawPath);
  const safeTrimSec =
    rawDur !== null
      ? Math.max(0, Math.min(trimStartSec, Math.max(0, rawDur - 3)))
      : Math.max(0, trimStartSec);

  let usedFfmpeg = false;
  if (safeTrimSec >= 0.35) {
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-ss',
        safeTrimSec.toFixed(2),
        '-i',
        rawPath,
        '-c:v',
        'libvpx',
        '-b:v',
        '6M',
        '-deadline',
        'good',
        '-cpu-used',
        '2',
        '-an',
        destPath,
      ]);
      const stat = await fs.stat(destPath).catch(() => null);
      if (stat && stat.size > 0) {
        usedFfmpeg = true;
        await fs.rm(rawPath, { force: true });
      }
    } catch (err) {
      console.warn(
        `[capture] ffmpeg trim failed for ${outFilename}, copying raw clip (${err instanceof Error ? err.message : String(err)})`,
      );
    }
  }

  if (!usedFfmpeg) {
    await fs.copyFile(rawPath, destPath);
    await fs.rm(rawPath, { force: true });
  }

  const finalStat = await fs.stat(destPath);
  console.log(
    `[capture] Saved public/captures/${outFilename} (${Math.round(finalStat.size / 1024)} KB)`,
  );
}

async function recordClip(browser, storageState, outFilename, runActions) {
  const ctx = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    storageState,
    recordVideo: {
      dir: RAW_DIR,
      size: { width: 1920, height: 1080 },
    },
  });
  await ctx.addInitScript(CURSOR_OVERLAY_SCRIPT);

  const page = await ctx.newPage();
  const recordStartMs = Date.now();
  const videoHandle = page.video();
  let trimStartSec = 0;

  try {
    trimStartSec = await runActions(page, recordStartMs);
  } finally {
    await ctx.close();
  }

  const rawPath = await videoHandle?.path();
  if (!rawPath) {
    throw new Error(`Playwright did not produce a video file for ${outFilename}`);
  }
  await finalizeVideo(rawPath, outFilename, trimStartSec);
}

async function main() {
  await checkServerReachable();
  await fs.mkdir(PUBLIC_CAPTURES_DIR, { recursive: true });
  await fs.mkdir(RAW_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });

  try {
    // 1. Teacher Preferences (Mon-Sat 7:00 AM - 8:00 PM availability & preferences)
    if (CREDENTIALS.teacher.email && CREDENTIALS.teacher.password) {
      const { landedPath, storageState } = await authenticateRole(browser, CREDENTIALS.teacher);
      await recordClip(browser, storageState, 'teacher-preferences.webm', async (page, startMs) => {
        await page.goto(`${BASE_URL}${landedPath}/preferences`, { waitUntil: 'domcontentloaded' });
        await waitForUiSettle(page, 900);
        const trimStartSec = (Date.now() - startMs) / 1000;

        await page.waitForTimeout(900);
        await smoothMove(page, 480, 380, 26);
        await page.waitForTimeout(700);
        await smoothMove(page, 620, 560, 28);
        await page.waitForTimeout(700);
        await page.mouse.wheel(0, 320);
        await page.waitForTimeout(900);
        await smoothMove(page, 1240, 420, 28);
        await page.waitForTimeout(1100);
        await page.mouse.wheel(0, -320);
        await page.waitForTimeout(900);
        return trimStartSec;
      });
    } else {
      console.log(`[capture] Skipping Teacher clip (${CREDENTIALS.teacher.envHint} not set).`);
    }

    // 2. Department Head Teaching Loads & Recommended Faculty Modal (read-only)
    if (CREDENTIALS.head.email && CREDENTIALS.head.password) {
      const { storageState } = await authenticateRole(browser, CREDENTIALS.head);
      await recordClip(browser, storageState, 'dept-head-loads.webm', async (page, startMs) => {
        await page.goto(`${BASE_URL}/department-head/assignments`, { waitUntil: 'domcontentloaded' });
        await waitForUiSettle(page, 900);
        const trimStartSec = (Date.now() - startMs) / 1000;

        await page.waitForTimeout(900);
        await smoothMove(page, 640, 460, 26);
        await page.waitForTimeout(600);

        const openBtn = page
          .locator('button:not([disabled])')
          .filter({ hasText: /Add Teaching Load|Assign/i })
          .first();
        if ((await openBtn.count()) > 0 && (await openBtn.isVisible())) {
          await smoothClick(page, openBtn, 700);
          await selectCustomOption(page, '#load-section', 1);
          await selectCustomOption(page, '#load-subject', 1);
          await page.waitForTimeout(650);

          const recommendedHeader = page.getByText('Recommended for this subject').first();
          if ((await recommendedHeader.count()) > 0) {
            await recommendedHeader.scrollIntoViewIfNeeded().catch(() => {});
            const firstRec = page
              .locator('div:has(> p:text-is("Recommended for this subject")) button')
              .first();
            if ((await firstRec.count()) > 0 && (await firstRec.isVisible())) {
              await smoothClick(page, firstRec, 1400);
            } else {
              await page.waitForTimeout(1400);
            }
          } else {
            await page.waitForTimeout(1200);
          }

          await page.keyboard.press('Escape');
          await page.waitForTimeout(700);
        }
        return trimStartSec;
      });
    } else {
      console.log(`[capture] Skipping Department Head clip (${CREDENTIALS.head.envHint} not set).`);
    }

    // 3 & 4. Registrar Schedule Management (CSP Solver) & Master Timetable (Mon-Sat 7:00 AM - 8:00 PM)
    if (CREDENTIALS.registrar.email && CREDENTIALS.registrar.password) {
      const { storageState } = await authenticateRole(browser, CREDENTIALS.registrar);

      await recordClip(browser, storageState, 'registrar-solver.webm', async (page, startMs) => {
        await page.goto(`${BASE_URL}/registrar/schedule-management`, { waitUntil: 'domcontentloaded' });
        await waitForUiSettle(page, 1000);
        const trimStartSec = (Date.now() - startMs) / 1000;

        await page.waitForTimeout(900);
        await smoothMove(page, 520, 320, 26);
        await page.waitForTimeout(800);

        const algTrigger = page.locator('#schedule-algorithm').first();
        if ((await algTrigger.count()) > 0 && (await algTrigger.isVisible())) {
          await selectCustomOption(page, '#schedule-algorithm', 1);
          await page.waitForTimeout(900);
          await selectCustomOption(page, '#schedule-algorithm', 2);
          await page.waitForTimeout(900);
          await selectCustomOption(page, '#schedule-algorithm', 0);
          await page.waitForTimeout(700);
        } else {
          await page.mouse.wheel(0, 260);
          await page.waitForTimeout(1400);
          await page.mouse.wheel(0, -260);
          await page.waitForTimeout(900);
        }
        return trimStartSec;
      });

      await recordClip(browser, storageState, 'registrar-timetable.webm', async (page, startMs) => {
        await page.goto(`${BASE_URL}/registrar/schedules`, { waitUntil: 'domcontentloaded' });
        await waitForUiSettle(page, 1100);
        const trimStartSec = (Date.now() - startMs) / 1000;

        await page.waitForTimeout(900);
        await smoothMove(page, 720, 300, 26);
        await page.waitForTimeout(600);

        const filterBtn = page.locator('button[aria-haspopup="listbox"]').first();
        if ((await filterBtn.count()) > 0 && (await filterBtn.isVisible())) {
          await smoothClick(page, filterBtn, 500);
          const options = page.locator('[role="listbox"] [role="option"]');
          if ((await options.count()) > 1) {
            await smoothClick(page, options.nth(1), 900);
          } else {
            await page.keyboard.press('Escape');
          }
        }

        await page.mouse.wheel(0, 180);
        await page.waitForTimeout(600);

        const classBlock = page
          .locator('button, [role="button"]')
          .filter({ hasText: /\d{1,2}:\d{2}|AM|PM/i })
          .first();
        if ((await classBlock.count()) > 0 && (await classBlock.isVisible())) {
          await smoothClick(page, classBlock, 1500);
          await page.keyboard.press('Escape');
          await page.waitForTimeout(700);
        } else {
          await smoothMove(page, 1100, 560, 30);
          await page.waitForTimeout(1400);
        }
        return trimStartSec;
      });
    } else {
      console.log(`[capture] Skipping Registrar clips (${CREDENTIALS.registrar.envHint} not set).`);
    }
  } finally {
    await browser.close();
    await fs.rm(RAW_DIR, { recursive: true, force: true }).catch(() => {});
  }

  const expectedClips = [
    'teacher-preferences.webm',
    'dept-head-loads.webm',
    'registrar-solver.webm',
    'registrar-timetable.webm',
  ];
  const entries = await fs.readdir(PUBLIC_CAPTURES_DIR).catch(() => []);
  const present = expectedClips.filter((name) => entries.includes(name));
  const missing = expectedClips.filter((name) => !entries.includes(name));
  console.log(`[capture] Ready clips in public/captures/: ${present.join(', ') || 'none'}`);
  if (missing.length > 0) {
    console.warn(`[capture] Missing clips: ${missing.join(', ')}`);
  }
}

main().catch((err) => {
  console.error('[capture] Failed:', err);
  process.exit(1);
});
