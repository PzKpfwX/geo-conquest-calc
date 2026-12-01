import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateClan, calculateXp, makeRecord, isInteger, comparison, skillValues, nextBoostBonus } from '../src/calculations.js';
import { emptyState, loadState, saveState, STORAGE_KEY } from '../src/storage.js';

const member = (id, level, skills = {}, active = true) => ({
  id, name: id, level, skills: { ...skillValues(), ...skills }, active,
});
const zeroInputs = () => emptyState().inputs;
const close = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-8, `${actual} != ${expected}`);

test('Clan averages include zero values and round down before adding the clan level', () => {
  const members = [member('a', 40, { tempo: 25, assault: 5 }), member('b', 50, { income: 11, assault: 4 })];
  const before = structuredClone(members);
  const { stats, breakdown, excludedId } = calculateClan(members, { clanLevel: 3 });
  assert.deepEqual(stats, { assault: 7, resilience: 3, expansion: 3, tempo: 15, income: 8 });
  assert.equal(breakdown.tempo.sum, 25n);
  assert.equal(breakdown.tempo.count, 2);
  assert.equal(excludedId, undefined);
  assert.deepEqual(members, before);
});

test('Only one active player is excluded at level 36 or below, with ties in roster order', () => {
  const players = [
    member('inactive', 1, {}, false), member('first', 36, { tempo: 25 }),
    member('second', 36, { tempo: 20 }), member('third', 51, { tempo: 35 }),
  ];
  const result = calculateClan(players);
  assert.equal(result.excludedId, 'first');
  assert.equal(result.stats.tempo, 28);
  players[1].level = players[2].level = 37;
  assert.equal(calculateClan(players).excludedId, undefined);
  assert.equal(calculateClan(players).stats.tempo, 27);
});

test('A single active player is counted and a fully inactive roster has a zero mean', () => {
  const players = [member('active', 11, { tempo: 7 }), member('inactive', 101, { tempo: 100 }, false)];
  assert.equal(calculateClan(players).stats.tempo, 8);
  assert.equal(calculateClan(players).excludedId, undefined);
  players[0].active = false;
  const boosts = { ...skillValues(), tempo: 1 };
  assert.deepEqual(calculateClan(players, { clanLevel: 4, boosts }).stats, { ...skillValues(4), tempo: 11 });
});

test('Clan boosts stack independently by skill and keep adding one from the seventh boost', () => {
  const players = [member('a', 50, { tempo: 25 })];
  const boosts = { ...skillValues(), tempo: 3, income: 6, expansion: 7, assault: 8 };
  const { stats, breakdown } = calculateClan(players, { clanLevel: 3, boosts });
  assert.equal(breakdown.tempo.base, 28);
  assert.deepEqual(stats, { assault: 32, resilience: 3, expansion: 31, tempo: 46, income: 30 });
  assert.deepEqual(Array.from({ length: 8 }, (_, count) => nextBoostBonus(count)), [7, 6, 5, 4, 3, 2, 1, 1]);
  assert.equal(players[0].skills.tempo, 25);
});

test('Personal XP applies clan bonuses and divides only holding XP', () => {
  const stats = { assault: 200, resilience: 100, tempo: 10, expansion: 20, income: 30 };
  const inputs = { territory: 10000, walked: 10, neutral: 20, enemy: 30 };
  const result = calculateXp(inputs, stats, 2);
  assert.equal(result.move, 75);
  assert.equal(result.neutral, 144);
  assert.equal(result.enemy, 432);
  close(result.holding, 0.003 * 10000 ** 0.7 * 288 / 2 * 1.9);
  close(result.total, 651 + result.holding);
  const largerClan = calculateXp(inputs, stats, 4);
  assert.equal(largerClan.move, result.move);
  assert.equal(largerClan.holding, result.holding / 2);
  assert.deepEqual(calculateXp(zeroInputs(), stats, 1), { move: 0, neutral: 0, enemy: 0, holding: 0, total: 0 });
});

