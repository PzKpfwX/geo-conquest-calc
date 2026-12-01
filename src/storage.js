import { INPUTS, SKILLS, isInteger, skillValues, validMember, validSkillValues } from './calculations.js';

export const STORAGE_KEY = 'geoconquest-calculator-v1';
export const emptyState = () => ({
  members: [], clanLevel: 1, boosts: skillValues(),
  inputs: Object.fromEntries(INPUTS.map(f => [f.id, 0])),
});
const numericSkills = values => Object.fromEntries(SKILLS.map(({ id }) => [id, Number(values[id])]));

function migrateMember(member) {
  if (!member || !SKILLS.some(s => s.id === member.skill)) throw new Error('Invalid legacy skill');
  return { ...member, skills: { ...skillValues(), [member.skill]: Number(member.level) - 1 } };
}
export function loadState(storage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { state: emptyState(), error: '' };
    const saved = JSON.parse(raw);
    if (![1, 2].includes(saved.version) || !Array.isArray(saved.members) ||
        !INPUTS.every(f => isInteger(saved.inputs?.[f.id]))) throw new Error('Invalid saved data');
    const legacy = saved.version === 1;
    const members = legacy ? saved.members.map(migrateMember) : saved.members;
    const clanLevel = legacy ? 1 : saved.clanLevel;
    const boosts = legacy ? skillValues() : saved.boosts;
    if (!members.every(validMember) || new Set(members.map(m => m.id)).size !== members.length ||
        !isInteger(clanLevel, 1) || !validSkillValues(boosts)) throw new Error('Invalid saved data');
    return { state: {
      members: members.map(m => ({
        id: m.id, name: m.name.trim(), level: Number(m.level),
        skills: numericSkills(m.skills), active: m.active !== false,
      })),
      clanLevel: Number(clanLevel),
      boosts: numericSkills(boosts),
      inputs: Object.fromEntries(INPUTS.map(f => [f.id, Number(saved.inputs[f.id])])),
    }, error: '' };
  } catch {
    return { state: emptyState(), error: 'Не удалось загрузить сохранённые данные. Можно продолжить с пустым списком.' };
  }
}
export function saveState(storage, state) {
  try {
    const { members, clanLevel, boosts, inputs } = state;
    storage.setItem(STORAGE_KEY, JSON.stringify({ version: 2, members, clanLevel, boosts, inputs }));
    return '';
  } catch {
    return 'Не удалось сохранить данные в браузере. До закрытия страницы они доступны.';
  }
}
