import { readFileSync, readdirSync, renameSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Build species -> nat_dex_id map from all gen files
const speciesMap = new Map();

const genFiles = [
  '../../data/src/pokedex/gen_1.js',
  '../../data/src/pokedex/gen_2.js',
  '../../data/src/pokedex/gen_3.js',
  '../../data/src/pokedex/gen_4.js',
  '../../data/src/pokedex/gen_5.js',
  '../../data/src/pokedex/gen_6.js',
  '../../data/src/pokedex/gen_7.js',
  '../../data/src/pokedex/gen_8.js',
  '../../data/src/pokedex/gen_9.js',
];

for (const relPath of genFiles) {
  const absPath = join(__dirname, relPath);
  const src = readFileSync(absPath, 'utf8');
  const natDexMatches = [...src.matchAll(/nat_dex_id:\s*(\d+)/g)];
  const speciesMatches = [...src.matchAll(/species:\s*'([^']+)'/g)];
  for (let i = 0; i < natDexMatches.length; i++) {
    const id = parseInt(natDexMatches[i][1]);
    const species = speciesMatches[i]?.[1];
    if (species && id && !speciesMap.has(species)) {
      speciesMap.set(species, id);
    }
  }
}

// Pokemon not in the pokedex data files — hardcoded nat_dex_ids
const hardcoded = {
  'darumaka': 554,
  'arceus': 493,
  'shaymin': 492,
  'hoopa': 720,
  'diancie': 719,
  'cresselia': 488,
  'meltan': 808,
  'melmetal': 809,
  'darkrai': 491,
  'volcanion': 721,
  'regigigas': 486,
  'heatran': 485,
  'phione': 489,
  'type-null': 772,
  'kleavor': 900,
  'overqwil': 904,
  'ursaluna': 901,
  'basculegion': 902,
  'sneasler': 903,
  'wyrdeer': 899,
  'enamorus': 905,
};
for (const [species, id] of Object.entries(hardcoded)) {
  if (!speciesMap.has(species)) speciesMap.set(species, id);
}

console.log(`Loaded ${speciesMap.size} species mappings`);

// Some species are stored with underscores/spaces; icon files use hyphens.
// Try alternate forms of the candidate name.
function lookupSpecies(candidate) {
  if (speciesMap.has(candidate)) return speciesMap.get(candidate);
  const withUnderscores = candidate.replace(/-/g, '_');
  if (speciesMap.has(withUnderscores)) return speciesMap.get(withUnderscores);
  const withSpaces = candidate.replace(/-/g, ' ');
  if (speciesMap.has(withSpaces)) return speciesMap.get(withSpaces);
  // mime jr. edge case
  const withDot = candidate.replace(/-/g, ' ') + '.';
  if (speciesMap.has(withDot)) return speciesMap.get(withDot);
  return null;
}

function resolveFilename(base) {
  const parts = base.split('-');
  for (let len = parts.length; len >= 1; len--) {
    const candidate = parts.slice(0, len).join('-');
    const id = lookupSpecies(candidate);
    if (id !== null) {
      const form = parts.slice(len).join('-');
      return form ? `${id}-${form}` : `${id}`;
    }
  }
  return null;
}

const ICON_BASE = join(__dirname, '../public/tileset/pokemon/icons');
const dirs = [
  ICON_BASE,
  join(ICON_BASE, 'shiny'),
  join(ICON_BASE, 'female'),
  join(ICON_BASE, 'shiny', 'female'),
];

let renamed = 0;
let skipped = 0;
const unmatched = [];

for (const dir of dirs) {
  let files;
  try {
    files = readdirSync(dir);
  } catch {
    console.log(`Skipping missing dir: ${dir}`);
    continue;
  }

  for (const file of files) {
    if (!file.endsWith('.png')) continue;
    const base = file.slice(0, -4);
    if (/^\d+(-.*)?$/.test(base)) continue;

    const resolved = resolveFilename(base);
    if (!resolved) {
      unmatched.push(`${dir}/${file}`);
      skipped++;
      continue;
    }

    const newName = `${resolved}.png`;
    if (newName === file) continue;

    renameSync(join(dir, file), join(dir, newName));
    renamed++;
  }
}

console.log(`Renamed: ${renamed}, Skipped/unmatched: ${skipped}`);
if (unmatched.length) {
  console.log('Unmatched files:');
  unmatched.forEach(f => console.log(' ', f));
}
