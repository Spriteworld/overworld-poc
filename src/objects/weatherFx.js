import RainFx, { RAIN_VARIANTS } from '@Objects/RainFx.js';
import FogFx, { FOG_VARIANTS } from '@Objects/FogFx.js';
import SandstormFx, { SANDSTORM_VARIANTS } from '@Objects/SandstormFx.js';
import SnowFx, { SNOW_VARIANTS } from '@Objects/SnowFx.js';
import SunlightFx, { SUNLIGHT_VARIANTS } from '@Objects/SunlightFx.js';

/**
 * Which controller a map-level `weather_type` spins up, and the scene slot it
 * lives on. GameMap.setWeather uses these to swap weather with a fade (the
 * fade helpers are in fxFade.js). See docs/Weather.md.
 */

/**
 * The scene property each map-level weather controller lives on. The variant
 * tables are disjoint, so at most one of these is set by `weather_type`.
 * (`heavyRainFx` / `heavySnowFx` belong to effect zones and are never swapped.)
 */
const WEATHER_TYPES = [
  ['rainFx',      RAIN_VARIANTS,      RainFx],
  ['fogFx',       FOG_VARIANTS,       FogFx],
  ['sandstormFx', SANDSTORM_VARIANTS, SandstormFx],
  ['snowFx',      SNOW_VARIANTS,      SnowFx],
  ['sunlightFx',  SUNLIGHT_VARIANTS,  SunlightFx],
];
export const WEATHER_SLOTS = WEATHER_TYPES.map(([slot]) => slot);

/**
 * Create the controller for a `weather_type` and store it on its scene slot.
 * @param {Phaser.Scene} scene
 * @param {string} type - A `weather_type` value; unknown values and `'none'` create nothing.
 * @param {object} [opts]
 * @param {number} [opts.fade=1] - Starting fade, 0 (invisible) to 1 (full effect).
 * @param {object} [opts.rainCfg] - Rain config that replaces the type's own (the `debug.rain` override).
 * @returns {object[]} The controllers created.
 */
export function spawnWeather(scene, type, { fade = 1, rainCfg } = {}) {
  const created = [];
  for (const [slot, variants, Fx] of WEATHER_TYPES) {
    const cfg = slot === 'rainFx' && rainCfg ? rainCfg : variants[type];
    if (!cfg) continue;
    scene[slot] = new Fx(scene, { ...cfg, fade });
    created.push(scene[slot]);
  }
  return created;
}
