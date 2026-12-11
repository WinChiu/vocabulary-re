import {
  escapeHTML as e,
  statsOf,
  categories,
  MODES,
  LANGUAGES,
  POS,
  sensesOf,
  INFLECTIONS,
  GENDERS,
  modeAvailable,
  hasMeaning,
  inflectionCells,
} from './core.js';
import { acceptedForms, highlight } from './review.js';
const pos = (p) => (p ? `<span class="pos">${e(p)}</span>` : '');
const senseLine = (s) => `${pos(s.pos)}${e(s.meaning_zh)}`;
function inflectionTable(card) {
  const rows = Object.entries(INFLECTIONS).filter(([p]) => card.inflection?.[p]);
  return rows.length
    ? `<div class="inflection">${rows
        .map(
          ([p, fields]) =>
            `<div class="inflection-row">${pos(p)}<dl>${fields
              .filter(([key]) => card.inflection[p][key])
              .map(([key, label]) => `<div><dt>${e(label)}</dt><dd>${e(card.inflection[p][key])}</dd></div>`)
              .join('')}</dl></div>`,
        )
        .join('')}</div>`
    : '';
}
function inflectionEditor(state, c) {
  const posList = [...new Set(c.senses.map((s) => s.pos))].filter((p) => INFLECTIONS[p]);
  if (state.language !== 'sv' && !Object.keys(c.inflection || {}).length) return '';
  if (!posList.length)
    return `<p class="inflection-hint">Pick a part of speech (n., v., adj.) to fill in its inflection table.</p>`;
  return posList
    .map(
      (p) =>
        `<fieldset class="inflection-editor"><div class="sense-head"><span class="sense-index">Inflection · ${e(p)}</span></div><div class="inflection-fields">${INFLECTIONS[p]
          .map(([key, label]) => {
            const v = c.inflection?.[p]?.[key] || '';
            const attrs = `name="infl" data-pos="${e(p)}" data-key="${key}" aria-label="${e(label)} (${e(p)})"`;
            return key === 'gender'
              ? `<label class="field">${e(label)}<select ${attrs}><option value="">—</option>${GENDERS.map((g) => `<option value="${g}" ${v === g ? 'selected' : ''}>${g}</option>`).join('')}</select></label>`
              : `<label class="field">${e(label)}<input ${attrs} value="${e(v)}"></label>`;
          })
          .join('')}</div></fieldset>`,
    )
    .join('');
}
function rowMeaning(card) {
  if (!hasMeaning(card))
    return `<span class="sense-line needs-completion">${icon('inbox')}Needs completing</span>`;
  const senses = sensesOf(card);
  return `${senses
    .slice(0, 2)
    .map((s) => `<span class="sense-line">${senseLine(s)}</span>`)
    .join('')}${senses.length > 2 ? `<span class="sense-more">+${senses.length - 2}</span>` : ''}`;
}
// Tabler Icons. The webfont has outline icons only, so the filled star (the
// starred state) is the official Tabler SVG, drawn inline in the same box.
const FILLED_STAR =
  '<svg class="ti ti-svg" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8.243 7.34l-6.38 .925l-.113 .023a1 1 0 0 0 -.44 1.684l4.622 4.499l-1.09 6.355l-.013 .11a1 1 0 0 0 1.464 .944l5.706 -3l5.693 3l.1 .046a1 1 0 0 0 1.352 -1.1l-1.091 -6.355l4.624 -4.5l.078 -.085a1 1 0 0 0 -.633 -1.62l-6.38 -.926l-2.852 -5.78a1 1 0 0 0 -1.794 0l-2.853 5.78z"/></svg>';
export const icon = (name) =>
  name === 'star-filled'
    ? FILLED_STAR
    : `<i class="ti ti-${name}" aria-hidden="true"></i>`;
export const button = (action, label, cls = '', attrs = '') =>
  `<button type="button" data-action="${action}" class="${cls}" ${attrs}>${label}</button>`;
export const badge = (card) =>
  `<span class="badge ${statsOf(card).state.toLowerCase()}">${{ NEW: 'New', LEARNING: 'Learning', MASTERED: 'Mastered' }[statsOf(card).state]}</span>`;
