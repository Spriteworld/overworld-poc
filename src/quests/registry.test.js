// The quest registry (src/quests/registry.js): what each world's quests.js registers.
import { registerQuests, getQuest, allQuests, questCategory, questRuns, questStage, stageReceiver, autoStageProblems } from './registry.js';

const stage = (text) => ({ text, objectives: [] });

beforeAll(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  registerQuests([
    { id: 'story_one', category: 'story', stages: [stage('a')], receiver: { name: 'OAK' } },
    { id: 'side_one', stages: [stage('a'), { ...stage('b'), receiver: { name: 'NURSE' } }] },
    { id: 'no_stages', stages: [] },
    { stages: [stage('no id')] },
  ]);
});
afterAll(() => console.warn.mockRestore());

test('keeps quests in registration order and skips ones without an id or stages', () => {
  expect(allQuests().map(q => q.id)).toEqual(['story_one', 'side_one']);
  expect(getQuest('no_stages')).toBeNull();
  expect(console.warn).toHaveBeenCalledTimes(2);
});

test('a later quest with the same id replaces the earlier one', () => {
  registerQuests([{ id: 'side_one', name: 'Replaced', stages: [stage('x')] }]);
  expect(getQuest('side_one').name).toBe('Replaced');
  expect(allQuests().map(q => q.id)).toEqual(['story_one', 'side_one']);
  registerQuests([{ id: 'side_one', stages: [stage('a'), { ...stage('b'), receiver: { name: 'NURSE' } }] }]);
});

test('a quest without a known category is a side quest', () => {
  expect(questCategory(getQuest('story_one'))).toBe('story');
  expect(questCategory(getQuest('side_one'))).toBe('side');
  expect(questCategory({ category: 'bogus' })).toBe('side');
});

test('with quests off only story quests run', () => {
  expect(questRuns(getQuest('story_one'), false)).toBe(true);
  expect(questRuns(getQuest('side_one'), false)).toBe(false);
  expect(questRuns(getQuest('side_one'), true)).toBe(true);
  expect(questRuns(null, true)).toBe(false);
});

test("a stage's receiver overrides the quest's", () => {
  expect(questStage(getQuest('side_one'), 1).text).toBe('b');
  expect(questStage(getQuest('side_one'), 2)).toBeNull();
  expect(stageReceiver(getQuest('side_one'), 1)).toEqual({ name: 'NURSE' });
  expect(stageReceiver(getQuest('side_one'), 0)).toBeNull();
  expect(stageReceiver(getQuest('story_one'), 0)).toEqual({ name: 'OAK' });
});

test('an auto stage that would skip commands is reported', () => {
  const quest = {
    id: 'q',
    stages: [{ text: 'a', auto: true }, { text: 'b', auto: true, onEnter: [{ cmd: 'text', text: 'hi' }] }],
    onComplete: [{ cmd: 'text', text: 'bye' }],
    rewards: { pokemon: [{ species: 1 }] },
  };
  expect(autoStageProblems(quest)).toHaveLength(3);
  expect(autoStageProblems({ id: 'ok', stages: [{ text: 'a' }], onComplete: [{ cmd: 'text' }] })).toEqual([]);
});
