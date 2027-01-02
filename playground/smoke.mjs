// Checks the playground in a browser. It is not part of the CI: it needs a browser, which the project does not install.
//
//   npm run playground:smoke                  serves site/next on this machine and checks it
//   npm run playground:smoke -- <url>         checks a page that is already published, such as the site of the Pages
//   npm run playground:smoke -- --screens <folder>   also takes pictures (default folder: temp-screens)
//
// Build first: `npm run build && npm run playground:build -- site/next`.
//
// Playwright is not a dependency of the package (D25, S58): the script uses the one the machine has. If there is
// none, it says so and stops, and the check by eye is left to a person.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

function loadPlaywright() {
  const attempts = [
    () => createRequire(import.meta.url)('playwright'),
    () => createRequire(join(execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim(), 'x'))('playwright'),
  ];
  for (const attempt of attempts) {
    try {
      return attempt();
    } catch {
      // Try the next place.
    }
  }
  console.error('Playwright was not found on this machine, so the playground was not checked in a browser. Install it outside this project (it is not a dependency), or check the page by eye.');
  process.exit(2);
}

const args = process.argv.slice(2);
const screensAt = args.includes('--screens') ? args[args.indexOf('--screens') + 1] : null;
const urlArgument = args.find((arg, index) => !arg.startsWith('--') && args[index - 1] !== '--screens');

const { chromium } = loadPlaywright();

/** Starts `playground/serve.mjs` on a free port. It gives the address and a function that stops it. */
async function serveLocally() {
  const folder = join(root, 'site', 'next');
  if (!existsSync(join(folder, 'index.html'))) {
    console.error('site/next is missing: run `npm run build && npm run playground:build -- site/next` first.');
    process.exit(2);
  }
  const port = await new Promise((done) => {
    const probe = createServer();
    probe.listen(0, () => {
      const { port: found } = probe.address();
      probe.close(() => done(found));
    });
  });
  const child = spawn(process.execPath, [join(root, 'playground', 'serve.mjs'), folder, String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((done, fail) => {
    child.stdout.on('data', (chunk) => String(chunk).includes('Serving') && done());
    child.on('exit', (code) => fail(new Error(`the server stopped with code ${code}`)));
  });
  return { url: `http://localhost:${port}/`, stop: () => child.kill() };
}

async function launch() {
  try {
    return await chromium.launch();
  } catch {
    return chromium.launch({ executablePath: '/opt/pw-browsers/chromium/chrome-linux/chrome' });
  }
}

const results = [];
async function step(name, run) {
  try {
    await run();
    results.push({ name, ok: true });
    console.log(`ok    ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL  ${name}\n      ${String(error.message ?? error).split('\n')[0]}`);
  }
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

const server = urlArgument ? null : await serveLocally();
const base = urlArgument ?? server.url;
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: screensAt ? 2 : 1 });
try {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin });
} catch {
  // Without the permission the script reads `location.href` instead.
}

const dialogs = [];
const newPage = async (url = base) => {
  const page = await context.newPage();
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  page.on('pageerror', (error) => dialogs.push(`page error: ${error.message}`));
  await page.goto(url);
  await rolled(page);
  return page;
};

/** Waits until a roll is done: the Roll button works again and the summary has something. */
async function rolled(page) {
  await page.waitForFunction(() => !document.getElementById('result').hasAttribute('aria-busy') && document.getElementById('summary').textContent.trim() !== '', null, { timeout: 8000 });
}
const summaryText = (page) => page.locator('#summary').innerText();
const seedShown = (page) => page.locator('#meta code').first().innerText();

async function roll(page, formula, { seed = '', notation = 'roll20' } = {}) {
  await page.fill('#formula', formula);
  await page.selectOption('#notation', notation);
  await page.fill('#seed', seed);
  await page.click('#roll');
  await page.waitForTimeout(50);
  await rolled(page);
}

const page = await newPage();

await step('the first screen already has a result', async () => {
  expect((await summaryText(page)).includes('4d6kh3'), `got: ${await summaryText(page)}`);
});

await step('opening the page leaves its address as it is', async () => {
  expect(!page.url().includes('#'), `the address became ${page.url()}`);
});

await step('4d6kh3 with the fixed seed 42 gives the known text', async () => {
  await roll(page, '4d6kh3', { seed: '42' });
  expect((await summaryText(page)).includes('4d6kh3 = [1, 3, 5, 1d] = 9'), await summaryText(page));
  // A roll by hand writes the link in the address.
  expect(page.url().includes('#v=1&'), `the address has no link: ${page.url()}`);
});