const reviewHeader = (r) =>
  `<header class="review-header"><div class="review-top">${button('exit-review', icon('x'), 'btn btn-ghost btn-icon', 'aria-label="Exit session" title="Exit"')}<span class="badge">${e(MODES[r.mode])}</span></div></header><div class="review-progress-wrap"><div class="step-bar" role="progressbar" aria-label="Word ${r.index + 1} of ${r.cards.length}" aria-valuemin="1" aria-valuemax="${r.cards.length}" aria-valuenow="${r.index + 1}">${r.cards.map((_, n) => `<span class="${n < r.index ? 'done' : n === r.index ? 'current' : ''}"></span>`).join('')}</div></div>`;
export function segmentField(name, label, options, value) {
  return `<div class="field">${label}<div class="segmented segmented-block" role="group" aria-label="${label}">${options.map(([v, l, d]) => `<button type="button" class="segment" data-set="${name}" data-value="${e(v)}" aria-pressed="${v === String(value)}" ${d ? 'disabled' : ''}>${e(l)}</button>`).join('')}</div></div>`;
}
export function select(name, label, options, value, disabled = false) {
  return `<label class="field">${label}<select name="${name}" ${disabled ? 'disabled' : ''}>${options.map(([v, l, d]) => `<option value="${e(v)}" ${v === String(value) ? 'selected' : ''} ${d ? 'disabled' : ''}>${e(l)}</option>`).join('')}</select></label>`;
}
const statusOptions = [
  ['ALL', 'All statuses'],
  ['NEW', 'New'],
  ['LEARNING', 'Learning'],
  ['MASTERED', 'Mastered'],
];
const categoryOptions = (cards) => [
  ['ALL', 'All categories'],
  ['UNCATEGORIZED', 'Uncategorized'],
  ...categories(cards).map((c) => [c, c]),
];
const NAV_PAGES = {
  today: ['today', 'review', 'result'],
  library: ['library', 'form', 'preview', 'import'],
  settings: ['settings'],
};
const FAB_PAGES = ['today', 'library'];
export function shell(state, body) {
  const tab = (key, ic, label) => {
    const active = NAV_PAGES[key].includes(state.page);
    return button(key, icon(ic) + label, active ? 'tab active' : 'tab', active ? 'aria-current="page"' : '');
  };
  return `<div class="main-shell"><main id="main" data-page="${state.page}" tabindex="-1">${body}</main></div>${FAB_PAGES.includes(state.page) ? button('quick-add', icon('plus'), 'fab', 'aria-label="Quickly add a word" title="Add a word"') : ''}${['review', 'preview', 'result', 'form', 'import'].includes(state.page) ? '' : `<nav class="bottom-nav tabbar" aria-label="Main navigation">${tab('today', 'sun', 'Today')}${tab('library', 'books', 'Library')}${tab('settings', 'settings', 'Settings')}</nav>`}`;
}
export function settingsView(state) {
  return `<div class="narrow settings-page"><div class="page-heading"><h1 class="sr-only">Settings</h1></div><section class="settings-section"><h2>Learning language</h2>${languageSwitch(state)}</section><section class="settings-section"><h2>Account</h2><div class="settings-account"><span class="avatar">${e((state.user?.displayName||'L')[0])}</span><div><strong>${e(state.user?.displayName||'Learner')}</strong><p>${e(state.user?.email||'')}</p></div>${button('logout',icon('logout')+'Sign out','btn btn-secondary')}</div>${state.bypass?'<p class="settings-notice">Demo data is stored in memory and resets when you refresh. Changes do not affect a real account.</p>':''}</section><section class="settings-section"><h2>Your words</h2><div class="settings-row"><p>Add many words at once from a spreadsheet saved as CSV.</p>${button('import',icon('upload')+'Import','btn btn-secondary')}</div></section><footer class="credits"><p>Pictures: <a href="https://commons.wikimedia.org" target="_blank" rel="noopener noreferrer">Wikimedia Commons</a>; author and licence are on each picture's file page (tap the picture).</p><p>Word of the day: <a href="https://en.wiktionary.org" target="_blank" rel="noopener noreferrer">Wiktionary</a>, <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a>. Definitions: <a href="https://dictionaryapi.dev" target="_blank" rel="noopener noreferrer">Free Dictionary API</a>.</p><p>Icons: <a href="https://tabler.io/icons" target="_blank" rel="noopener noreferrer">Tabler Icons</a>, MIT. Typeface: ZevHei TC (based on Source Han Sans), SIL Open Font License.</p></footer></div>`;
}
export function quickAddView(state, word = '') {
  const sv = state.language === 'sv';
  return `<form id="quick-form" novalidate><div class="quick-head"><h2 id="quick-title">Add a word</h2><span class="quick-lang">${e(LANGUAGES[state.language].name)}</span>${button('', icon('x'), 'btn btn-ghost btn-icon quick-x', 'data-quick="close" aria-label="Close"').replace(' data-action=""', '')}</div><label class="field">Word<input name="word" value="${e(word)}" autocomplete="off" autocapitalize="off" spellcheck="false" required></label><small id="quick-hint" class="lemma-hint" role="status"></small><p id="quick-preview" class="quick-preview" aria-live="polite"></p><label class="field">Meaning <span class="optional">optional</span><input name="meaning" autocomplete="off"></label><label class="field">Example <span class="optional">optional</span><input name="sentence" autocomplete="off"></label><p id="quick-status" class="quick-status" role="status"></p><div class="form-actions"><button type="button" class="btn btn-secondary btn-lg" data-quick="advanced">${icon('adjustments-horizontal')}Advanced</button><button type="submit" class="btn btn-primary btn-lg">Save</button></div></form>`;
}
export function loginView(error = '') {
  return `<main id="main" class="login-page"><div class="brand"><span class="brand-icon">${icon('book')}</span>Just Word.</div><section class="login-panel"><h1>Sign in</h1>${button('login', icon('brand-google') + 'Continue with Google', 'btn btn-primary btn-lg')}${error ? `<p class="error-banner" role="alert">${e(error)}</p>` : ''}<a class="text-link" href="?auth_bypass=1">Try the demo ${icon('arrow-up-right')}</a></section></main>`;
}
const languageSwitch = (state) =>
  `<div class="segmented" role="group" aria-label="Learning language">${Object.entries(LANGUAGES)
    .map(([key, value]) =>
      button('set-language', e(key.toUpperCase()), 'segment', `data-lang="${key}" aria-pressed="${state.language === key}" aria-label="${e(value.name)}"`),
    )
    .join('')}</div>`;
