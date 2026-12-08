import { test, expect, launch } from './fixtures.js';

// Overworld UI layout: the choice prompt (YES/NO) against the textbox, across the UI scale option and window sizes.

/** Open a YES/NO prompt through a script, as the game does, and wait for it. */
async function openYesNo(page) {
  await page.evaluate(async () => {
    const { default: ScriptRunner } = await import('/src/scriptrunner/index.js');
    const g = window.__sw.game;
    const s = g.scene.getScene(g.registry.get('map'));
    new ScriptRunner(s, [{ cmd: 'yes_no', text: 'Would you like to save the game?', yes: [], no: [] }]).run();
  });
  await expect.poll(() => page.evaluate(() => !!window.__sw.game.scene.getScene('OverworldUI')._activeChoicePrompt),
    { timeout: 15_000 }).toBe(true);
}

/** The prompt's and the textbox's screen rectangles, the screen size and the UI scale. */
const layout = page => page.evaluate(() => {
  const ui = window.__sw.game.scene.getScene('OverworldUI');
  const tb = ui.textbox;
  return {
    prompt: ui._activeChoicePrompt.getBounds(),
    box: { x: tb._bx, y: tb._by, width: tb._boxW, height: tb._boxH },
    screen: { width: ui.scale.width, height: ui.scale.height },
    scale: window.__sw.store.state.game.uiScale,
  };
});

/** Change the UI scale the way Options → UI Scale does. */
const setUiScale = (page, v) => page.evaluate((v) => {
  window.__sw.store.commit('game/SET_UI_SCALE', v);
  window.__sw.game.events.emit('ui-scale-change', v);
}, v);

/** Above the textbox, flush with its right edge, a scaled gap between, all on screen. */
function expectAboveTextboxRight({ prompt, box, screen, scale }) {
  const k = 2 * scale;
  expect(Math.abs(prompt.x + prompt.width - (box.x + box.width))).toBeLessThanOrEqual(1);
  expect(Math.abs(box.y - (prompt.y + prompt.height) - 3 * k)).toBeLessThanOrEqual(1);
  expect(prompt.x).toBeGreaterThanOrEqual(0);
  expect(prompt.y).toBeGreaterThanOrEqual(0);
  expect(prompt.x + prompt.width).toBeLessThanOrEqual(screen.width);
}

test('choice prompt: sits above the right end of the textbox at every UI scale, and follows a change while open', async ({ page, errors }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await launch(page, 'scene:KantoWorld');
  await setUiScale(page, 1);
  await openYesNo(page);

  const at1 = await layout(page);
  expect(at1.box.x + at1.box.width, 'the textbox is narrower than this screen').toBeLessThan(at1.screen.width - 100);
  expectAboveTextboxRight(at1);

  // The prompt grows with the scale, and stays put against the textbox while it is open.
  for (const s of [0.8, 1.5]) {
    await setUiScale(page, s);
    const l = await layout(page);
    expectAboveTextboxRight(l);
    expect(l.prompt.width / at1.prompt.width).toBeCloseTo(s, 1);
  }

  // A window resize while it is open.
  await page.setViewportSize({ width: 1100, height: 800 });
  await expect.poll(async () => (await layout(page)).screen.width).toBe(1100);
  expectAboveTextboxRight(await layout(page));
});

/**
 * The prompt as a character grid from a screenshot: `F` its white fill, `D` dark (text and the cursor, not their
 * light shadows), `.` anything else.
 */
async function promptGrid(page) {
  const { prompt } = await layout(page);
  const canvas = await page.locator('canvas').first().boundingBox();
  const clip = { x: canvas.x + prompt.x, y: canvas.y + prompt.y, width: prompt.width, height: prompt.height };
  const png = (await page.screenshot({ clip })).toString('base64');
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width; c.height = img.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const { data, width, height } = ctx.getImageData(0, 0, c.width, c.height);
    const rows = [];
    for (let y = 0; y < height; y++) {
      let row = '';
      for (let x = 0; x < width; x++) {
        const [r, g, b] = data.slice((y * width + x) * 4, (y * width + x) * 4 + 3);
        row += r === 248 && g === 248 && b === 248 ? 'F' : r + g + b < 300 ? 'D' : '.';
      }
      rows.push(row);
    }
    return rows;
  }, png);
}