await step('the name in the header goes back to the page with nothing after the address', async () => {
  await page.click('h1 a');
  await rolled(page);
  expect(!page.url().includes('#'), `the address became ${page.url()}`);
  expect((await summaryText(page)).includes('4d6kh3'), await summaryText(page));
});

await step('the copied link, opened in a new tab, gives the same text', async () => {
  const text = await summaryText(page);
  await page.click('#copy-link');
  await page.waitForTimeout(100);
  let link = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (!link.includes('#')) link = page.url();
  const other = await newPage(link);
  expect((await summaryText(other)) === text, `${await summaryText(other)} is not ${text}`);
  await other.close();
});

await step('two rolls without a fixed seed show different seeds', async () => {
  await roll(page, '4d6kh3');
  const first = await seedShown(page);
  await page.click('#roll');
  await page.waitForTimeout(50);
  await rolled(page);
  const second = await seedShown(page);
  expect(first !== second, `both were ${first}`);
});

await step('Pin puts the seed in the field, and the next roll repeats', async () => {
  await roll(page, '10d100');
  const before = await summaryText(page);
  await page.click('#meta button');
  expect((await page.inputValue('#seed')) === (await seedShown(page)), 'the seed was not pinned');
  await page.click('#roll');
  await page.waitForTimeout(50);
  await rolled(page);
  expect((await summaryText(page)) === before, 'the roll did not repeat');
});

