#!/usr/bin/env node
/**
 * One-shot migration: add the four "what can the player do here" booleans
 * to every Tiled `map-settings` block in the map JSON files.
 *
 *   can_run    — does running shoes (B-button hold) work on this map?
 *   can_bike   — can the player ride the bike here?
 *   can_escape — does Escape Rope / cmd-escape_rope work here?
 *   can_see    — do trainers cast line-of-sight here?
 *
 * Existing fields are not overwritten. Per-file indent and line endings are
 * preserved so the diff stays minimal.
 *
 * Run from repo root: `node scripts/add-map-settings-flags.js`
 */
const fs   = require('fs');
const path = require('path');

const FLAGS = { can_run: true, can_bike: true, can_escape: true, can_see: true };

const FILES = [
  'src/maps/kanto/kanto.json',
  'src/maps/kanto/kanto_dungeons.json',
  'src/maps/kanto/kanto_inside.json',
  'src/maps/kanto/mt_moon_floor1.json',
  'src/maps/kanto/pallet.json',
  'src/maps/kanto/pokemon_center.json',
  'src/maps/kanto/prof_lab.json',
  'src/maps/kanto/route1.json',
  'src/maps/kanto/route2.json',
  'src/maps/kanto/route21.json',
  'src/maps/kanto/route22.json',
  'src/maps/kanto/route3.json',
  'src/maps/kanto/viridian_forest.json',
  'src/maps/random/test.json',
];

function visit(node) {
  if (Array.isArray(node)) {
    node.forEach(visit);
    return;
  }
  if (node && typeof node === 'object') {
    if (node.name === 'map-settings' && node.value && typeof node.value === 'object' && !Array.isArray(node.value)) {
      for (const [k, v] of Object.entries(FLAGS)) {
        if (!(k in node.value)) node.value[k] = v;
      }
    }
    for (const v of Object.values(node)) visit(v);
  }
}

function detectFormat(content) {
  const usesCRLF = content.includes('\r\n');
  // Look at the line immediately after the opening brace.
  const m = content.match(/\{(\r?\n)( *)\S/);
  const indent = m ? m[2].length : 2;
  return { usesCRLF, indent };
}

let touchedCount = 0;
for (const rel of FILES) {
  const file = path.resolve(rel);
  const original = fs.readFileSync(file, 'utf8');
  const { usesCRLF, indent } = detectFormat(original);
  const data = JSON.parse(original);
  visit(data);
  let out = JSON.stringify(data, null, indent || 1);
  if (usesCRLF) out = out.replace(/\n/g, '\r\n');
  // Preserve trailing newline if the original had one
  if (/\r?\n$/.test(original) && !/\r?\n$/.test(out)) out += usesCRLF ? '\r\n' : '\n';
  if (out !== original) {
    fs.writeFileSync(file, out);
    touchedCount++;
    console.log('updated', rel);
  } else {
    console.log('skipped', rel, '(already up to date)');
  }
}
console.log(`\n${touchedCount} file(s) updated.`);