const spotlightCard = (state, counts) => {
  const card = state.spotlight;
  let face = `<span class="spot-empty">Add a word with the + button and it will show up here.</span>`;
  if (card) {
    const sense = sensesOf(card).find((x) => x.meaning_zh) || sensesOf(card)[0];
    const example = sense.example_en[0];
    const accepted = acceptedForms(card, state.language);
    const marked = example
      ? highlight(example, accepted)
          .map(([t, hit]) => (hit ? `<mark>${e(t)}</mark>` : e(t)))
          .join('')
      : '';
    face = `<button type="button" class="spot-flip ${state.spotlightFlipped ? 'is-flipped' : ''}" data-action="flip-spotlight" aria-label="Flip the card" aria-pressed="${state.spotlightFlipped}"><span class="spot-face spot-front"><strong class="spot-word">${e(card.word_en)}</strong><span class="spot-hint">${icon('refresh')}Tap to flip</span></span><span class="spot-face spot-back"><span class="spot-meaning">${senseLine(sense)}</span>${marked ? `<span class="spot-example">${marked}</span>` : ''}</span></button>`;
  }
  const peek = (c, side) =>
    c
      ? `<div class="spot-peek spot-peek-${side}" aria-hidden="true"><span class="spot-face spot-front"><strong class="spot-word">${e(c.word_en)}</strong><span class="spot-hint">${icon('refresh')}Tap to flip</span></span></div>`
      : '';
  return `<section class="due-card"><div class="spot">${card ? peek(state.spotPrev, 'prev') + peek(state.spotNext, 'next') : ''}${face}</div></section>`;
};
const practiceSummary = (state) => {
  const f = state.settings,
    filters =
      (f.type !== 'word') + !!f.starred + (f.status !== 'ALL') + (f.category !== 'ALL') + !f.due;
  return `${e(MODES[f.mode])} · ${f.limit} words${filters ? ` · ${filters} ${filters === 1 ? 'filter' : 'filters'}` : ''}`;
};
export function practiceView(state) {
  const f = state.settings;
  const modeOptions = Object.entries(MODES)
    .filter(([k]) => modeAvailable(k, state.language))
    .map(([k, v]) => [k, v, ['fill_blank', 'inflection'].includes(k) && f.type === 'phrase']);
  const canStart = state.available.length > 0;
  let notice = '';
  if (!canStart) {
    const needsInflections = f.mode === 'inflection' && !state.cards.some((c) => inflectionCells(c).length);
    notice = needsInflections
      ? 'Add inflection forms to a Swedish word, or choose another practice mode.'
      : 'No words match these settings. Change the mode or filters.';
  } else if (state.excluded) {
    const missing = f.mode === 'inflection' ? 'an inflection table' : 'a cloze example';
    notice = `${state.excluded} without ${missing} left out.`;
  }
  return `<form id="practice-form"><div class="quick-head"><h2 id="practice-title">Practice options</h2><span class="quick-lang">${state.available.length} words match</span><button type="button" class="btn btn-ghost btn-icon" data-practice="close" aria-label="Close">${icon('x')}</button></div>${select('mode', 'Practice mode', modeOptions, f.mode)}<div class="field">Session size<div class="segmented segmented-block" role="group" aria-label="Session size">${[10, 15, 20, 25].map((n) => `<button type="button" class="segment" data-limit="${n}" aria-pressed="${f.limit === n}">${n}</button>`).join('')}</div></div><details class="practice-more" ${state.practiceMoreOpen ? 'open' : ''}><summary><span>Filters</span>${icon('chevron-down')}</summary><div class="practice-filters">${segmentField('type', 'Type', [['word', 'Words'], ['phrase', 'Phrases']], f.type)}${segmentField('starred', 'Scope', [['false', 'All'], ['true', 'Starred']], String(f.starred))}${segmentField('status', 'Status', [['ALL', 'All'], ['NEW', 'New'], ['LEARNING', 'Learning'], ['MASTERED', 'Mastered']], f.status)}${select('category', 'Category', categoryOptions(state.cards), f.category)}<label class="check-label"><input type="checkbox" name="due" ${f.due ? 'checked' : ''} ${f.status === 'NEW' ? 'disabled' : ''}><span>Due only</span></label></div></details>${notice ? `<p class="quick-status" role="status">${notice}</p>` : ''}<div class="form-actions"><button type="button" class="btn btn-primary" data-practice="start" ${canStart ? '' : 'disabled'}>Start review</button></div></form>`;
}
export const wotdInner = (w) =>
  `<div class="wotd-row"><strong class="wotd-word">${e(w.word)}</strong>${button('speak-wotd', icon('volume'), 'btn btn-ghost btn-icon', `data-word="${e(w.word)}" aria-label="Play pronunciation" title="Play pronunciation"`)}</div><p class="wotd-def">${e(w.definition)}</p>${w.image?.src ? `<figure class="wotd-fig"><a href="${e(w.image.page)}" target="_blank" rel="noopener noreferrer" aria-label="Picture source and licence"><img class="wotd-img" src="${e(w.image.src)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a><figcaption>${e(w.image.artist)} · ${e(w.image.license)} · Wikimedia Commons</figcaption></figure>` : ''}<div class="wotd-actions">${button('next-wotd', 'Another word', 'btn btn-secondary')}${button('add-wotd', 'Add', 'btn btn-secondary', `data-word="${e(w.word)}" aria-label="Add ${e(w.word)}"`)}</div>`;