test('Holding uses boosted income for six hours and divides XP among the full roster', () => {
  const players = [member('a', 51, { income: 30 }), member('b', 36, { income: 10 }), member('c', 50, {}, false)];
  const inputs = { territory: 100, walked: 10, neutral: 10, enemy: 10 };
  const boosts = { ...skillValues(), income: 3, tempo: 1, expansion: 2 };
  const record = makeRecord(players, inputs, 1, undefined, { clanLevel: 3, boosts });
  assert.equal(record.stats.income, 51);
  assert.equal(record.members, 3);
  close(record.xp.move, 75);
  close(record.xp.neutral, 65.6);
  close(record.xp.enemy, 131.2);
  close(record.xp.holding, 0.003 * 100 ** 0.7 / 3 * (216 * (1 + 0.03 * 33) + 72 * (1 + 0.03 * 51)));
});

test('Validation enforces a strict skill budget and accepts unspent points', () => {
  for (const value of ['', ' ', null, false, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) assert.equal(isInteger(value), false);
  assert.doesNotThrow(() => calculateClan([member('a', 1), member('b', 5, { income: 2, tempo: 1 })]));
  assert.doesNotThrow(() => calculateClan([member('a', 5, { income: 3, tempo: 1 })]));
  for (const invalid of [
    member('a', 0), member('a', 5, { income: 3, tempo: 2 }),
    member('a', 5, { tempo: -1 }), member('a', 5, { tempo: 0.5 }),
  ]) assert.throws(() => calculateClan([invalid]), RangeError);
  assert.throws(() => calculateClan([], { clanLevel: 0 }), RangeError);
  assert.throws(() => calculateClan([], { boosts: { ...skillValues(), income: -1 } }), RangeError);
  assert.throws(() => calculateXp(zeroInputs(), calculateClan([]).stats, 0), RangeError);
});

test('Record snapshots survive edits to the roster, boosts and actions', () => {
  const players = [member('a', 51, { tempo: 50 })];
  const inputs = { ...zeroInputs(), walked: 100 };
  const boosts = { ...skillValues(), tempo: 1 };
  const record = makeRecord(players, inputs, 1, new Date('2026-11-08T12:00:00Z'), { clanLevel: 2, boosts });
  players[0].skills.tempo = 0;
  boosts.tempo = 0;
  inputs.walked = 200;
  assert.equal(record.inputs.walked, 100);
  assert.equal(record.clanLevel, 2);
  assert.equal(record.boosts.tempo, 1);
  assert.equal(record.stats.tempo, 59);
  close(record.xp.move, 1975);
});

test('Comparison reflects displayed precision', () => {
  assert.equal(comparison(1.001, 1.002), '');
  assert.equal(comparison(1.01, 1), 'up');
  assert.equal(comparison(1, 1.01), 'down');
  assert.equal(comparison(42, undefined), '');
});

test('Legacy storage migrates the selected skill and inactivity, dropping per-player boosts', () => {
  const saved = {
    version: 1,
    members: [
      { id: 'legacy', name: ' Legacy ', level: '11', skill: 'income', boosted: true },
      { id: 'inactive', name: 'inactive', level: 101, skill: 'tempo', active: false, boosted: true },
    ],
    inputs: { ...zeroInputs(), territory: 100 },
  };
  const storage = { getItem() { return JSON.stringify(saved); } };
  const { state, error } = loadState(storage);
  assert.equal(error, '');
  assert.deepEqual(state, {
    ...emptyState(), inputs: saved.inputs,
    members: [{ ...member('legacy', 11, { income: 10 }), name: 'Legacy' }, member('inactive', 101, { tempo: 100 }, false)],
  });
});

test('Storage saves the new configuration and rejects invalid saved data', () => {
  const storage = { data: new Map(), getItem(key) { return this.data.get(key); }, setItem(key, value) { this.data.set(key, value); } };
  const state = { ...emptyState(), clanLevel: 5, boosts: { ...skillValues(), tempo: 3 }, members: [member('a', 51, { tempo: 10 })] };
  assert.equal(saveState(storage, { ...state, history: [{ number: 1 }] }), '');
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).history, undefined);
  assert.deepEqual(loadState(storage).state, state);
  storage.setItem(STORAGE_KEY, '{broken');
  assert.ok(loadState(storage).error);
  saveState(storage, { ...state, members: [member('a', 2), member('a', 2)] });
  assert.ok(loadState(storage).error);
  const denied = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.deepEqual(loadState(denied).state, emptyState());
  assert.ok(saveState(denied, state));
});