await step('each example rolls without an error, and together they cover every notation of the page', async () => {
  const labels = await page.locator('button.example').allInnerTexts();
  expect(labels.length >= 12, `only ${labels.length} examples`);
  const used = new Set();
  for (const label of labels) {
    await page.locator('button.example', { hasText: new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`) }).click();
    await page.waitForTimeout(50);
    await rolled(page);
    expect((await page.locator('#summary .error').count()) === 0, `the example "${label}" gave an error: ${await summaryText(page)}`);
    used.add(await page.inputValue('#notation'));
    expect((await page.locator('#example-note a').count()) === 1, `no link "about this" for "${label}"`);
  }
  expect(['auto', 'roll20', 'obsidiandiceroller', 'rpgdiceroller', 'basic', 'fvtt', 'avrae', 'rollem', 'narrative'].every((value) => used.has(value)), `only ${[...used].join(', ')}`);
});

await step('1dS in Roll20 offers "Try with Dice Roller (Obsidian)", and the button rolls', async () => {
  await roll(page, '1dS', { notation: 'roll20' });
  const tryButton = page.getByRole('button', { name: 'Try with Dice Roller (Obsidian)' });
  expect((await tryButton.count()) > 0, 'no button');
  await tryButton.first().click();
  await page.waitForTimeout(50);
  await rolled(page);
  expect((await page.inputValue('#notation')) === 'obsidiandiceroller' && (await page.locator('#summary .error').count()) === 0, await summaryText(page));
});

await step('the reading line shows the formula after a pause, and an error with a mark', async () => {
  await page.selectOption('#notation', 'roll20');
  await page.fill('#formula', '1d6+');
  await page.waitForSelector('#reading .error', { timeout: 2000 });
  await page.fill('#formula', '2d6+3 and some words');
  await page.waitForSelector('#reading .reading .rest', { timeout: 2000 });
  expect((await page.locator('#reading .rest').innerText()).includes('and some words'), 'the text after the formula is not shown');
});

await step('a name, a table and an option work, and the tree opens a saved formula and a cell', async () => {
  await page.click('#names-section > summary');
  await page.fill('#names', 'attack = 1d20+5\nbad line');
  expect((await page.locator('#names-errors li').count()) === 1, 'the line error is missing');
  expect((await page.locator('#names-errors').innerText()).includes('line 2'), 'the line number is missing');
  await page.fill('#names', 'attack = 1d20+5');
  await page.click('#tables-section > summary');
  await page.fill('#tables', 'Loot\n1d6+1');
  await roll(page, 'attack+[[Loot]]');
  expect((await page.locator('#summary .error').count()) === 0, await summaryText(page));
  await page.click('#trace-section > summary');
  await page.click('#trace-body button:has-text("Expand all")');
  const kinds = await page.locator('#trace-body .kind').allInnerTexts();
  expect(kinds.includes('name') && kinds.includes('table'), `kinds: ${kinds.join(', ')}`);
  // The dice inside the saved formula and inside the cell are in the tree.
  expect(kinds.filter((kind) => kind === 'dice').length >= 2, `kinds: ${kinds.join(', ')}`);
  await page.click('#options-section > summary');
  await page.check('#opt-average');
  await roll(page, '1d6', {});
  expect((await summaryText(page)).includes('3.5'), await summaryText(page));
  await page.uncheck('#opt-average');
  await page.fill('#names', '');
  await page.fill('#tables', '');
});

await step('the layers: Dice, Code and Raw show what was rolled', async () => {
  await roll(page, '4d6kh3', { seed: '42' });
  await page.click('#dice-section > summary');
  await page.locator('#dice-body tbody tr').first().waitFor({ timeout: 2000 });
  expect((await page.locator('#dice-body tbody tr').count()) === 4, 'the dice table does not have 4 rows');
  await page.click('#code-section > summary');
  await page.locator('#code-body pre').waitFor({ timeout: 2000 });
  expect((await page.locator('#code-body pre').innerText()).includes('random.seeded(42, "xoshiro128**")'), 'the code is wrong');
  await page.click('#raw-section > summary');
  await page.locator('#raw-body pre').first().waitFor({ timeout: 2000 });
  expect((await page.locator('#raw-body pre').count()) === 4, 'Raw does not have 4 blocks');
  await page.click('#history-section > summary');
  expect((await page.locator('#history li').count()) >= 5, 'the history is empty');
  expect((await page.locator('#history li').count()) <= 10, 'the history has more than 10 rolls');
});

await step('editing a roll: the die of the explosion becomes the new d6, and the link gives the same roll', async () => {
  await roll(page, '3d6!+5', { seed: '3' });
  await page.click('#edit-roll');
  const text = (index) => page.getByRole('textbox', { name: `Text of part ${index}` });
  await text(1).fill('3d6');
  await page.getByRole('button', { name: 'Insert a part at the end' }).click();
  await text(3).fill('1d6');
  await page.locator('.chip.new').waitFor({ timeout: 2000 });
  await page.selectOption('#edit-redistribute', 'removed');
  await page.locator('.chip.moved').waitFor({ timeout: 2000 });
  await text(3).press('Enter');
  await page.waitForFunction(() => document.getElementById('summary').textContent.includes('3d6+5+1d6 = [3, 5, 6]+5+[2] = 21'), null, { timeout: 5000 });
  const other = await newPage(page.url());
  expect((await summaryText(other)) === (await summaryText(page)), await summaryText(other));
  await other.close();
});

await step('editing a roll: a part goes before another one', async () => {
  await roll(page, '3d6+1d8', { seed: '3' });
  await page.getByRole('button', { name: 'Insert a part before part 2' }).click();
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.getElementById('summary').textContent.includes('3d6+10+1d8 = [3, 5, 6]+10+[3] = 27'), null, { timeout: 5000 });
  await page.getByRole('button', { name: 'Move part 3 up' }).click();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Apply' }).click();
  await page.waitForFunction(() => document.getElementById('summary').textContent.includes('1d8+3d6+10 = [3]+[3, 5, 6]+10 = 27'), null, { timeout: 5000 });
});

await step('editing a roll: a die that is pressed leaves and can come back, and a mistake marks its part', async () => {
  await roll(page, '3d6', { seed: '3' });
  await page.locator('button.chip').nth(1).click();
  await page.locator('.chip.new').waitFor({ timeout: 2000 });
  await page.locator('button.chip.discarded').click();
  await page.waitForFunction(() => document.querySelectorAll('button.chip.kept').length === 3, null, { timeout: 2000 });
  await page.getByRole('textbox', { name: 'Text of part 1' }).fill('3d');
  await page.locator('.part input[aria-invalid="true"]').waitFor({ timeout: 2000 });
});

await step('a link with names does not roll by itself', async () => {
  const names = Buffer.from('a = 3').toString('base64url');
  const formula = Buffer.from('a+1').toString('base64url');
  const other = await context.newPage();
  await other.goto(`${base}#v=1&f=${formula}&s=1&names=${names}`);
  await other.waitForTimeout(500);
  expect((await other.locator('#summary').innerText()).trim() === '', 'it rolled');
  expect((await other.locator('#notices').innerText()).includes('Press Roll'), 'no notice');
  await other.click('#roll');
  await other.waitForFunction(() => document.getElementById('summary').textContent.includes('a+1 = 3+1 = 4'), null, { timeout: 5000 });
  await other.close();
});

await step('a link that waits takes the old result away, and an example rolls its own dice', async () => {
  const other = await newPage();
  const of = (text) => Buffer.from(text).toString('base64url');
  await other.evaluate((hash) => (location.hash = hash), `v=1&f=${of('a+1')}&d=0.1&names=${of('a = 3')}`);
  await other.waitForFunction(() => document.getElementById('summary').textContent.trim() === '', null, { timeout: 2000 });
  expect(await other.locator('#actions').isHidden(), 'the buttons of the old roll are still there');
  await other.locator('button.example').first().click();
  await other.waitForFunction(() => document.getElementById('summary').textContent.trim() !== '', null, { timeout: 5000 });
  expect((await other.locator('#summary .error').count()) === 0, await summaryText(other));
  expect((await other.locator('#notices').innerText()).trim() === '', 'the notice of the link is still there');
  // The names are of the person (here, of the link), and this example has none.
  expect((await other.inputValue('#names')) === 'a = 3', 'the names are gone');
  await other.close();
});

await step('the focus stays on Roll after a roll, and goes to it after Pin', async () => {
  await page.fill('#seed', '');
  await page.focus('#roll');
  await page.keyboard.press('Space');
  await page.waitForTimeout(50);
  await rolled(page);
  const focused = () => page.evaluate(() => document.activeElement?.id);
  expect((await focused()) === 'roll', `after Roll: ${await focused()}`);
  await page.click('#meta button');
  expect((await focused()) === 'roll', `after Pin: ${await focused()}`);
  await page.fill('#seed', '');
});

await step('on a phone, the result is on the screen after Roll', async () => {
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 375, height: 812 });
  await phone.goto(base);
  await rolled(phone);
  await phone.click('#roll');
  await phone.waitForTimeout(100);
  await rolled(phone);
  const top = await phone.evaluate(() => document.getElementById('summary').getBoundingClientRect().bottom);
  expect(top > 0 && top <= 812, `the summary ends at ${top}`);
  await phone.close();
});

await step('on a phone screen the page does not scroll sideways', async () => {
  const phone = await context.newPage();
  await phone.setViewportSize({ width: 390, height: 800 });
  await phone.goto(base);
  await rolled(phone);
  for (const id of ['edit', 'dice', 'trace', 'code', 'raw', 'names', 'tables', 'options', 'history']) await phone.click(`#${id}-section > summary`);
  await phone.fill('#formula', '20d6!kh10+[[2d4]]');
  await phone.click('#roll');
  await phone.waitForTimeout(100);
  await rolled(phone);
  const width = await phone.evaluate(() => document.documentElement.scrollWidth);
  expect(width <= 390, `scrollWidth is ${width}`);
  await phone.close();
});

await step('Tab goes from the formula to Roll', async () => {
  await page.focus('#formula');
  await page.keyboard.press('Tab');
  expect((await page.evaluate(() => document.activeElement?.id)) === 'roll', 'the focus is not on Roll');
});

await step('a formula that is HTML is shown as text and creates nothing (S60)', async () => {
  const formula = '<img src=x onerror=alert(1)>';
  const other = await context.newPage();
  other.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await other.goto(`${base}#v=1&f=${Buffer.from(formula).toString('base64url')}&s=1`);
  await rolled(other);
  await other.waitForTimeout(300);
  expect((await other.locator('img').count()) === 0, 'an img was created');
  expect((await other.locator('body').innerText()).includes(formula), 'the text is not shown');
  expect((await other.inputValue('#formula')) === formula, 'the field does not hold the text');
  await other.close();
});

await step('no alert and no error in the page', async () => {
  expect(dialogs.length === 0, dialogs.join('; '));
});

if (screensAt) {
  const folder = resolve(screensAt);
  mkdirSync(folder, { recursive: true });
  for (const scheme of ['light', 'dark']) {
    for (const [name, width, height] of [['desktop', 1280, 900], ['phone', 390, 844]]) {
      const shot = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: scheme });
      const view = await shot.newPage();
      await view.goto(`${base}#v=1&f=${Buffer.from('4d6kh3').toString('base64url')}&s=42`);
      await rolled(view);
      await view.screenshot({ path: join(folder, `playground-${scheme}-${name}.png`), fullPage: true });
      for (const id of ['edit', 'dice', 'trace', 'code', 'raw', 'options']) await view.click(`#${id}-section > summary`);
      await view.waitForTimeout(150);
      await view.screenshot({ path: join(folder, `playground-${scheme}-${name}-open.png`), fullPage: true });
      await shot.close();
    }
  }
  console.log(`pictures: ${folder}`);
}

await browser.close();
server?.stop();
const failed = results.filter((result) => !result.ok);
console.log(`${results.length - failed.length} of ${results.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);
