import {
  SKILLS, INPUTS, XP_LABELS, BOOST_COST, isInteger, skillValues, remainingPoints,
  nextBoostBonus, calculateClan, makeRecord, formatNumber as fmt, comparison,
} from './calculations.js';
import { loadState, saveState } from './storage.js';

const $ = selector => document.querySelector(selector);
// Access through a wrapper also catches browsers that deny the localStorage getter.
const storage = { getItem: key => localStorage.getItem(key), setItem: (key, value) => localStorage.setItem(key, value) };
const loaded = loadState(storage);
const state = loaded.state;
let history = [];
let sequence = 0;
let deleted = null;
let undoTimer;
const escapeHtml = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const skillFields = (values, prefix) => SKILLS.map(({ id, name }) => `
  <label><span class="field-caption">${name}</span><input name="${id}" type="number" min="0" step="1" inputmode="numeric" value="${values[id]}" required
    aria-describedby="${prefix}-${id}-error ${prefix}-budget">
    <span id="${prefix}-${id}-error" class="field-error"></span>
  </label>`).join('');
function showStorageError(message) {
  $('#storage-warning').hidden = !message;
  $('#storage-warning').textContent = message;
}
function persist() { showStorageError(saveState(storage, state)); }
function errorFor(input) {
  if (input.name === 'name') return input.value.trim() ? '' : 'Укажите имя игрока';
  const isLevel = input.name === 'level' || input.name === 'clanLevel';
  return isInteger(input.value, isLevel ? 1 : 0) ? '' :
    isLevel ? 'Введите целый уровень от 1' : 'Введите целое число от 0';
}
function validate(input) {
  const message = errorFor(input);
  input.setAttribute('aria-invalid', String(Boolean(message)));
  const error = input.id === 'clan-level' ? $('#clan-level-error') : input.closest('label').querySelector('.field-error');
  error.textContent = message;
  return !message;
}
function readMemberFields(container, { validateName = true } = {}) {
  const fields = [...container.querySelectorAll('input:not([type="checkbox"])')];
  const valid = fields.map(input => input.name === 'name' && !validateName ? Boolean(input.value.trim()) : validate(input)).every(Boolean);
  const values = Object.fromEntries(fields.map(input => [input.name, input.value]));
  const level = Number(values.level);
  const skills = Object.fromEntries(SKILLS.map(({ id }) => [id, Number(values[id])]));
  const hasBudget = isInteger(values.level, 1) && SKILLS.every(({ id }) => isInteger(values[id]));
  const remaining = hasBudget ? remainingPoints(level, skills) : 0;
  const budget = container.querySelector('[data-budget]');
  budget.classList.toggle('over-budget', remaining < 0);
  budget.classList.toggle('has-free-points', remaining > 0);
  budget.querySelector('.budget-caption').textContent = !hasBudget || remaining < 0 ? '' : 'Свободные очки · ';
  budget.querySelector('[data-budget-value]').textContent = !hasBudget ? '' : remaining < 0
    ? `Лишних очков: ${fmt(-remaining)}` : fmt(remaining);
  return valid && remaining >= 0 ? { name: values.name.trim(), level, skills } : null;
}
function updateAvailability() {
  const invalid = $('#roster [aria-invalid="true"], #roster .over-budget, #xp-fields [aria-invalid="true"], #clan-level[aria-invalid="true"]');
  $('#calculate').disabled = !state.members.length || Boolean(invalid);
  $('#calculation-hint').textContent = !state.members.length ? 'Добавьте хотя бы одного игрока' : invalid ? 'Исправьте отмеченные поля' : 'Результат появится в журнале ниже';
}
function renderStats() {
  const { stats, breakdown, excludedId } = calculateClan(state.members, state);
  $('#member-count').textContent = `Игроков: ${state.members.length}`;
  const openDetails = new Set([...document.querySelectorAll('#stats details[open]')].map(details => details.dataset.skill));
  $('#stats').innerHTML = SKILLS.map(s => {
    const { sum, count, rounded, bonus } = breakdown[s.id];
    const total = stats[s.id];
    return `<article class="stat-card ${s.id}"><div class="stat-heading"><span>${s.name}</span><span class="stat-icon" aria-hidden="true">${s.symbol}</span></div>
      <div class="stat-value">${fmt(total)}</div><div class="stat-description">${s.rate ? `<strong>+${fmt(total * s.rate)}%</strong> ${s.hint}` : s.hint}</div>
      <details class="stat-breakdown" data-skill="${s.id}" ${openDetails.has(s.id) ? 'open' : ''}><summary aria-label="Расчёт: ${s.name}">Расчёт</summary>
        <div>${count ? `Среднее · ⌊${fmt(sum)} / ${fmt(count)}⌋ = ${fmt(rounded)}` : 'Среднее · 0 (нет активных)'}</div>
        <div>Уровень клана · +${fmt(state.clanLevel)}</div><div>Усилки · +${fmt(bonus)}</div>
        <div>Итого · ${fmt(total)}</div>
      </details></article>`;
  }).join('');
  for (const { id } of SKILLS) {
    const count = state.boosts[id];
    $(`#boost-${id}-count`).textContent = fmt(count);
    $(`#boost-${id}-remove`).disabled = count === 0;
    $(`#boost-${id}-add`).disabled = count === Number.MAX_SAFE_INTEGER;
    $(`#boost-${id}-preview`).textContent = `${fmt(stats[id])} → ${fmt(stats[id] + nextBoostBonus(count))}`;
  }
  for (const row of document.querySelectorAll('[data-member]')) {
    row.querySelector('[data-excluded]').hidden = row.dataset.member !== excludedId;
  }
  $('#holding-note').textContent = state.members.length ? `Опыт за удержание делится поровну на всех участников клана: ${state.members.length}.` : 'Опыт за удержание делится поровну между участниками клана.';
  updateAvailability();
}
function renderRoster() {
  const drafts = new Map([...document.querySelectorAll('[data-member]')].map(row => [row.dataset.member,
    [...row.querySelectorAll('input:not([type="checkbox"])')].map(input => ({ name: input.name, value: input.value }))]));
  const header = `<div class="roster-header" aria-hidden="true"><span>Имя</span><span>Уровень</span>
    ${SKILLS.map(({ name }) => `<span>${name}</span>`).join('')}<span title="Активен за 14 дней">Активен</span><span>Свободно</span></div>`;
  $('#roster').innerHTML = state.members.length ? header + state.members.map((m, index) => {
    const prefix = `member-${index}`;
    return `<div class="member-row" data-member="${escapeHtml(m.id)}">
      <div class="member-identity">
        <label><span class="field-caption">Имя</span><input name="name" value="${escapeHtml(m.name)}" aria-describedby="${prefix}-name-error" required><span id="${prefix}-name-error" class="field-error"></span></label>
        <label><span class="field-caption">Уровень</span><input name="level" type="number" min="1" step="1" inputmode="numeric" value="${m.level}" aria-describedby="${prefix}-level-error ${prefix}-budget" required><span id="${prefix}-level-error" class="field-error"></span></label>
      </div>
      <div class="skill-fields">${skillFields(m.skills, prefix)}</div>
      <div class="member-status"><label class="activity-control"><input name="active" type="checkbox" aria-label="Активен за 14 дней" ${m.active !== false ? 'checked' : ''}><span class="field-caption">Активен</span></label>
        <p id="${prefix}-budget" class="budget-note" data-budget aria-live="polite"><span class="budget-caption"></span><span data-budget-value></span></p>
        <span class="subtle" data-excluded title="Не входит в среднее" hidden><span class="exclusion-mark" aria-hidden="true">!</span><span class="exclusion-text">Не входит в среднее</span></span></div>
      <button type="button" class="delete-member" aria-label="Удалить игрока ${escapeHtml(m.name)}" title="Удалить игрока">×</button>
    </div>`;
  }).join('') : '<div class="empty-roster"><p>Добавьте первого игрока, чтобы рассчитать навыки клана.</p></div>';
  for (const row of document.querySelectorAll('[data-member]')) {
    for (const draft of drafts.get(row.dataset.member) ?? []) {
      const input = row.querySelector(`[name="${draft.name}"]`);
      input.value = draft.value;
    }
    readMemberFields(row);
  }
  renderStats();
}
function renderInputs() {
  $('#xp-fields').innerHTML = INPUTS.map(f => `<label for="input-${f.id}">${f.name}<span class="input-hint">${f.hint}</span><div class="input-with-unit"><input id="input-${f.id}" name="${f.id}" type="number" min="0" step="1" inputmode="numeric" value="${state.inputs[f.id]}" aria-describedby="error-${f.id}" required><span aria-hidden="true">ячеек</span></div><span class="field-error" id="error-${f.id}"></span></label>`).join('');
}
function colored(value, previous) {
  const direction = comparison(value, previous);
  return `<span class="${direction}" ${direction ? `title="${direction === 'up' ? 'Выросло' : 'Уменьшилось'}: ранее ${fmt(previous)}"` : ''}>${direction ? `<span aria-hidden="true">${direction === 'up' ? '↑' : '↓'}</span><span class="sr-only">${direction === 'up' ? 'Рост:' : 'Снижение:'}</span> ` : ''}${fmt(value)}</span>`;
}
function renderHistory() {
  $('#history-count').textContent = history.length;
  $('#clear-history').disabled = !history.length;
  $('#history').innerHTML = history.length ? history.toReversed().map((record, reverseIndex) => {
    const previous = history[history.length - reverseIndex - 2];
    return `<article class="panel history-card"><div class="history-card-heading"><h3>Расчёт №${record.number}${reverseIndex === 0 ? '<span class="latest-tag">Последний</span>' : ''}</h3><time datetime="${record.date}">${new Date(record.date).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</time></div>
      <div class="history-stats">${SKILLS.map(s => `<div>${s.name} <strong>${colored(record.stats[s.id], previous?.stats[s.id])}</strong></div>`).join('')}</div>
      <div class="xp-results">${Object.entries(XP_LABELS).map(([key, label]) => `<div class="xp-result ${key === 'total' ? 'total' : ''}"><span>${label}</span><strong>${colored(record.xp[key], previous?.xp[key])} <small>XP</small></strong></div>`).join('')}</div>
      <details><summary>Исходные данные</summary><dl>${INPUTS.map(f => `<div><dt>${f.name}</dt><dd>${fmt(record.inputs[f.id])}</dd></div>`).join('')}
        <div><dt>Участников клана</dt><dd>${record.members}</dd></div><div><dt>Уровень клана</dt><dd>${fmt(record.clanLevel)}</dd></div>
        <div><dt>Усилки клана</dt><dd>${SKILLS.filter(s => record.boosts[s.id]).map(s => `${s.name} × ${fmt(record.boosts[s.id])}`).join(', ') || '0'}</dd></div>
        <div><dt>Период удержания</dt><dd>24 часа</dd></div></dl></details></article>`;
  }).join('') : '<div class="empty-history"><span class="empty-symbol" aria-hidden="true">≋</span><h3>Здесь будет история ваших решений</h3><p>Введите количество ячеек и нажмите «Расчёт».<br>Меняйте состав клана и сравнивайте результаты.</p></div>';
}
function closeAdd() {
  $('#add-form').hidden = true;
  $('#show-add').setAttribute('aria-expanded', 'false');
  $('#show-add').focus();
}
$('#clan-level').value = state.clanLevel;
$('#boost-note').textContent = `${BOOST_COST} жетонов за усилок`;
$('#boost-fields').innerHTML = SKILLS.map(({ id, name, boostHours }) => `
  <div class="boost-skill" data-boost-skill="${id}" role="group" aria-labelledby="boost-${id}-label">
    <div class="boost-skill-row"><span class="boost-skill-name" id="boost-${id}-label">${name}</span>
      <div class="boost-stepper">
        <button type="button" id="boost-${id}-add" class="boost-button boost-add" data-step="1" aria-label="Добавить усилок: ${name}" aria-describedby="boost-${id}-preview">+</button>
        <output id="boost-${id}-count" aria-label="Количество усилков: ${name}"></output>
        <button type="button" id="boost-${id}-remove" class="boost-button boost-remove" data-step="-1" aria-label="Убрать усилок: ${name}">−</button>
      </div>
    </div>
    <div class="boost-meta"><span id="boost-${id}-preview" title="Текущее значение и после следующего усилка"></span>${boostHours ? `<span>${boostHours} ч</span>` : ''}</div>
  </div>`).join('');