export const wotdCard = (w) => `<section class="card wotd">${wotdInner(w)}</section>`;
export function todayView(state) {
  const counts = state.counts;
  return `<div class="page-heading"><h1 class="sr-only">Today</h1></div>${counts.incomplete ? button('show-incomplete', `<span>${icon('inbox')}<strong>${counts.incomplete} ${counts.incomplete === 1 ? 'word needs' : 'words need'} completing</strong><small>Saved quickly — add the meaning and an example</small></span>${icon('chevron-right')}`, 'inbox-card') : ''}${spotlightCard(state, counts)}<section class="practice">${button('start', `Start review <span class="btn-count">${counts.ready}</span>`, 'btn btn-primary btn-lg btn-block')}${button('open-practice', icon('adjustments-horizontal'), 'practice-toggle', `aria-haspopup="dialog" aria-label="Session options: ${practiceSummary(state)}, ${counts.due} due, ${counts.fresh} new" title="${practiceSummary(state)}"`)}</section><div id="wotd-slot"></div>`;
}
const activeFilters = (f) =>
  (f.status !== 'ALL') + (f.type !== 'word') + (f.category !== 'ALL') + !!f.starred + !!f.incomplete;
export function filterSheetView(state, count) {
  const f = state.filters;
  return `<form id="filter-form"><div class="quick-head"><h2 id="filter-title">Filters</h2><span class="quick-lang">${count} ${f.type === 'phrase' ? 'phrases' : 'words'}</span></div>${segmentField('type', 'Type', [['word', 'Words'], ['phrase', 'Phrases']], f.type)}${segmentField('status', 'Status', [['ALL', 'All'], ['NEW', 'New'], ['LEARNING', 'Learning'], ['MASTERED', 'Mastered']], f.status)}${select('category', 'Category', categoryOptions(state.cards), f.category)}<label class="check-label"><input name="starred" type="checkbox" ${f.starred ? 'checked' : ''}><span>Starred only</span></label><label class="check-label"><input name="incomplete" type="checkbox" ${f.incomplete ? 'checked' : ''}><span>Needs completing</span></label><div class="form-actions"><button type="button" class="btn btn-secondary" data-filter="reset">Reset</button><button type="button" class="btn btn-primary" data-filter="close">Show ${count}</button></div></form>`;
}
export function libraryView(state, list) {
  const f = state.filters;
  return `<div class="page-heading compact library-heading"><h1 class="sr-only">Library</h1></div><section class="library-panel"><form id="library-filters" role="search"><div class="search-wrap"><button type="submit" class="search-submit" aria-label="Search">${icon('search')}</button><input name="search" enterkeyhint="search" aria-label="Search library" placeholder="Search words, meanings, or notes…" value="${e(f.search)}"><div class="list-meta"><span>${list.length} ${f.type === 'phrase' ? 'phrases' : 'words'}</span></div>${button('open-filters', icon('adjustments-horizontal') + (activeFilters(f) ? `<span class="filter-count">${activeFilters(f)}</span>` : ''), 'filter-toggle', 'aria-label="Filters" aria-haspopup="dialog"')}</div></form><div class="word-list">${
    list.length
      ? list
          .map(
            (c) =>
              `<article class="word-row" data-action="preview" data-id="${e(c.id)}"><button class="word-open" data-action="preview" data-id="${e(c.id)}"><span class="word-name">${e(c.word_en)}</span><span class="word-meaning">${rowMeaning(c)}</span></button><div class="word-metadata"><span class="word-category">${icon('tag')}${e(c.category || 'Uncategorized')}</span>${badge(c)}</div><div class="row-actions">${button('star', icon(c.is_starred ? 'star-filled' : 'star'), `btn btn-ghost btn-icon ${c.is_starred ? 'starred' : ''}`, `data-id="${e(c.id)}" aria-label="${c.is_starred ? 'Unstar' : 'Star'} ${e(c.word_en)}" aria-pressed="${c.is_starred}"`)}</div></article>`,
          )
          .join('')
      : `<div class="empty">${icon('plant')}<h2>No words found</h2><p>${state.cards.length ? 'No words match these filters. Try a different search.' : 'Tap + to add a word, or import a CSV from Settings.'}</p>${state.cards.length ? button('reset-filters', 'Clear filters', 'btn btn-secondary') : ''}</div>`
  }</div></section>`;
}
function senseEditor(state, s, i, count) {
  const sample =
    state.language === 'sv'
      ? 'Write a Swedish sentence…'
      : 'Use the word in a sentence…';
  return `<fieldset class="sense-editor" data-sense="${i}"><div class="sense-head"><span class="sense-index">Meaning ${i + 1}</span>${count > 1 ? button('remove-sense', icon('trash'), 'btn btn-ghost btn-icon danger', `data-sense="${i}" aria-label="Remove meaning ${i + 1}"`) : ''}</div><div class="sense-fields"><label class="field">Part of speech <span class="optional">optional</span><select name="pos" aria-label="Part of speech ${i + 1}"><option value="">—</option>${POS.map((p) => `<option value="${p}" ${s.pos === p ? 'selected' : ''}>${p}</option>`).join('')}</select></label><label class="field">Meaning <span class="required">*</span><input name="meaning_zh" value="${e(s.meaning_zh)}" aria-label="Meaning ${i + 1}" required></label></div><div class="examples-header"><span>Examples <span class="required">*</span></span><small>${s.example_en.length} / 5</small></div><div class="examples-inputs">${s.example_en.map((v, j) => `<div class="example-input"><span>${String(j + 1).padStart(2, '0')}</span><textarea name="example" data-sense="${i}" rows="2" aria-label="Example ${j + 1}${count > 1 ? ` for meaning ${i + 1}` : ''}" placeholder="${sample}">${e(v)}</textarea>${s.example_en.length > 1 ? button('remove-example', icon('x'), 'btn btn-ghost btn-icon', `data-sense="${i}" data-index="${j}" aria-label="Remove example ${j + 1}${count > 1 ? ` for meaning ${i + 1}` : ''}"`) : ''}</div>`).join('')}</div>${s.example_en.length < 5 ? button('add-example', icon('plus') + 'Add another example', 'text-link', `data-sense="${i}"`) : ''}</fieldset>`;
}
export function formView(state) {
  const c = state.draft;
  return `<div class="narrow">${button('library', icon('arrow-left') + 'Back to library', 'back-link')}<h1>${state.editingId ? 'Edit word' : 'Add word'}</h1><form id="card-form" class="form-card" novalidate><label class="field">Word <span class="required">*</span><input name="word_en" value="${e(c.word_en)}" required><small id="lemma-hint" class="lemma-hint" role="status"></small></label><div class="two-col"><label class="field">Other forms <span class="optional">optional</span><input name="forms" value="${e((c.forms || []).join(', '))}"></label><label class="field">Related words <span class="optional">optional</span><input name="related" value="${e((c.related || []).join(', '))}"></label></div><div class="senses">${c.senses.map((s, i) => senseEditor(state, s, i, c.senses.length)).join('')}</div>${button('add-sense', icon('plus') + 'Add another meaning', 'text-link')}${inflectionEditor(state, c)}<label class="field">Category <span class="optional">optional</span><input name="category" value="${e(c.category)}" list="existing-categories"><datalist id="existing-categories">${categories(
    state.cards,
  )
    .map((c) => `<option value="${e(c)}">`)
    .join(
      '',
    )}</datalist></label><label class="field">Note <span class="optional">optional</span><textarea name="note" rows="3" placeholder="Add a note…">${e(c.note)}</textarea></label><label class="check-label starred-check"><input type="checkbox" name="is_starred" ${c.is_starred ? 'checked' : ''}>${icon('star')} Star this word</label><p id="form-error" class="form-error" role="alert"></p><div class="form-actions">${button('library', 'Cancel', 'btn btn-secondary')}<button class="btn btn-primary" type="submit">${state.editingId ? 'Update word' : 'Save word'}</button></div></form></div>`;
}
export function previewView(state, card) {
  const accepted = acceptedForms(card, state.language);
  const marked = (text) =>
    highlight(text, accepted)
      .map(([t, hit]) => (hit ? `<mark>${e(t)}</mark>` : e(t)))
      .join('');
  const cards = state.cards || [];
  const ids = (state.previewIds || []).filter((id) => cards.some((c) => c.id === id));
  const position = ids.indexOf(card.id) + 1;
  const senses = sensesOf(card);
  const section = (title, inner, cls = '') =>
    `<section class="card detail-section ${cls}"><h2 class="detail-label">${title}</h2>${inner}</section>`;
  const chips = (label, items) =>
    `<div class="chip-row"><span>${label}</span>${items}</div>`;
  const table = inflectionTable(card);
  const forms = card.forms?.length
    ? chips('Forms', card.forms.map((f) => `<span class="chip">${e(f)}</span>`).join(''))
    : '';
  const related = card.related?.length
    ? chips('Related', card.related.map((w) => button('open-related', `${e(w)} ${icon('arrow-right')}`, 'chip related', `data-word="${e(w)}"`)).join(''))
    : '';
  return `<div class="narrow full-bleed detail-page"><div class="detail-top">${button('library', icon('chevron-left'), 'btn btn-ghost btn-icon', 'aria-label="Back to library"')}<div class="row-actions">${button('star', icon(card.is_starred ? 'star-filled' : 'star'), `btn btn-ghost btn-icon ${card.is_starred ? 'starred' : ''}`, `data-id="${e(card.id)}" aria-label="${card.is_starred ? 'Unstar' : 'Star'} word"`)}${button('edit', icon('pencil'), 'btn btn-ghost btn-icon', `data-id="${e(card.id)}" aria-label="Edit word"`)}${button('delete', icon('trash'), 'btn btn-ghost btn-icon danger', `data-id="${e(card.id)}" aria-label="Delete word"`)}</div></div><header class="detail-head"><div class="detail-title"><h1>${e(card.word_en)}</h1>${button('speak', icon('volume'), 'audio-button', 'aria-label="Play pronunciation"')}</div><div id="dictionary-phonetic"></div><div class="detail-meta">${badge(card)}<span class="tag">${e(card.category || 'Uncategorized')}</span></div></header>${senses
    .map(
      (sense, i) =>
        section(
          senses.length > 1 ? `Meaning ${i + 1}` : 'Meaning',
          `<p class="meaning">${senseLine(sense)}</p>${sense.example_en.length ? `<ul class="sense-examples">${sense.example_en.map((x) => `<li><span class="example-text">${marked(x)}</span>${button('speak-text', icon('volume'), 'audio-button example-audio', `data-text="${e(x)}" aria-label="Play example"`)}</li>`).join('')}</ul>` : `<p class="detail-empty">No example yet. Edit this word to add one.</p>`}`,
        ),
    )
    .join('')}${table ? `<section class="card detail-section">${table}</section>` : ''}${forms || related ? section('Related', forms + related) : ''}${card.note ? section('Note', `<p class="detail-note">${e(card.note)}</p>`) : ''}<div id="dictionary-content"></div><nav class="detail-navigation" aria-label="Browse words">${button('previous-word', icon('chevron-left'), 'btn btn-secondary btn-icon', 'aria-label="Previous word"')}<span class="detail-count">${position} of ${ids.length}</span>${button('next-word', icon('chevron-right'), 'btn btn-secondary btn-icon', 'aria-label="Next word"')}</nav></div>`;
}
export function importView(state) {
  const p = state.importPreview;
  return `<div class="narrow full-bleed detail-page import-page"><div class="detail-top">${button('library', icon('chevron-left'), 'btn btn-ghost btn-icon', 'aria-label="Back to library"')}<strong class="top-title">Import CSV</strong>${button('help-import', icon('help-circle'), 'btn btn-ghost btn-icon', 'aria-label="About CSV import"')}</div><section class="card detail-section import-card"><label class="upload-area">${icon('file-type-csv')}<strong>Choose CSV file</strong><input id="csv-file" type="file" accept=".csv,text/csv"></label><a href="./examples/words.csv" download class="btn btn-secondary btn-block">${icon('download')}Download sample CSV</a></section>${p ? `<section class="import-preview"><h2>One last look</h2><p>${p.entries.length} rows · <strong>${p.valid.length} ready</strong> · ${p.duplicates} duplicates · ${p.invalid} invalid</p><div class="import-rows">${p.entries.map((r) => `<div><span><strong>${e(r.value.word_en || `Row ${r.row}`)}</strong><small>${e(r.value.category || 'Uncategorized')}</small>${r.extra.length ? `<small>${r.extra.map(([k, v]) => `${e(k)}: ${e(v)}`).join(' · ')}</small>` : ''}</span><span class="${r.status === 'ready' ? 'success-text' : 'muted'}">${e(r.reason)}</span></div>`).join('')}</div><p id="import-error" class="form-error" role="alert"></p><div class="form-actions">${button('cancel-import', 'Cancel preview', 'btn btn-secondary')}${button('confirm-import', `Import ${p.valid.length} words`, 'btn btn-primary', p.valid.length ? '' : 'disabled')}</div></section>` : ''}</div>`;
}
const answerInput = (className = '', placeholder = '') =>
  `<input id="answer" name="answer" class="answer-input ${className}" aria-label="Your answer" aria-describedby="answer-feedback" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" placeholder="${e(placeholder)}">`;

