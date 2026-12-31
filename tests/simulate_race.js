'use strict';

/**
 * Automated SuuntoPlus Runtime Simulator & Verification Harness
 * for UTCM 2027 WH40 Sports App (Original Suunto Vertical)
 *
 * Run with: node tests/simulate_race.js
 */

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const manifestPath = path.join(ROOT, 'manifest.json');
const dataPath = path.join(ROOT, 'data.json');
const mainPath = path.join(ROOT, 'main.js');

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const dataJson = JSON.parse(fs.readFileSync(dataPath, 'utf8'));
const mainCode = fs.readFileSync(mainPath, 'utf8');

// ---------------------------------------------------------------------------
// 1. Static SuuntoPlus / Duktape ES5 Contract Checks
// ---------------------------------------------------------------------------
console.log('1) Checking manifest.json, data.json, templates, and ES5 rules...');

assert.strictEqual(manifest.type, 'feature', 'manifest.type must be "feature"');
assert.strictEqual(manifest.usage, 'workout', 'manifest.usage must be "workout"');
assert.ok(manifest.description.length <= 22, 'manifest.description should be <= 22 chars');
assert.ok(Array.isArray(manifest.template) && manifest.template.length === 2, 'Expected 2 templates');

for (const tpl of manifest.template) {
  const tplPath = path.join(ROOT, tpl.name);
  assert.ok(fs.existsSync(tplPath), `Missing template file: ${tpl.name}`);
  const html = fs.readFileSync(tplPath, 'utf8');
  assert.ok(html.includes('<uiView>') && html.includes('</uiView>'), `${tpl.name} must have <uiView> root`);
}

// Check strict ES5 / SuuntoPlus rules on main.js (strip comments first)
const stripped = mainCode
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/\/\/[^\n]*/g, '');

