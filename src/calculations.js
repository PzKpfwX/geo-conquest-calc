export const SKILLS = [
  { id: 'assault', name: 'Натиск', symbol: '↗', hint: 'Шанс захвата территории' },
  { id: 'resilience', name: 'Стойкость', symbol: '◇', boostHours: 3, hint: 'Защита территории' },
  { id: 'expansion', name: 'Экспансия', symbol: '⌘', rate: 4, hint: 'к опыту за захват' },
  { id: 'tempo', name: 'Темп', symbol: '»', rate: 5, hint: 'к опыту за движение' },
  { id: 'income', name: 'Доход', symbol: '◈', rate: 3, boostHours: 6, hint: 'к опыту за удержание' },
];
export const INPUTS = [
  { id: 'territory', name: 'Территория клана', hint: 'Удерживаемые ячейки · за сутки' },
  { id: 'walked', name: 'Пройдено ячеек', hint: 'Ваши действия' },
  { id: 'neutral', name: 'Захвачено нейтральных', hint: 'Только успешные захваты' },
  { id: 'enemy', name: 'Захвачено чужих', hint: 'Только успешные захваты' },
];
export const XP_LABELS = {
  move: 'Движение', neutral: 'Нейтральный захват', enemy: 'Чужой захват',
  holding: 'Удержание за сутки', total: 'Всего опыта',
};
export function isInteger(value, min = 0) {
  return (typeof value === 'number' || typeof value === 'string') &&
    String(value).trim() !== '' && Number.isSafeInteger(Number(value)) && Number(value) >= min;
}
const HOLDING_TICKS_PER_DAY = 288;
const BOOSTED_HOLDING_TICKS = SKILLS.find(s => s.id === 'income').boostHours * 12;
export const BOOST_COST = 90;

export function skillValues(value = 0) {
  return Object.fromEntries(SKILLS.map(s => [s.id, value]));
}
export function validSkillValues(values) {
  return SKILLS.every(s => isInteger(values?.[s.id]));
}
export function remainingPoints(level, skills) {
  return SKILLS.reduce((remaining, { id }) => remaining - Number(skills[id]), Number(level) - 1);
}
export function nextBoostBonus(count) {
  return Math.max(1, 7 - count);
}
function boostBonus(count) {
  const firstBoosts = Math.min(count, 6);
  return firstBoosts * (15 - firstBoosts) / 2 + Math.max(0, count - 6);
}

export function validMember(member) {
  return member && typeof member.id === 'string' && member.id.length > 0 &&
    typeof member.name === 'string' && member.name.trim().length > 0 &&
    isInteger(member.level, 1) && validSkillValues(member.skills) &&
    remainingPoints(member.level, member.skills) >= 0 &&
    (member.active === undefined || typeof member.active === 'boolean');
}
export function calculateClan(members, { clanLevel = 1, boosts = skillValues() } = {}) {
  if (!members.every(validMember)) throw new RangeError('Некорректные данные игрока');
  if (!isInteger(clanLevel, 1) || !validSkillValues(boosts)) throw new RangeError('Некорректные данные клана');

  const active = members.filter(member => member.active !== false);
  const lowest = active.reduce((candidate, member) =>
    !candidate || Number(member.level) < Number(candidate.level) ? member : candidate, null);
  const excluded = active.length > 1 && Number(lowest.level) <= 36 ? lowest : null;
  const included = active.filter(member => member !== excluded);
  const stats = {};
  const breakdown = {};
  for (const { id } of SKILLS) {
    const sum = included.reduce((total, member) => total + BigInt(Number(member.skills[id])), 0n);
    const count = included.length;
    const rounded = count ? Number(sum / BigInt(count)) : 0;
    const base = rounded + Number(clanLevel);
    const bonus = boostBonus(Number(boosts[id]));
    stats[id] = base + bonus;
    breakdown[id] = { sum, count, rounded, base, bonus };
  }
  return { stats, breakdown, excludedId: excluded?.id };
}
export function calculateXp(inputs, stats, memberCount, baseIncome = stats.income) {
  if (!isInteger(memberCount, 1) || !INPUTS.every(f => isInteger(inputs[f.id]))) {
    throw new RangeError('Нужны участники и целые неотрицательные количества ячеек');
  }
  if (!SKILLS.every(s => Number.isFinite(stats[s.id]) && stats[s.id] >= 0) ||
      !Number.isFinite(baseIncome) || baseIncome < 0 || baseIncome > stats.income) {
    throw new RangeError('Некорректные навыки');
  }
  const baseHoldingMultiplier = 1 + 0.03 * Math.floor(baseIncome);
  const boostedIncomeBonus = 0.03 * (Math.floor(stats.income) - Math.floor(baseIncome));
  const holdingMultiplier = baseHoldingMultiplier + boostedIncomeBonus * BOOSTED_HOLDING_TICKS / HOLDING_TICKS_PER_DAY;
  const result = {
    move: 5 * inputs.walked * (1 + 0.05 * Math.floor(stats.tempo)),
    neutral: 4 * inputs.neutral * (1 + 0.04 * Math.floor(stats.expansion)),
    enemy: 8 * inputs.enemy * (1 + 0.04 * Math.floor(stats.expansion)),
    holding: 0.003 * inputs.territory ** 0.7 * HOLDING_TICKS_PER_DAY / memberCount * holdingMultiplier,
  };
  result.total = Object.values(result).reduce((sum, value) => sum + value, 0);
  return result;
}
export function makeRecord(members, inputs, number, date = new Date(), { clanLevel = 1, boosts = skillValues() } = {}) {
  const { stats, breakdown } = calculateClan(members, { clanLevel, boosts });
  return {
    number, date: date.toISOString(), inputs: { ...inputs }, members: members.length,
    clanLevel, boosts: { ...boosts }, stats, xp: calculateXp(inputs, stats, members.length, breakdown.income.base),
  };
}
export const numberFormat = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
export const formatNumber = value => numberFormat.format(value);
export function comparison(current, previous) {
  if (previous === undefined || formatNumber(current) === formatNumber(previous)) return '';
  return current > previous ? 'up' : 'down';
}