function answerContent(r, input) {
  const actions = r.revealed
    ? button('next-card', 'Continue', 'btn btn-primary')
    : `${button('dont-know', 'I don’t know', 'btn btn-secondary')}
       <button type="submit" class="btn btn-primary">Check answer</button>`;
  const content = `
    ${input}
    <div class="answer-actions">${actions}</div>`;
  return r.revealed
    ? `<div class="answer-content">${content}<div class="answer-status" aria-hidden="true"></div></div>`
    : `<form id="answer-form" class="answer-content">${content}<p class="answer-status" id="answer-feedback" role="status"></p></form>`;
}

const revealedAnswer = (answer) =>
  `<p class="answer-value" id="answer-feedback" role="status"><strong>${e(answer)}</strong></p>`;

function reviewLayout(r, card, controls = '', cardClass = '') {
  return `<div class="review-wrap">
    ${reviewHeader(r)}
    <div class="review-card ${cardClass} ${r.revealed ? 'revealed' : ''}">${card}</div>
    ${controls ? `<div class="review-dock"><div class="review-controls">${controls}</div></div>` : ''}
  </div>`;
}

function drillView(state) {
  const r = state.session,
    c = r.card,
    d = r.drill,
    gender = d.key === 'gender';
  const prompt = `<h1>${e(c.word_en)}</h1>
    <p class="drill-meaning">${pos(d.pos)}${e(sensesOf(c).find((s) => s.pos === d.pos)?.meaning_zh || c.meaning_zh)}</p>
    <h2 class="prompt-meaning">${gender ? 'en or ett?' : `${e(d.label)}?`}</h2>`;
  const response = r.revealed
    ? revealedAnswer(d.value)
    : answerInput('', gender ? 'en / ett' : '');
  return reviewLayout(r, prompt + answerContent(r, response), '', 'drill');
}
export function reviewView(state) {
  const r = state.session,
    c = r.card;
  if (r.mode === 'inflection') return drillView(state);
  const cloze = r.mode === 'fill_blank' ? r.cloze : null,
    sense = cloze ? cloze.sense : r.sense;
  if (r.mode.startsWith('flip')) {
    const card = `<button class="flip-target" data-action="flip" aria-label="Reveal answer">
      <h1>${r.mode === 'flip_zh' && !r.revealed ? senseLine(sense) : e(c.word_en)}</h1>
      ${r.revealed ? `<p class="meaning">${sensesOf(c).map(senseLine).join('<br>')}</p><p class="review-example">${e(r.example)}</p>` : ''}
    </button>`;
    const controls = r.revealed
      ? button('fail', icon('arrow-back-up') + 'I forgot', 'btn btn-secondary btn-lg') + button('pass', icon('check') + 'I knew it', 'btn btn-primary btn-lg')
      : '<span class="action-spacer" aria-hidden="true"></span>' + button('flip', 'Show answer ' + icon('refresh'), 'btn btn-primary btn-lg');
    return reviewLayout(r, card, controls);
  }

  const prompt = `<h2 class="prompt-meaning">${senseLine(sense)}</h2>`;
  if (cloze) {
    const word = r.revealed ? `<strong>${e(cloze.answer)}</strong>` : answerInput('blank');
    const example = `<p class="review-example" ${r.revealed ? 'id="answer-feedback" role="status"' : ''}>${e(cloze.before)}${word}${e(cloze.after)}</p>`;
    return reviewLayout(r, prompt + answerContent(r, example));
  }

  return reviewLayout(r, prompt + answerContent(r, r.revealed ? revealedAnswer(c.word_en) : answerInput()));
}
export function resultView(state) {
  const r = state.session,
    wrong = r.results.filter((x) => !x.pass);
  return `<div class="result-wrap"><div class="result-symbol ${wrong.length ? 'warm' : ''}">${icon(wrong.length ? 'plant' : 'rosette-discount-check')}</div><h1>Session complete</h1><div class="result-score ${wrong.length ? 'warm' : ''}"><strong>${r.results.length - wrong.length}<span> / ${r.results.length}</span></strong><p>words recalled correctly</p></div>${wrong.length ? `<section class="revisit"><h2>Worth another look</h2>${wrong.map((x) => `<span>${e(x.word)}</span>`).join('')}</section>` : ''}<p class="sync-status ${state.sync === 'failed' ? 'form-error' : ''}" role="status">${state.sync === 'saved' ? 'Your progress is saved.' : state.sync === 'failed' ? 'Sync failed. Your results are still here. Please retry before leaving.' : 'Saving your progress…'}</p><div class="result-actions">${state.sync === 'failed' ? button('retry-sync', 'Retry saving', 'btn btn-primary') : button('finish', 'Back to today', 'btn btn-primary', state.sync === 'saved' ? '' : 'disabled')}</div></div>`;
}
