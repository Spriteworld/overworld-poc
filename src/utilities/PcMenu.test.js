import { EventEmitter } from 'events';

// ChoicePrompt draws battle-pr UI; record each prompt so the test can pick an option.
const prompts = [];
jest.mock('./ChoicePrompt.js', () => jest.fn().mockImplementation((scene, choices, onChoice) => {
  prompts.push({ choices: choices.map(c => (typeof c === 'string' ? c : c.label)), onChoice });
}));

// QuantityPrompt draws too; record it so a test can enter a number.
const quantities = [];
jest.mock('./QuantityPrompt.js', () => {
  const Q = jest.fn().mockImplementation((scene, opts) => { quantities.push(opts); });
  Q.height = () => 32;
  return Q;
});

import { ITEM_IDS } from '@spriteworld/pokemon-data';
import store from '../store/index.js';
import { registerItemDefs } from '../data/itemDefs.js';
import itemDefsFixture from '../testing/itemDefsFixture.js';
import PcMenu, { depositBlockedReason } from './PcMenu.js';

beforeAll(() => registerItemDefs(itemDefsFixture));

/** A fake OverworldUI: the textbox reports `textbox-ready` as soon as text is shown. */
function makeScene() {
  const events = new EventEmitter();
  const said = [];
  events.on('textbox-changedata', (text) => { said.push(text); events.emit('textbox-ready'); });
  return { scene: { game: { events }, scale: { width: 480, height: 320 } }, events, said };
}
const dismiss = (events) => events.emit('textbox-disable');
const pick = (label) => {
  const p = prompts.shift();
  const idx = p.choices.findIndex(c => c.startsWith(label));
  if (idx < 0) throw new Error(`no "${label}" in ${p.choices}`);
  p.onChoice(idx);
};

beforeEach(() => {
  prompts.length = 0;
  quantities.length = 0;
  store.commit('bag/RESET');
  store.commit('party/RESET');
  store.state.party.list = [];
  store.commit('party/ADD_POKEMON', { natDexId: 1, level: 5 });
  store.commit('party/ADD_POKEMON', { natDexId: 4, level: 7 });
});

describe('depositBlockedReason', () => {
  test('the last Pokémon can never be deposited', () => {
    expect(depositBlockedReason([{ species: 1, level: 5 }], 0)).toBe("Can't deposit the last POKéMON!");
  });

  test('the party must keep a Pokémon that can battle', () => {
    const fainted = { species: 4, level: 5, hp: 0 };
    expect(depositBlockedReason([{ species: 1, level: 5 }, fainted], 0)).toBe("That's your last POKéMON!");
    expect(depositBlockedReason([{ species: 1, level: 5 }, fainted], 1)).toBeNull();
  });
});

describe('PcMenu', () => {
  test('deposit, withdraw, then log off and close', () => {
    const { scene, events, said } = makeScene();
    const onClose = jest.fn();
    new PcMenu(scene, { onClose });

    expect(said[0]).toMatch(/booted up the PC\./);
    dismiss(events);
    pick("SOMEONE'S PC");
    dismiss(events); // Accessed Someone's PC.
    dismiss(events); // POKéMON Storage System opened.

    pick('DEPOSIT');
    pick('Bulbasaur');
    expect(said.at(-1)).toBe('Bulbasaur was deposited.');
    expect(store.state.party.list.map(m => m.species)).toEqual([4]);
    expect(store.state.party.box.map(m => m.species)).toEqual([1]);
    dismiss(events);

    pick('WITHDRAW');
    pick('Bulbasaur');
    expect(store.state.party.list.map(m => m.species)).toEqual([4, 1]);
    expect(store.state.party.box).toHaveLength(0);
    dismiss(events);

    pick('SEE YA');
    expect(onClose).not.toHaveBeenCalled();
    pick('LOG OFF');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(prompts).toHaveLength(0);
  });

  test('refuses to deposit the last Pokémon and to withdraw from an empty box', () => {
    store.state.party.list.pop();
    const { scene, events, said } = makeScene();
    new PcMenu(scene, { onClose: () => {} });
    dismiss(events);
    pick("SOMEONE'S PC");
    dismiss(events);
    dismiss(events);

    pick('WITHDRAW');
    expect(said.at(-1)).toBe('There are no POKéMON in the BOX.');
    dismiss(events);

    pick('DEPOSIT');
    pick('Bulbasaur');
    expect(said.at(-1)).toBe("Can't deposit the last POKéMON!");
    expect(store.state.party.list).toHaveLength(1);
  });
});

describe('PcMenu: bedroom PC (item storage only)', () => {
  const pcQty = (id) => store.state.bag.pcItems.find(e => e.id === id)?.quantity ?? 0;

  test('boots straight into ITEM STORAGE; deposit and withdraw a stack, then turn off', () => {
    store.commit('bag/PICKUP', { id: ITEM_IDS.POTION, qty: 5 });
    const { scene, events, said } = makeScene();
    const onClose = jest.fn();
    new PcMenu(scene, { type: 'personalComputer', onClose });

    dismiss(events); // booted up the PC.
    expect(prompts[0].choices).toEqual(['ITEM STORAGE', 'TURN OFF']);
    pick('ITEM STORAGE');
    expect(prompts[0].choices).toEqual(['WITHDRAW ITEM', 'DEPOSIT ITEM', 'CANCEL']);

    pick('DEPOSIT ITEM');
    pick('Potion');
    expect(said.at(-1)).toBe('Deposit how many\nPotion(s)?');
    expect(quantities[0].maxQty).toBe(5);
    quantities.shift().onConfirm(3);
    expect(said.at(-1)).toBe('Deposited 3\nPotion(s).');
    expect(pcQty(ITEM_IDS.POTION)).toBe(3);
    dismiss(events);
    pick('CANCEL'); // back out of the deposit list

    pick('WITHDRAW ITEM');
    pick('Potion');
    quantities.shift().onConfirm(1);
    expect(pcQty(ITEM_IDS.POTION)).toBe(2);
    expect(store.state.bag.medicine.concat(store.state.bag.items).find(e => e.id === ITEM_IDS.POTION).quantity).toBe(3);
    dismiss(events);
    pick('CANCEL');

    pick('CANCEL');   // item storage → top menu
    pick('TURN OFF');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(prompts).toHaveLength(0);
  });

  test('withdrawing from an empty PC says so', () => {
    const { scene, events, said } = makeScene();
    new PcMenu(scene, { type: 'personalComputer', onClose: () => {} });
    dismiss(events);
    pick('ITEM STORAGE');
    pick('WITHDRAW ITEM');
    expect(said.at(-1)).toBe('There are no items.');
  });

  test("the Pokémon Center PC offers the player's PC, whose TURN OFF goes back", () => {
    store.commit('bag/ADD_PC_ITEM', { id: ITEM_IDS.POTION, qty: 1 });
    const { scene, events } = makeScene();
    const onClose = jest.fn();
    new PcMenu(scene, { type: 'pokecenterComputer', onClose });
    dismiss(events);
    expect(prompts[0].choices).toHaveLength(3);
    pick(`${store.state.game.playerName}'s PC`);
    dismiss(events); // Accessed {PLAYER}'s PC.
    pick('TURN OFF');
    expect(onClose).not.toHaveBeenCalled();
    pick('LOG OFF');
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