/**
 * px of white fill above the first row's text and below the last row's. The middle 70 % of the width is scanned,
 * clear of the frame's rounded corners and the cursor.
 */
function fillGaps(grid) {
  const from = Math.floor(grid[0].length * 0.15);
  const to = Math.ceil(grid[0].length * 0.85);
  const mid = grid.map(r => r.slice(from, to));
  const fillRows = mid.flatMap((r, y) => (r.includes('F') ? [y] : []));
  const top = fillRows[0];
  const bottom = fillRows[fillRows.length - 1];
  const inkRows = mid.flatMap((r, y) => (y >= top && y <= bottom && /[^F]/.test(r) ? [y] : []));
  return { above: inkRows[0] - top, below: bottom - inkRows[inkRows.length - 1] };
}

/**
 * Vertical centres of the cursor and of the label beside it, in screen px: the first two runs of dark columns
 * inside the fill (the cursor, then the label), each over the rows of the cursor's line of text.
 */
function cursorAndLabelCentres(grid) {
  const fillCols = [...grid[0]].map((_, x) => grid.some(r => r[x] === 'F'));
  const left = fillCols.indexOf(true);
  const right = fillCols.lastIndexOf(true);
  const darkIn = (x, y0, y1) => grid.slice(y0, y1 + 1).some(r => r[x] === 'D');
  const runs = [];
  for (let x = left; x <= right; x++) {
    if (!darkIn(x, 0, grid.length - 1)) continue;
    const last = runs[runs.length - 1];
    if (last && x - last[1] <= 3) last[1] = x;
    else runs.push([x, x]);
  }
  const darkRow = ([x0, x1], y) => grid[y].slice(x0, x1 + 1).includes('D');
  const cursorRows = grid.flatMap((_, y) => (darkRow(runs[0], y) ? [y] : []));
  let top = cursorRows[0];
  let bottom = cursorRows[cursorRows.length - 1];
  const cursor = (top + bottom) / 2;
  // The label's line: grow from the cursor's rows to the blank rows around it.
  while (top > 0 && darkRow(runs[1], top - 1)) top--;
  while (bottom < grid.length - 1 && darkRow(runs[1], bottom + 1)) bottom++;
  const labelRows = grid.flatMap((_, y) => (y >= top && y <= bottom && darkRow(runs[1], y) ? [y] : []));
  return { cursor, label: (labelRows[0] + labelRows[labelRows.length - 1]) / 2 };
}

test('choice prompt: as much space below the text as above it, and the cursor centred on its label, at every UI scale', async ({ page, errors }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await launch(page, 'scene:KantoWorld');
  await openYesNo(page);
  for (const s of [1, 1.5]) {
    await setUiScale(page, s);
    await page.waitForTimeout(200); // a frame drawn at the new size
    const grid = await promptGrid(page);
    const { above, below } = fillGaps(grid);
    expect(above, `scale ${s}`).toBeGreaterThan(0);
    // Within one logical px (2 × scale screen px).
    expect(Math.abs(above - below), `scale ${s}: ${above} px above, ${below} px below`).toBeLessThanOrEqual(2 * s);
    // The cursor is centred on its label, within one logical px.
    const { cursor, label } = cursorAndLabelCentres(grid);
    expect(Math.abs(cursor - label), `scale ${s}: cursor centre ${cursor}, label centre ${label}`).toBeLessThanOrEqual(2 * s);
  }
});

test('choice prompt: stays on screen at the largest UI scale on a small window', async ({ page, errors }) => {
  await page.setViewportSize({ width: 480, height: 360 });
  await launch(page, 'scene:KantoWorld');
  await setUiScale(page, 1.5);
  await openYesNo(page);
  const { prompt, screen } = await layout(page);
  expect(prompt.x).toBeGreaterThanOrEqual(0);
  expect(prompt.y).toBeGreaterThanOrEqual(0);
  expect(prompt.x + prompt.width).toBeLessThanOrEqual(screen.width);
});
