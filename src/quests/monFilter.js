/**
 * Does a stored Pokémon match a quest's filter? Pure. Used by the `show_pokemon` / `trade_pokemon` objectives and
 * the `if_party_has`, `choose_party_mon` and `trade_pokemon` commands (docs/Quests.md "Pokémon filter").
 *
 * Every field given must match; an empty filter matches any Pokémon. `ctx` supplies what the stored Pokémon
 * doesn't carry itself: the player's OT (`ownOt`), whether it is shiny (`isShiny`, from its personality) and move
 * names (`moveName`, since a stored move is a data move id).
 *
 * @param {object} mon    - a stored Pokémon
 * @param {object} [filter]
 * @param {number|number[]} [filter.species]   - national dex id, or a list of them
 * @param {number}  [filter.minLevel]
 * @param {number}  [filter.maxLevel]
 * @param {boolean} [filter.shiny]
 * @param {string}  [filter.nature]
 * @param {string}  [filter.gender]            - a data GENDERS value, any case
 * @param {string}  [filter.ability]
 * @param {string|number} [filter.knowsMove]   - a data move id, or a move name in any case
 * @param {string}  [filter.heldItem]          - an item id
 * @param {string}  [filter.nickname]
 * @param {boolean} [filter.ownOt]             - true: caught by the player; false: from someone else
 * @param {boolean} [filter.notFainted]
 * @param {object}  [ctx]
 * @param {{tid: number, sid: number}} [ctx.playerOt]
 * @param {(mon: object) => boolean}   [ctx.isShiny]
 * @param {(id: number) => string}     [ctx.moveName]
 * @returns {boolean}
 */
export function matchesMon(mon, filter = {}, ctx = {}) {
  if (!mon) return false;
  const f = filter ?? {};
  const lc = (v) => String(v ?? '').toLowerCase();
  if (f.species != null) {
    const ids = (Array.isArray(f.species) ? f.species : [f.species]).map(Number);
    if (!ids.includes(Number(mon.species))) return false;
  }
  const level = Number(mon.level ?? 0);
  if (f.minLevel != null && level < f.minLevel) return false;
  if (f.maxLevel != null && level > f.maxLevel) return false;
  if (f.shiny != null && !!ctx.isShiny?.(mon) !== !!f.shiny) return false;
  if (f.nature != null && lc(mon.nature) !== lc(f.nature)) return false;
  if (f.gender != null && lc(mon.gender) !== lc(f.gender)) return false;
  if (f.ability != null && lc(mon.ability) !== lc(f.ability)) return false;
  if (f.knowsMove != null && !(mon.moves ?? []).some(m => knows(m?.id, f.knowsMove, ctx))) return false;
  if (f.heldItem != null && lc(mon.item) !== lc(f.heldItem)) return false;
  if (f.nickname != null && lc(mon.nickname) !== lc(f.nickname)) return false;
  if (f.ownOt != null) {
    const own = !!ctx.playerOt && mon.tid === ctx.playerOt.tid && mon.sid === ctx.playerOt.sid;
    if (own !== !!f.ownOt) return false;
  }
  // A stored Pokémon with no `hp` has full HP.
  if (f.notFainted && mon.hp != null && !(mon.hp > 0)) return false;
  return true;
}

function knows(id, wanted, ctx) {
  if (id == null) return false;
  if (typeof wanted === 'number' || /^\d+$/.test(String(wanted))) return Number(id) === Number(wanted);
  const norm = (v) => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  return norm(ctx.moveName?.(id)) === norm(wanted);
}
