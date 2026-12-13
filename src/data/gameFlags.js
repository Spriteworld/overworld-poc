/**
 * Game flag defaults. These are the flags the game itself reads (HMs, the Pokédex, the follower, debug); a world adds
 * and overrides its own story flags with `registerWorld({ flags })` (worlds/<id>/flags.js, docs/worlds.md).
 * A new game starts from `defaultGameFlags()` (game/RESET).
 */
const BASE_FLAGS = {
  // pallet
  has_pokemon: false,
  has_pokedex: false,
  has_running_shoes: true,
  
  // lab
  rival_has_bulbasaur: false,
  rival_has_charmander: false,
  rival_has_squirtle: false,
  
  // veridian
  got_oaks_parcel: false,
  
  // route 22
  // defeated_rival_2: false,
  // defeated_rival_3: false,
  
  // mt moon
  // obtained_fossil: false,
  
  // cerulean
  has_bike: true,


  // hms
  has_cut: false,
  has_flash: false,
  // has_rock_smash: false,
  // has_fly: false,
  has_strength: false,
  // has_waterfall: false,
  // has_diving: false,
  has_surf: false,
  // has_whirlpool: false,

  // pokedex
  national_dex: false,
  follower_pokemon: false,

  // misc
  // obtained_badge_1: false,
  // obtained_badge_2: false,
  // obtained_badge_3: false,
  // obtained_badge_4: false,
  // obtained_badge_5: false,
  // obtained_badge_6: false,
  // obtained_badge_7: false,
  // obtained_badge_8: false,

  // map
  visited_pallet: true,
  visited_viridian: false,
  visited_pewter: false,
  visited_mtmoon: false,
  visited_cerulean: false,
  visited_rock_tunnel: false,
  // visited_vermilion: false,
  // visited_lavender: false,
  // visited_saffron: false,
  // visited_celadon: false,
  // visited_fuchsia: false,
  // visited_cinnabar: false,

  // debug
  debug_fill_pokedex: false,
};

export default BASE_FLAGS;

/** Story flags registered by the loaded worlds (registerWorld({ flags })). */
const worldFlags = {};

/**
 * Add a world's flag defaults. A later world's value wins over an earlier one's.
 * @param {Record<string, *>} flags
 */
export function registerWorldFlags(flags) {
  Object.assign(worldFlags, flags);
}

/** The flags a new game starts with: the base flags, then every registered world's. */
export function defaultGameFlags() {
  return { ...BASE_FLAGS, ...worldFlags };
}