assert.ok(!/\b(let|const)\s+/.test(stripped), 'main.js must not use ES6 let/const');
assert.ok(!/=>/.test(stripped), 'main.js must not use arrow functions');
assert.ok(!/`/.test(stripped), 'main.js must not use template literals');

// Only official SuuntoPlus lifecycle callbacks may use top-level `function name(...)`
const allowedCallbacks = new Set([
  'onLoad',
  'onExerciseStart',
  'onExercisePause',
  'onExerciseEnd',
  'evaluate',
  'onEvent',
  'getUserInterface',
  'getSummaryOutputs'
]);
const fnDecls = [...stripped.matchAll(/(?:^|\n)function\s+([A-Za-z0-9_$]+)\s*\(/g)].map(m => m[1]);
for (const fn of fnDecls) {
  assert.ok(allowedCallbacks.has(fn), `Unexpected top-level function declaration: ${fn} (use var ${fn} = function(...) instead)`);
}
console.log(`   OK — ${fnDecls.length} lifecycle callbacks verified, strict ES5 clean.`);

// ---------------------------------------------------------------------------
// Helper: Create an isolated SuuntoPlus watch runtime sandbox
// ---------------------------------------------------------------------------
function createWatchSandbox(initialSettings) {
  const uiText = {};
  const uiStyle = {};
  const indications = [];
  const templateSwitches = [];
  let currentView = 't';

  const storageData = {
    appSettings: initialSettings !== undefined ? initialSettings : dataJson.appSettings
  };

  const sandbox = {
    Math,
    parseInt,
    parseFloat,
    isNaN,
    setText(sel, val) {
      uiText[sel] = String(val);
    },
    setStyle(sel, prop, val) {
      if (!uiStyle[sel]) uiStyle[sel] = {};
      uiStyle[sel][prop] = val;
    },
    playIndication(name) {
      indications.push({ name, view: currentView });
    },
    unload(target) {
      if (target === '_cm') {
        const ui = sandbox.getUserInterface();
        currentView = ui.template;
        templateSwitches.push(currentView);
      }
    },
    localStorage: {
      getObject(key) {
        return Object.prototype.hasOwnProperty.call(storageData, key) ? storageData[key] : null;
      },
      setObject(key, val) {
        storageData[key] = val;
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(mainCode, sandbox, { filename: 'main.js' });

  const input = { Distance: 0, Duration: 0 };
  const output = {};
  sandbox.onLoad(input, output);
  currentView = sandbox.getUserInterface().template;

  return {
    sandbox,
    input,
    output,
    uiText,
    uiStyle,
    indications,
    templateSwitches,
    getView: () => currentView,
    start() {
      sandbox.onExerciseStart(input, output);
    },
    pause() {
      sandbox.onExercisePause(input, output);
    },
    end() {
      sandbox.onExerciseEnd(input, output);
    },
    tick(distM, durationSec) {
      input.Distance = distM;
      input.Duration = durationSec;
      sandbox.evaluate(input, output);
    },
    event(id) {
      sandbox.onEvent(input, output, id);
    }
  };
}

// ---------------------------------------------------------------------------
// 2. Scenario A: Exact PLAN (5:44:09) full race simulation
// ---------------------------------------------------------------------------
console.log('2) Simulating full 40.7 km race on PLAN (5:44:09)...');
{
  const w = createWatchSandbox({ targetMode: 0 });
  // 5 seconds in start menu before race start
  for (let i = 0; i < 5; i++) w.tick(0, 0);
  assert.strictEqual(w.uiText['#modeLbl'], 'PLAN 5:44');
  assert.strictEqual(w.uiText['#cpLine'], 'SP01  10.9 km');
  assert.strictEqual(w.uiText['#deltaVal'], '00:00');
  assert.strictEqual(w.uiText['#etaLine'], 'ETA 5:44 (08:44)');
  assert.strictEqual(w.uiText['#cueLine'], 'SAVE LEGS');
  assert.strictEqual(w.uiText['#fuelLine'], 'FUEL 25m');

  w.start();

  const planLegs = [
    { startM: 0,     endM: 10900, startS: 0,     endS: 4920,  id: 'SP01',   cue: 'SAVE LEGS' },
    { startM: 10900, endM: 18400, startS: 4920,  endS: 9748,  id: 'SP20',   cue: 'THE WALL' },
    { startM: 18400, endM: 24600, startS: 9748,  endS: 13451, id: 'SP21',   cue: 'SUNRISE' },
    { startM: 24600, endM: 29000, startS: 13451, endS: 15522, id: 'SP22',   cue: 'QUADS' },
    { startM: 29000, endM: 35600, startS: 15522, endS: 18370, id: 'SP19',   cue: 'KEEP EATING' },
    { startM: 35600, endM: 40700, startS: 18370, endS: 20649, id: 'FINISH', cue: 'HOME' }
  ];

  const cuesSeen = new Set();
  for (const leg of planLegs) {
    for (let t = leg.startS + 1; t <= leg.endS; t++) {
      const frac = (t - leg.startS) / (leg.endS - leg.startS);
      const d = leg.startM + frac * (leg.endM - leg.startM);
      w.tick(d, t);
      if (w.getView() === 't' && w.uiText['#cueLine']) {
        cuesSeen.add(w.uiText['#cueLine']);
      }
    }
  }

  // Verify all 6 phase cues appeared
  for (const leg of planLegs) {
    assert.ok(cuesSeen.has(leg.cue), `Expected phase cue "${leg.cue}" to appear`);
  }
  // 20649 s / 1500 s = 13.76 -> 13 fuel alerts (25m through 325m)
  assert.strictEqual(w.output.fuelAlerts, 13, `Expected 13 fuel alerts on PLAN, got ${w.output.fuelAlerts}`);
  // 6 checkpoint arrival confirms
  const confirmCount = w.indications.filter(x => x.name === 'Confirm').length;
  const intervalCount = w.indications.filter(x => x.name === 'Interval').length;
  assert.strictEqual(confirmCount, 6, `Expected 6 Confirm checkpoint indications, got ${confirmCount}`);
  assert.strictEqual(intervalCount, 13, `Expected 13 Interval fuel indications, got ${intervalCount}`);
  assert.strictEqual(Math.abs(w.output.deltaSec) <= 2, true, `Expected near-zero final delta, got ${w.output.deltaSec}`);

  w.end();
  const summary = w.sandbox.getSummaryOutputs(w.input, w.output);
  assert.strictEqual(summary.length, 2);
  assert.strictEqual(summary[1].value, 13);
  console.log('   OK — All 6 CPs, 6 cues, 13 fuel alerts (25m), and summary outputs verified.');
}

// ---------------------------------------------------------------------------
// 3. Scenario B: On-watch toggle to FAST (5:15:00) + terrain-aware ETA test
// ---------------------------------------------------------------------------
console.log('3) Simulating on-watch toggle to FAST (5:15:00) & terrain-aware ETA...');
{
  const w = createWatchSandbox({ targetMode: 0 });
  w.tick(0, 0);
  w.tick(0, 0);
  assert.strictEqual(w.uiText['#modeLbl'], 'PLAN 5:44');

  // Long-press bottom button toggles PLAN -> FAST
  w.event(2);
  assert.strictEqual(w.output.targetMode, 1);
  assert.strictEqual(w.uiText['#modeLbl'], 'FAST 5:15');

  w.start();

  // Run 5% faster than FAST target to SP01 (10.9 km): target is 4484 s -> 4220 s (~4:24 ahead)
  w.tick(10800, 4220);
  // Jumping past 25m triggers FUEL NOW! banner first
  assert.strictEqual(w.getView(), 'p', 'Passing fuel interval should show FUEL NOW! popup');
  w.event(1); // dismiss fuel popup back to main screen
  w.tick(10800, 4221);
  assert.strictEqual(w.getView(), 't');
  assert.strictEqual(w.uiText['#cpLine'], 'SP01  0.1 km');
  assert.ok(w.output.deltaSec < -200, `Expected >200s ahead, got ${w.output.deltaSec}`);
  assert.strictEqual(w.uiStyle['#deltaVal'].color, '#00FF00', 'Ahead delta must be green');
  // Terrain-aware ETA: ~0.95 * 18900 = ~17955 s (~4:59, clock 07:59)
  assert.ok(w.output.etaElapsedSec > 17700 && w.output.etaElapsedSec < 18200,
    `Expected terrain-aware ETA near 17955s (4:59), got ${w.output.etaElapsedSec}s`);
  assert.strictEqual(w.uiText['#etaLine'], 'ETA 4:59 (07:59)');

  // Cross SP01 arrival buffer (10850 m) -> triggers SP01 REACHED popup
  w.tick(10860, 4240);
  assert.strictEqual(w.getView(), 'p', 'Checkpoint arrival should switch to popup view');
  w.tick(10865, 4241);
  assert.strictEqual(w.uiText['#pTitle'], 'SP01 REACHED');
  assert.strictEqual(w.uiText['#pSub'], 'NEXT: THE WALL');
  assert.strictEqual(w.uiStyle['#pBar']['background-color'], '#00FF00');

  // Dismiss popup early with bottom button short press (eventId 1)
  w.event(1);
  assert.strictEqual(w.getView(), 't', 'Event 1 should dismiss popup immediately');

  // Now simulate falling behind on The Wall: at 18.0 km (just before SP20), FAST target is ~8666 s;
  // suppose runner is at 9200 s (~9 min behind). Jumping past 75m/100m/125m/150m triggers FUEL NOW!
  w.tick(18000, 9200);
  assert.strictEqual(w.getView(), 'p');
  w.event(1);
  w.tick(18000, 9201);
  assert.strictEqual(w.getView(), 't');
  assert.strictEqual(w.uiText['#cueLine'], 'THE WALL');
  assert.ok(w.output.deltaSec > 500, `Expected behind delta >500s, got ${w.output.deltaSec}`);
  assert.strictEqual(w.uiStyle['#deltaVal'].color, '#FF3333', 'Behind delta must be red');

  // Verify pause suppresses fuel alerts
  w.pause();
  const alertsBeforePause = w.output.fuelAlerts;
  w.tick(18000, 12000);
  assert.strictEqual(w.output.fuelAlerts, alertsBeforePause, 'Paused state must not trigger fuel alerts');

  console.log('   OK — Toggle, terrain-aware ETA, green/red delta colors, CP popup dismiss, and pause guard verified.');
}

console.log('\nALL TESTS PASSED!');