$('#add-skills').innerHTML = skillFields(skillValues(), 'add');
$('#clan-level').addEventListener('input', event => {
  const input = event.target;
  if (validate(input)) {
    state.clanLevel = Number(input.value);
    persist(); renderStats();
  }
  updateAvailability();
});
$('#boost-fields').addEventListener('click', event => {
  const button = event.target.closest('[data-step]');
  if (!button || button.disabled) return;
  const { boostSkill } = button.closest('[data-boost-skill]').dataset;
  state.boosts[boostSkill] += Number(button.dataset.step);
  persist(); renderStats();
  if (button.disabled) {
    const nextButton = button.dataset.step === '-1' ? 'add' : 'remove';
    $(`#boost-${boostSkill}-${nextButton}`).focus();
  }
});
$('#show-add').addEventListener('click', () => {
  const form = $('#add-form');
  if (!form.hidden) return closeAdd();
  form.hidden = false;
  $('#show-add').setAttribute('aria-expanded', 'true');
  form.elements.name.focus();
});
$('#cancel-add').addEventListener('click', closeAdd);
$('#add-form').addEventListener('input', event => {
  if (!event.target.matches('input')) return;
  readMemberFields(event.currentTarget, { validateName: event.target.name === 'name' });
});
$('#add-form').addEventListener('submit', event => {
  event.preventDefault();
  const form = event.currentTarget;
  const values = readMemberFields(form);
  if (!values) {
    (form.querySelector('[aria-invalid="true"]') ?? form.elements.level).focus();
    return;
  }
  state.members.push({ id: crypto.randomUUID(), ...values, active: true });
  form.reset();
  $('#add-budget').classList.remove('has-free-points');
  $('#add-budget .budget-caption').textContent = '';
  $('#add-budget [data-budget-value]').textContent = '';
  closeAdd(); renderRoster(); persist();
});
$('#roster').addEventListener('input', event => {
  const input = event.target;
  if (!input.matches('input')) return;
  const row = input.closest('[data-member]');
  const member = state.members.find(m => m.id === row.dataset.member);
  if (input.name === 'active') {
    member.active = input.checked;
    persist(); renderStats();
    return;
  }
  const values = readMemberFields(row);
  if (values) {
    Object.assign(member, values);
    row.querySelector('.delete-member').setAttribute('aria-label', `Удалить игрока ${member.name}`);
    persist(); renderStats();
  }
  updateAvailability();
});
$('#roster').addEventListener('click', event => {
  if (!event.target.closest('.delete-member')) return;
  const row = event.target.closest('[data-member]');
  const index = state.members.findIndex(m => m.id === row.dataset.member);
  deleted = { member: state.members[index], index };
  state.members.splice(index, 1);
  renderRoster(); persist();
  $('#toast').hidden = false;
  $('#undo-delete').focus();
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { $('#toast').hidden = true; deleted = null; }, 10000);
});
$('#undo-delete').addEventListener('click', () => {
  if (!deleted) return;
  state.members.splice(deleted.index, 0, deleted.member);
  deleted = null; clearTimeout(undoTimer); $('#toast').hidden = true;
  renderRoster(); persist(); $('#show-add').focus();
});
$('#xp-fields').addEventListener('input', event => {
  if (!event.target.matches('input')) return;
  if (validate(event.target)) { state.inputs[event.target.name] = Number(event.target.value); persist(); }
  updateAvailability();
});
$('#xp-form').addEventListener('submit', event => {
  event.preventDefault();
  const fields = [...document.querySelectorAll('#clan-level, #xp-fields input')];
  const validFields = fields.map(validate).every(Boolean);
  const validMembers = [...document.querySelectorAll('[data-member]')].map(readMemberFields).every(Boolean);
  if (!validFields || !validMembers || !state.members.length) { updateAvailability(); return; }
  history.push(makeRecord(state.members, state.inputs, ++sequence, new Date(), state));
  renderHistory();
  $('#history-announcement').textContent = `Расчёт №${sequence}: всего ${fmt(history.at(-1).xp.total)} XP`;
  $('#history-title').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'start' });
});
$('#clear-history').addEventListener('click', () => $('#clear-dialog').showModal());
$('#clear-dialog').addEventListener('close', () => {
  if ($('#clear-dialog').returnValue !== 'clear') return;
  history = []; sequence = 0; renderHistory();
  $('#history-announcement').textContent = 'Журнал очищен';
  $('#calculate').focus();
});
renderRoster(); renderInputs(); renderHistory(); showStorageError(loaded.error);
