import { questBanner } from './banner.js';
import { registerQuests } from './registry.js';

registerQuests([{ id: 'banner_poke', name: 'A Poké Ball for Joey', stages: [{ text: 'x' }] }]);

describe('questBanner', () => {
  test('says what changed, in gen-3 capitals', () => {
    expect(questBanner({ id: 'banner_poke', kind: 'start' }, true)).toBe('New quest: A POKé BALL FOR JOEY');
    expect(questBanner({ id: 'banner_poke', kind: 'advance' }, true)).toBe('Quest updated: A POKé BALL FOR JOEY');
    expect(questBanner({ id: 'banner_poke', kind: 'complete' }, true)).toBe('Quest complete: A POKé BALL FOR JOEY');
  });

  test('nothing with quests switched off, for an unknown quest or an unknown change', () => {
    expect(questBanner({ id: 'banner_poke', kind: 'start' }, false)).toBe(null);
    expect(questBanner({ id: 'nope', kind: 'start' }, true)).toBe(null);
    expect(questBanner({ id: 'banner_poke', kind: 'odd' }, true)).toBe(null);
  });
});
