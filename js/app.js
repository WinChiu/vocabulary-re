import {
  escapeHTML as e,
  isBypass,
  testUser,
  filterCards,
  shuffle,
  validateCard,
  sensesOf,
  inflectionCells,
  modeAvailable,
  normalize,
  hasMeaning,
  todayCounts,
  LANGUAGES,
} from './core.js';
import { MockStore, callWithTimeout } from './data.js';
import { ReviewSession, clozeFor, forms } from './review.js';
import { parseCSV, prepareImport } from './import.js';
import { dictionary, speak, swedishWordOfTheDay, wordOfTheDay } from './services.js';
import * as V from './views.js';
import { watchKeyboardViewport } from './viewport.js';
import './pwa.js';
watchKeyboardViewport();
const root = document.querySelector('#app');
const emptySense = () => ({ pos: '', meaning_zh: '', example_en: [''] });
const emptyDraft = () => ({
  word_en: '',
  senses: [emptySense()],
  forms: [],
  related: [],
  inflection: {},
  category: '',
  note: '',
  is_starred: false,
});
const defaultFilters = () => ({
  search: '',
  status: 'ALL',
  type: 'word',
  category: 'ALL',
  starred: false,
  incomplete: false,
});
let storedLanguage = 'en';
try {
  storedLanguage = localStorage.getItem('just-word-language-mode') || 'en';
} catch {}
const state = {
  bypass: isBypass(location.search),
  user: null,
  page: 'today',
  language: LANGUAGES[storedLanguage] ? storedLanguage : 'en',
  cards: [],
  settings: {
    type: 'word',
    starred: false,
    status: 'ALL',
    category: 'ALL',
    limit: 10,
    due: true,
    mode: 'auto',
  },
  filters: defaultFilters(),
  libraryFiltersOpen: false,
  practiceMoreOpen: false,
  previewId: null,
  previewIds: [],
  editingId: null,
  draft: emptyDraft(),
  importPreview: null,
  importEntries: null,
  session: null,
  sync: null,
  busy: false,
  loading: false,
  loadError: '',
  spotlight: null,
  spotlightFlipped: false,
  spotPrev: null,
  spotNext: null,
};
let store,
  authModule,
  authSetup,
  requestVersion = 0,
  dictionaryController,
  toastTimer,
  answerTimer;
function toast(message) {
  const node = document.querySelector('#toast');
  node.textContent = message;
  node.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('visible'), 5500);
}
async function handleError(error) {
  console.error(error);
  if (error.code === 'permission-denied') {
    const email = state.user?.email || '';
    if (authModule) await authModule.logout();
    state.user = null;
    renderLogin(`Access denied for ${email}. This account is not authorized.`);
  } else toast(error.message || 'Something went wrong. Please try again.');
}
function renderLogin(error = '') {
  dictionaryController?.abort();
  root.innerHTML = V.loginView(error);
}
function candidates() {
  state.counts = todayCounts(state.cards);
  const all = filterCards(state.cards, state.settings).filter(hasMeaning);
  const mode = state.settings.mode;
  state.available =
    mode === 'fill_blank'
      ? all.filter((c) => clozeFor(c, state.language))
      : mode === 'inflection'
        ? all.filter((c) => inflectionCells(c).length)
        : all;
  state.excluded = all.length - state.available.length;
}
// Today shows one random word from the library as a flippable card. It stays
// the same across re-renders until the user asks for another.
function pickSpotlight(forceNew = false) {
  const pool = state.cards.filter(hasMeaning);
  const byId = (c) => c && pool.find((x) => x.id === c.id);
  const random = (taken) => {
    const ids = taken.filter(Boolean).map((c) => c.id);
    const from = pool.filter((c) => !ids.includes(c.id));
    const list = from.length ? from : pool;
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  };
  let current = byId(state.spotlight);
  if (!current || forceNew) {
    current = random([state.spotlight]);
    state.spotlightFlipped = false;
  }
  state.spotlight = current;
  // The cards on both sides are chosen ahead so they can slide into view.
  let prev = byId(state.spotPrev);
  let next = byId(state.spotNext);
  if (!prev || prev.id === current.id || forceNew) prev = random([current, next]);
  if (!next || next.id === current.id || next.id === prev?.id || forceNew)
    next = random([current, prev]);
  state.spotPrev = prev;
  state.spotNext = next;
}
// Move one card along: the neighbour in that direction becomes the current card.
function stepSpotlight(direction) {
  const pool = state.cards.filter(hasMeaning);
  const fresh = (taken) => {
    const ids = taken.filter(Boolean).map((c) => c.id);
    const from = pool.filter((c) => !ids.includes(c.id));
    const list = from.length ? from : pool;
    return list[Math.floor(Math.random() * list.length)];
  };
  const { spotlight: cur, spotPrev: prev, spotNext: next } = state;
  if (direction === 'next') {
    state.spotlight = next;
    state.spotPrev = cur;
    state.spotNext = fresh([next, cur]);
  } else {
    state.spotlight = prev;
    state.spotNext = cur;
    state.spotPrev = fresh([prev, cur]);
  }
  state.spotlightFlipped = false;
}
function render() {
  dictionaryController?.abort();
  if (!state.user) {
    renderLogin();
    return;
  }
  candidates();
  pickSpotlight();
  let body = '';
  if (state.loading)
    body =
      '<div class="empty"><span class="loader"></span><h2>Gathering your words…</h2></div>';
  else if (state.loadError)
    body = `<div class="empty"><h2>Your words couldn’t load.</h2><p>${e(state.loadError)}</p>${V.button('reload', 'Try again', 'btn btn-primary')}</div>`;
  else
    switch (state.page) {
      case 'settings':
        body = V.settingsView(state);
        break;
      case 'today':
        body = V.todayView(state);
        break;
      case 'library':
        body = V.libraryView(state, filterCards(state.cards, state.filters));
        break;
      case 'form':
        body = V.formView(state);
        break;
      case 'preview': {
        const card = state.cards.find((c) => c.id === state.previewId);
        if (!card) {
          state.page = 'library';
          render();
          return;
        }
        body = V.previewView(state, card);
        break;
      }
      case 'import':
        body = V.importView(state);
        break;
      case 'review':
        body = V.reviewView(state);
        break;
      case 'result':
        body = V.resultView(state);
        break;
    }
  root.innerHTML = V.shell(state, body);
  if (state.busy)
    root
      .querySelectorAll('button,input,select,textarea')
      .forEach((el) => (el.disabled = true));
  if (
    state.page === 'preview' &&
    !state.loading &&
    !state.loadError &&
    state.language === 'en'
  )
    loadDictionary();
  if (state.page === 'review') document.querySelector('#answer')?.focus();
  // Re-rendering the same page (for example after a swipe) must not replay the entrance.
  root.classList.toggle('no-enter', state.page === 'today' && lastPage === 'today');
  lastPage = state.page;
  if (state.page === 'today' && !state.loading && !state.loadError) {
    const slot = document.querySelector('#wotd-slot');
    if (slot && wotdNow?.lang === state.language && !hasWord(wotdNow.w))
      slot.innerHTML = V.wotdCard(wotdNow.w);
    else loadWordOfTheDay();
  }
}
let lastPage = '';
let wotdNow = null;
async function loadWordOfTheDay() {
  const slot = document.querySelector('#wotd-slot');
  if (!slot) return;
  const w = await fetchWotd();
  if (!w || state.page !== 'today') {
    slot.remove();
    return;
  }
  showWotd(w);
}
const fetchWotd = (date) =>
  state.language === 'sv'
    ? swedishWordOfTheDay({ date, skip: (word) => hasWord({ word }) })
    : wordOfTheDay({ date });
const hasWord = (w) =>
  state.cards.some((c) => c.word_en?.trim().toLowerCase() === w.word.toLowerCase());
function showWotd(w) {
  const target = document.querySelector('#wotd-slot');
  if (!target || state.page !== 'today') return;
  wotdNow = { w, lang: state.language };
  const card = target.querySelector('.wotd');
  if (card) {
    // Keep the card in place and only swap what is inside it.
    card.innerHTML = V.wotdInner(w);
    card.classList.remove('is-swapping');
    void card.offsetWidth;
    card.classList.add('is-swapping');
  } else target.innerHTML = V.wotdCard(w);
}
// Swap in a word from an earlier day's Wiktionary word of the day.
async function nextWotd() {
  const shown = document.querySelector('.wotd-word')?.textContent;
  for (let tries = 0; tries < 6; tries++) {
    const date = new Date(Date.now() - (1 + Math.floor(Math.random() * 700)) * 864e5);
    const w = await fetchWotd(date);
    if (w && w.word !== shown && !hasWord(w)) return showWotd(w);
  }
}
async function loadDictionary() {
  const id = state.previewId,
    card = state.cards.find((c) => c.id === id);
  dictionaryController = new AbortController();
  const signal = dictionaryController.signal;
  const data = await dictionary(card.word_en, { signal });
  if (
    !data ||
    signal.aborted ||
    state.previewId !== id ||
    state.page !== 'preview'
  )
    return;
  document.querySelector('#dictionary-phonetic').textContent = data.phonetic;
  const abbreviations = {
    noun: 'n.',
    verb: 'v.',
    adjective: 'adj.',
    adverb: 'adv.',
    pronoun: 'pron.',
    preposition: 'prep.',
    conjunction: 'conj.',
    interjection: 'interj.',
  };
  document.querySelector('#dictionary-content').innerHTML =
    `${data.synonyms.length || data.antonyms.length ? `<div class="dict-pair">${data.synonyms.length ? `<section class="card detail-section"><h2 class="detail-label">Nearby words</h2><p class="synonym-list">${data.synonyms.map((s) => `<button type="button" class="chip related" data-action="open-related" data-word="${e(s)}">${e(s)}</button>`).join('')}</p></section>` : ''}${data.antonyms.length ? `<section class="card detail-section"><h2 class="detail-label">Opposite words</h2><p class="synonym-list">${data.antonyms.map((s) => `<button type="button" class="chip related" data-action="open-related" data-word="${e(s)}">${e(s)}</button>`).join('')}</p></section>` : ''}</div>` : ''}${data.definitions.length ? `<section class="card detail-section definitions"><h2 class="detail-label">Other definitions</h2>${data.definitions.map(([part, defs]) => `<p><strong>${e(abbreviations[part] || part)}</strong> ${defs.map(e).join('<br>')}</p>`).join('')}</section>` : ''}`;
}
async function loadCards() {
  const version = ++requestVersion,
    lang = state.language;
  state.loading = true;
  state.loadError = '';
  render();
  try {
    const cards = await store.list(lang);
    if (version !== requestVersion) return;
    state.cards = cards;
  } catch (error) {
    if (version !== requestVersion) return;
    state.loadError = error.message;
    await handleError(error);
  } finally {
    if (version === requestVersion) {
      state.loading = false;
      if (state.user) render();
    }
  }
}
async function ensureAuth() {
  if (authModule) return authModule;
  if (authSetup) return authSetup;
  authSetup = (async () => {
    try {
      const module = await callWithTimeout(import('./firebase.js'), 10000);
      authModule = module;
      store = new module.FirebaseStore();
      await module.initializeAuth(async (user) => {
        state.user = user;
        if (user) {
          state.page = 'today';
          await loadCards();
          consumeAddParam();
        } else renderLogin();
      });
      // Prepare the provider ahead of the click, without blocking existing sessions.
      module.prepareLogin().catch(error => { if (!state.user) renderLogin(error.message); });
      return module;
    } catch (error) {
      authSetup = null;
      authModule = null;
      throw error;
    }
  })();
  return authSetup;
}
function confirmDialog(title, message, confirmText = 'Confirm') {
  const dialog = document.querySelector('#confirm-dialog'),
    previous = document.activeElement;
  dialog.innerHTML = `<form method="dialog"><h2 id="dialog-title">${e(title)}</h2><p>${e(message)}</p><div class="form-actions"><button value="cancel" class="btn btn-secondary">Cancel</button><button value="confirm" class="btn btn-primary">${e(confirmText)}</button></div></form>`;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        previous?.focus();
        resolve(dialog.returnValue === 'confirm');
      },
      { once: true },
    );
  });
}
async function canLeave() {
  if (state.page === 'review') return exitReview();
  if (state.page === 'result' && state.sync !== 'saved') {
    toast('Save your session with Retry saving before leaving.');
    return false;
  }
  return true;
}
async function navigate(page) {
  if (!(await canLeave())) return;
  state.page = page;
  render();
  document.querySelector('#main')?.focus();
  window.scrollTo(0, 0);
}
async function exitReview() {
  if (
    !(await confirmDialog(
      'Leave this session?',
      'Your progress in this session will not be saved.',
      'Leave session',
    ))
  )
    return false;
  clearTimeout(answerTimer);
  state.session = null;
  state.page = 'today';
  return true;
}
function captureDraft() {
  const form = document.querySelector('#card-form');
  if (!form) return;
  const data = new FormData(form);
  const pos = data.getAll('pos'),
    meanings = data.getAll('meaning_zh');
  state.draft = {
    word_en: data.get('word_en'),
    senses: meanings.map((meaning_zh, i) => ({
      pos: pos[i] || '',
      meaning_zh,
      example_en: [
        ...form.querySelectorAll(`[name="example"][data-sense="${i}"]`),
      ].map((el) => el.value),
    })),
    forms: String(data.get('forms') || '')
      .split(/[,，;；]/)
      .map((v) => v.trim())
      .filter(Boolean),
    related: String(data.get('related') || '')
      .split(/[,，;；]/)
      .map((v) => v.trim())
      .filter(Boolean),
    inflection: [...form.querySelectorAll('[name="infl"]')].reduce(
      (acc, el) => {
        (acc[el.dataset.pos] ||= {})[el.dataset.key] = el.value;
        return acc;
      },
      structuredClone(state.draft.inflection || {}),
    ),
    category: data.get('category'),
    note: data.get('note'),
    is_starred: data.has('is_starred'),
  };
}
async function saveCard(form) {
  captureDraft();
  const { value, error } = validateCard(
    state.draft,
    state.cards,
    state.editingId,
  );
  if (error) {
    document.querySelector('#form-error').textContent = error;
    return;
  }
  state.busy = true;
  const submit = form.querySelector('[type=submit]');
  submit.disabled = true;
  submit.textContent = 'Saving…';
  form
    .querySelectorAll('input,textarea,button')
    .forEach((el) => (el.disabled = true));
  try {
    await store.save(state.language, state.editingId, value);
    toast(state.editingId ? 'Word updated.' : 'Word added.');
    state.editingId = null;
    state.draft = emptyDraft();
    state.page = 'today';
    state.busy = false;
    await loadCards();
  } catch (error) {
    state.busy = false;
    form
      .querySelectorAll('input,textarea,button')
      .forEach((el) => (el.disabled = false));
    submit.textContent = state.editingId ? 'Update word' : 'Save word';
    document.querySelector('#form-error').textContent = error.message;
    await handleError(error);
  } finally {
    state.busy = false;
  }
}
async function star(id) {
  const card = state.cards.find((c) => c.id === id);
  if (!card) return;
  const old = card.is_starred;
  card.is_starred = !old;
  state.busy = true;
  render();
  try {
    await store.save(state.language, id, { is_starred: card.is_starred });
  } catch (error) {
    card.is_starred = old;
    await handleError(error);
  } finally {
    state.busy = false;
    if (state.user) render();
  }
}
async function remove(id) {
  const card = state.cards.find((c) => c.id === id);
  if (
    !card ||
    !(await confirmDialog(
      'Delete this word?',
      `“${card.word_en}” and its review history will be permanently removed.`,
      'Delete word',
    ))
  )
    return;
  state.busy = true;
  render();
  try {
    await store.remove(state.language, id);
    state.page = 'library';
    toast('Word deleted.');
    state.busy = false;
    await loadCards();
  } catch (error) {
    await handleError(error);
  } finally {
    state.busy = false;
    if (state.user) render();
  }
}
function startReview() {
  candidates();
  if (!state.available.length) {
    toast('No cards match these settings. Try a different filter.');
    return;
  }
  state.session = new ReviewSession(
    shuffle(state.available).slice(0, state.settings.limit),
    state.settings.mode,
    state.language,
  );
  state.page = 'review';
  state.sync = null;
  render();
  window.scrollTo(0, 0);
}
async function finishCard(pass) {
  clearTimeout(answerTimer);
  state.session.finishCard(pass);
  if (state.session.done) {
    state.page = 'result';
    await syncSession();
  } else render();
}
async function syncSession() {
  state.sync = 'saving';
  render();
  try {
    await store.updateStats(state.language, state.session.cards);
    for (const c of state.session.cards) {
      const actual = state.cards.find((x) => x.id === c.id);
      if (actual) actual.review_stats = structuredClone(c.review_stats);
    }
    state.sync = 'saved';
  } catch (error) {
    state.sync = 'failed';
    await handleError(error);
  }
  if (state.user) render();
}
function answer(form) {
  const session = state.session;
  if (session.revealed || state.busy) return;
  const input = form.querySelector('input');
  if (!input.value.trim()) {
    input.focus();
    return;
  }
  const feedback = document.querySelector('#answer-feedback');
  if (session.check(input.value)) {
    state.busy = true;
    input.classList.add('correct');
    input.disabled = true;
    document.querySelector('[form="answer-form"]').disabled = true;
    feedback.textContent = session.wrong
      ? 'That’s it. We’ll revisit this word soon.'
      : 'Correct.';
    answerTimer = setTimeout(() => {
      state.busy = false;
      finishCard(true);
    }, 650);
  } else {
    input.classList.remove('wrong');
    void input.offsetWidth;
    input.classList.add('wrong');
    input.setAttribute('aria-invalid', 'true');
    feedback.textContent = session.wrongForm
      ? 'Right word, wrong form. Check the sentence and try again.'
      : 'Not quite. Try again, or reveal the answer.';
    input.select();
  }
}
async function importFile(file) {
  if (!file) return;
  state.busy = true;
  try {
    const rows = await parseCSV(file);
    state.importPreview = prepareImport(rows, state.cards);
    state.importEntries = state.importPreview.valid.map((c) => ({
      ...c,
      id: crypto.randomUUID(),
    }));
  } catch (error) {
    await handleError(error);
  } finally {
    state.busy = false;
    render();
  }
}
async function confirmImport() {
  if (!state.importEntries?.length) return;
  state.busy = true;
  render();
  const node = document.querySelector('[data-action="confirm-import"]');
  node.textContent = 'Importing…';
  try {
    await store.importCards(state.language, state.importEntries);
    toast(
      `Imported ${state.importEntries.length} words. Skipped ${state.importPreview.duplicates} duplicates and ${state.importPreview.invalid} invalid rows.`,
    );
    state.importPreview = null;
    state.importEntries = null;
    state.page = 'today';
    state.busy = false;
    await loadCards();
  } catch (error) {
    state.busy = false;
    render();
    document.querySelector('#import-error').textContent =
      `${error.message} Some batches may already be saved. Retry uses the same IDs to avoid duplicate words.`;
  } finally {
    state.busy = false;
  }
}
async function setLanguage(language) {
  if (!LANGUAGES[language] || language === state.language) return;
  if (
    state.page === 'review' ||
    (state.page === 'result' && state.sync !== 'saved')
  ) {
    toast('Finish or exit your review before changing languages.');
    return;
  }
  state.language = language;
  if (!modeAvailable(state.settings.mode, state.language))
    state.settings.mode = 'auto';
  try {
    localStorage.setItem('just-word-language-mode', state.language);
  } catch {}
  state.filters = defaultFilters();
  state.settings.category = 'ALL';
  state.page = ['today', 'library', 'settings'].includes(state.page)
    ? state.page
    : 'today';
  state.cards = [];
  await loadCards();
}
const actions = {
  'set-language': (el) => setLanguage(el.dataset.lang),
  async login() {
    const btn = root.querySelector('[data-action="login"]');
    btn.disabled = true;
    try {
      if (!authModule) {
        const auth = await ensureAuth();
        await auth.prepareLogin();
        renderLogin('Sign-in is ready. Tap Continue with Google to proceed.');
        return;
      }
      await authModule.login();
    } catch (error) {
      const messages = {
        'auth/popup-blocked':
          'Your browser blocked the sign-in window. Allow popups and open this app directly in Safari or Chrome.',
        'auth/popup-closed-by-user':
          'Sign-in was cancelled. Try again in Safari or Chrome.',
        'auth/operation-not-supported-in-this-environment':
          'Open this app directly in Safari or Chrome to sign in.',
        'auth/unauthorized-domain':
          'This site is not an authorized Firebase domain. Add it in Firebase Authentication settings.',
        'auth/not-ready': 'Sign-in is loading. Wait a moment and tap Continue with Google again.',
        'auth/google-denied': 'Google sign-in was not completed. Please try again.',
        'auth/google-unavailable': 'Google sign-in could not load. Check your connection and try again.',
        'auth/timeout': 'Sign-in timed out. Please close the sign-in window and try again.',
      };
      renderLogin(
        messages[error.code] ||
          'Google sign-in is not configured or could not connect. Add your Firebase configuration and try again in Safari or Chrome.',
      );
      if (error.code === 'auth/not-ready' || error.code === 'auth/google-unavailable') {
        authModule?.prepareLogin().catch(() => {});
      }
    }
  },
  async logout() {
    if (!(await canLeave())) return;
    if (state.bypass) {
      state.user = null;
      state.bypass = false;
      state.cards = [];
      store = null;
      history.replaceState({}, '', location.pathname);
      renderLogin();
    } else await authModule.logout();
  },
  'quick-add': () => openQuickAdd(),
  'open-practice': () => openPractice(),
  'add-wotd': (el) => openQuickAdd(el.dataset.word),
  async 'speak-text'(el) {
    el.disabled = true;
    try {
      await speak(el.dataset.text, state.language);
    } catch (error) {
      toast(error.message);
    } finally {
      el.disabled = false;
    }
  },
  async 'speak-wotd'(el) {
    el.disabled = true;
    try {
      await speak(el.dataset.word, state.language);
    } catch (error) {
      toast(error.message);
    } finally {
      el.disabled = false;
    }
  },
  'next-wotd': async (el) => {
    el.classList.add('is-busy');
    await nextWotd();
    el.classList.remove('is-busy');
  },
  'help-import': () =>
    openHelp(
      'CSV import',
      `<p>Each row needs a word, a meaning and at least one example.</p><p>Columns: <code>word, meaning, pos, forms, category, note, example</code></p><p>Add up to five example columns. English, Swedish and Chinese column headings are supported. Duplicate words are skipped.</p>`,
    ),
  'flip-spotlight': (el) => {
    state.spotlightFlipped = !state.spotlightFlipped;
    el.classList.toggle('is-flipped', state.spotlightFlipped);
    el.setAttribute('aria-pressed', String(state.spotlightFlipped));
  },
  'shuffle-spotlight': () => {
    pickSpotlight(true);
    render();
  },
  async 'show-incomplete'() {
    state.filters = { ...defaultFilters(), incomplete: true };
    state.libraryFiltersOpen = true;
    await navigate('library');
  },
  today: () => navigate('today'),
  settings: () => navigate('settings'),
  library: () => navigate('library'),
  reload: () => loadCards(),
  async add(_el, draft) {
    if (!(await canLeave())) return;
    state.editingId = null;
    state.draft = draft || emptyDraft();
    await navigate('form');
  },
  async edit(el) {
    const card = state.cards.find((c) => c.id === el.dataset.id);
    state.editingId = card.id;
    state.draft = {
      ...structuredClone(card),
      senses: sensesOf(card).map((s) => ({
        ...structuredClone(s),
        example_en: s.example_en.length ? [...s.example_en] : [''],
      })),
    };
    await navigate('form');
  },
  star: (el) => star(el.dataset.id),
  delete: (el) => remove(el.dataset.id),
  async preview(el) {
    state.previewId = el.dataset.id;
    state.previewIds = filterCards(state.cards, state.filters).map((c) => c.id);
    await navigate('preview');
  },
  'previous-word': () => movePreview(-1),
  'next-word': () => movePreview(1),
  async speak(el) {
    el.disabled = true;
    try {
      await speak(
        state.cards.find((c) => c.id === state.previewId).word_en,
        state.language,
      );
    } catch (error) {
      toast(error.message);
    } finally {
      el.disabled = false;
    }
  },
  'reset-filters': () => {
    state.filters = defaultFilters();
    render();
  },
  'open-filters': () => {
    if (filterDialog.open) return;
    filterDialog.innerHTML = V.filterSheetView(state, filterCount());
    filterDialog.showModal();
  },
  'add-example': (el) => {
    captureDraft();
    const i = Number(el.dataset.sense),
      examples = state.draft.senses[i].example_en;
    if (examples.length < 5) examples.push('');
    render();
    [...document.querySelectorAll(`[name="example"][data-sense="${i}"]`)]
      .at(-1)
      ?.focus();
  },
  'remove-example': (el) => {
    captureDraft();
    const examples = state.draft.senses[Number(el.dataset.sense)].example_en;
    if (examples.length > 1) examples.splice(Number(el.dataset.index), 1);
    render();
  },
  'add-sense': () => {
    captureDraft();
    state.draft.senses.push(emptySense());
    render();
    [...document.querySelectorAll('[name="pos"]')].at(-1)?.focus();
  },
  'remove-sense': (el) => {
    captureDraft();
    if (state.draft.senses.length > 1)
      state.draft.senses.splice(Number(el.dataset.sense), 1);
    render();
  },
  async 'open-related'(el) {
    const word = normalize(el.dataset.word);
    const card = state.cards.find((c) =>
      [c.word_en, ...(c.forms || [])].some((w) => normalize(w) === word),
    );
    if (!card) {
      openQuickAdd(el.dataset.word);
      return;
    }
    state.previewId = card.id;
    if (!state.previewIds?.includes(card.id))
      state.previewIds = [...(state.previewIds || []), card.id];
    await navigate('preview');
  },
  async import() {
    state.importPreview = null;
    state.importEntries = null;
    await navigate('import');
  },
  'cancel-import': () => {
    state.importPreview = null;
    state.importEntries = null;
    render();
  },
  'confirm-import': () => confirmImport(),
  start: () => startReview(),
  flip: () => {
    state.session.revealed = true;
    render();
  },
  pass: () => finishCard(true),
  fail: () => finishCard(false),
  'dont-know': () => {
    state.session.wrong = true;
    state.session.revealed = true;
    render();
  },
  'next-card': () => finishCard(false),
  'exit-review': async () => {
    if (await exitReview()) {
      state.busy = false;
      render();
    }
  },
  'retry-sync': () => syncSession(),
  finish: () => {
    state.session = null;
    state.page = 'today';
    render();
  },
};
function movePreview(direction) {
  const ids = state.previewIds.filter((id) =>
    state.cards.some((c) => c.id === id),
  );
  const index = ids.indexOf(state.previewId);
  state.previewId = ids[(index + direction + ids.length) % ids.length];
  render();
}
// Practice options live in a bottom sheet so Today stays quiet.
const practiceDialog = document.createElement('dialog');
practiceDialog.id = 'practice-dialog';
practiceDialog.setAttribute('aria-labelledby', 'practice-title');
document.body.append(practiceDialog);
function applySetting(name, value, checked) {
  const f = state.settings;
  f[name] =
    name === 'due'
      ? checked
      : name === 'starred'
        ? value === 'true'
        : name === 'limit'
          ? Number(value)
          : value;
  if (f.type === 'phrase' && ['fill_blank', 'inflection'].includes(f.mode)) f.mode = 'auto';
}
function refreshPractice(focusName) {
  render();
  practiceDialog.innerHTML = V.practiceView(state);
  if (focusName)
    practiceDialog.querySelector(`[name="${focusName}"]`)?.focus({ preventScroll: true });
}
function openPractice() {
  if (practiceDialog.open) return;
  practiceDialog.innerHTML = V.practiceView(state);
  practiceDialog.showModal();
}
practiceDialog.addEventListener('click', (event) => {
  const t = event.target;
  if (t === practiceDialog || t.closest('[data-practice="close"]')) practiceDialog.close();
  else if (t.closest('[data-practice="start"]')) {
    practiceDialog.close();
    startReview();
  } else if (t.closest('[data-limit]')) {
    applySetting('limit', t.closest('[data-limit]').dataset.limit);
    refreshPractice();
  } else if (t.closest('[data-set]')) {
    const b = t.closest('[data-set]');
    applySetting(b.dataset.set, b.dataset.value);
    refreshPractice();
  }
});
practiceDialog.addEventListener('change', (event) => {
  const el = event.target;
  if (!el.name) return;
  applySetting(el.name, el.value, el.checked);
  refreshPractice(el.name);
});
practiceDialog.addEventListener('toggle', (event) => {
  if (event.target.matches('.practice-more')) state.practiceMoreOpen = event.target.open;
}, true);
// Library filters use the same bottom sheet as practice options.
const filterDialog = document.createElement('dialog');
filterDialog.id = 'filter-dialog';
filterDialog.setAttribute('aria-labelledby', 'filter-title');
document.body.append(filterDialog);
const filterCount = () => filterCards(state.cards, state.filters).length;
function refreshFilters() {
  render();
  filterDialog.innerHTML = V.filterSheetView(state, filterCount());
}
filterDialog.addEventListener('click', (event) => {
  const t = event.target;
  if (t === filterDialog || t.closest('[data-filter="close"]')) filterDialog.close();
  else if (t.closest('[data-filter="reset"]')) {
    const search = state.filters.search;
    state.filters = { ...defaultFilters(), search };
    refreshFilters();
  } else if (t.closest('[data-set]')) {
    const b = t.closest('[data-set]');
    state.filters[b.dataset.set] = b.dataset.value;
    refreshFilters();
  }
});
filterDialog.addEventListener('change', (event) => {
  const el = event.target;
  if (!el.name) return;
  state.filters[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  refreshFilters();
});
// Swipe the Today card sideways: the card follows the finger, and a long enough
// swipe slides it away so the neighbouring card lands in the middle.
let swipe = null;
let swiped = false;
const flagSwiped = () => {
  swiped = true;
  setTimeout(() => (swiped = false), 0);
};
root.addEventListener('pointerdown', (event) => {
  const card = event.target.closest('.spot-flip');
  swipe =
    card && !swipe?.settling
      ? { x: event.clientX, y: event.clientY, dx: 0, drag: false, el: card.closest('.spot') }
      : null;
});
root.addEventListener('pointermove', (event) => {
  if (!swipe || swipe.settling) return;
  const dx = event.clientX - swipe.x,
    dy = event.clientY - swipe.y;
  if (!swipe.drag) {
    if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy)) return;
    swipe.drag = true;
    swipe.el.style.transition = 'none';
  }
  swipe.dx = dx;
  swipe.el.style.transform = `translateX(${dx}px)`;
});
function endSwipe(cancelled) {
  const s = swipe;
  if (!s) return;
  if (!s.drag) {
    swipe = null;
    return;
  }
  flagSwiped();
  const width = s.el.getBoundingClientRect().width + 12;
  const go = !cancelled && Math.abs(s.dx) > Math.min(80, width / 3);
  s.settling = true;
  s.el.style.transition = 'transform .22s cubic-bezier(.2,.8,.2,1)';
  s.el.style.transform = `translateX(${go ? (s.dx < 0 ? -width : width) : 0}px)`;
  setTimeout(() => {
    swipe = null;
    if (!go) {
      s.el.style.transition = '';
      s.el.style.transform = '';
      return;
    }
    stepSpotlight(s.dx < 0 ? 'next' : 'prev');
    render();
  }, 230);
}
root.addEventListener('pointerup', () => endSwipe(false));
root.addEventListener('pointercancel', () => endSwipe(true));
root.addEventListener(
  'click',
  (event) => {
    if (swiped && event.target.closest('.spot-flip')) {
      event.stopPropagation();
      event.preventDefault();
    }
  },
  true,
);
// Quick capture: a bottom sheet that saves a word with as little as its spelling.
const helpDialog = document.createElement('dialog');
helpDialog.id = 'help-dialog';
helpDialog.setAttribute('aria-labelledby', 'help-title');
document.body.append(helpDialog);
helpDialog.addEventListener('click', (event) => {
  if (event.target === helpDialog || event.target.closest('[data-help="close"]'))
    helpDialog.close();
});
function openHelp(title, body) {
  helpDialog.innerHTML = `<div class="quick-head"><h2 id="help-title">${title}</h2><button type="button" class="btn btn-ghost btn-icon" data-help="close" aria-label="Close">${V.icon('x')}</button></div><div class="help-body">${body}</div>`;
  helpDialog.showModal();
}
const quickDialog = document.createElement('dialog');
quickDialog.id = 'quick-dialog';
quickDialog.setAttribute('aria-labelledby', 'quick-title');
document.body.append(quickDialog);
let quickBusy = false;
function openQuickAdd(word = '') {
  if (!state.user || state.loading || quickDialog.open) return;
  quickDialog.innerHTML = V.quickAddView(state, word);
  quickDialog.showModal();
  const input = quickDialog.querySelector('[name="word"]');
  input.focus();
  if (word) {
    quickDialog.querySelector('#quick-hint').textContent = lemmaHint(word);
    scheduleLookup(word);
  }
}
quickDialog.addEventListener('click', (event) => {
  if (event.target === quickDialog || event.target.closest('[data-quick="close"]'))
    quickDialog.close();
  else if (event.target.closest('[data-quick="advanced"]')) {
    // Carry what was typed over to the full form.
    const form = quickDialog.querySelector('#quick-form');
    const value = (name) => String(form.elements[name]?.value || '').trim();
    const draft = emptyDraft();
    draft.word_en = value('word');
    draft.senses[0].meaning_zh = value('meaning');
    if (value('sentence')) draft.senses[0].example_en = [value('sentence')];
    quickDialog.close();
    actions.add(null, draft);
  }
});
const POS_SHORT = {
  noun: 'n.',
  verb: 'v.',
  adjective: 'adj.',
  adverb: 'adv.',
  pronoun: 'pron.',
  preposition: 'prep.',
  conjunction: 'conj.',
  interjection: 'interj.',
};
// English only: look the word up so the note starts with its phonetic and first
// definition. Best effort; saving never waits on it.
let quickLookup = null,
  lookupTimer,
  lookupController;
const lookupNote = (data) => {
  const [part, defs] = data.definitions[0] || [];
  return [data.phonetic, defs?.[0] && `${POS_SHORT[part] || part} ${defs[0]}`]
    .filter(Boolean)
    .join(' · ');
};
function scheduleLookup(word) {
  clearTimeout(lookupTimer);
  lookupController?.abort();
  quickLookup = null;
  const preview = quickDialog.querySelector('#quick-preview');
  if (preview) preview.textContent = '';
  const clean = word.trim();
  if (state.language !== 'en' || clean.length < 2) return;
  lookupTimer = setTimeout(async () => {
    lookupController = new AbortController();
    const data = await dictionary(clean, { signal: lookupController.signal });
    const note = data && lookupNote(data);
    const input = quickDialog.querySelector('[name="word"]');
    if (!note || !input || input.value.trim() !== clean) return;
    quickLookup = { word: clean, note };
    preview.textContent = note;
  }, 450);
}
quickDialog.addEventListener('input', (event) => {
  if (event.target.name !== 'word') return;
  quickDialog.querySelector('#quick-hint').textContent = lemmaHint(event.target.value);
  scheduleLookup(event.target.value);
});
quickDialog.addEventListener('close', () => {
  clearTimeout(lookupTimer);
  lookupController?.abort();
});
quickDialog.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (quickBusy) return;
  const form = event.target,
    data = new FormData(form),
    status = form.querySelector('#quick-status'),
    sentence = String(data.get('sentence') || '').trim();
  const { value, error } = validateCard(
    {
      word_en: data.get('word'),
      note: quickLookup?.word === String(data.get('word')).trim() ? quickLookup.note : '',
      senses: [
        {
          pos: '',
          meaning_zh: data.get('meaning'),
          example_en: sentence ? [sentence] : [],
        },
      ],
    },
    state.cards,
    null,
    { partial: true },
  );
  status.classList.toggle('error', !!error);
  if (error) {
    status.textContent = error;
    return;
  }
  quickBusy = true;
  form.querySelectorAll('input,button').forEach((el) => (el.disabled = true));
  const lang = state.language;
  try {
    await store.save(lang, null, value);
    const cards = await store.list(lang);
    if (lang === state.language) {
      state.cards = cards;
      if (!['review', 'result', 'form'].includes(state.page)) render();
    }
    form.reset();
    quickLookup = null;
    form.querySelector('#quick-hint').textContent = '';
    form.querySelector('#quick-preview').textContent = '';
    status.textContent = `Added “${value.word_en}”. ${cards.length} words in your library.`;
  } catch (err) {
    status.classList.add('error');
    status.textContent = err.message || 'Could not save. Please try again.';
    if (err.code === 'permission-denied') {
      quickDialog.close();
      await handleError(err);
    }
  } finally {
    quickBusy = false;
    form.querySelectorAll('input,button').forEach((el) => (el.disabled = false));
    form.querySelector('[name="word"]')?.focus();
  }
});
root.addEventListener('click', async (event) => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  event.preventDefault();
  if (state.busy || state.loading) return;
  try {
    await actions[target.dataset.action]?.(target);
  } catch (error) {
    await handleError(error);
  }
});
root.addEventListener('submit', (event) => {
  event.preventDefault();
  if (state.busy) return;
  if (event.target.id === 'card-form') saveCard(event.target);
  if (event.target.id === 'answer-form') answer(event.target);
});
root.addEventListener('change', async (event) => {
  const el = event.target;
  if (state.busy) return;
  if (el.name === 'pos' && el.closest('#card-form')) {
    captureDraft();
    render();
  } else if (el.closest('#library-filters') && el.name !== 'search') {
    state.filters[el.name] = el.type === 'checkbox' ? el.checked : el.value;
    render();
  } else if (el.id === 'csv-file') await importFile(el.files[0]);
});
function lemmaHint(value) {
  const word = normalize(value);
  if (!word) return '';
  const owner = state.cards.find(
    (c) =>
      c.id !== state.editingId &&
      normalize(c.word_en) !== word &&
      forms(c.word_en, state.language).includes(word),
  );
  return owner
    ? `Looks like a form of “${owner.word_en}”. Consider editing that word and adding “${value.trim()}” to its forms.`
    : '';
}
root.addEventListener('input', (event) => {
  const el = event.target;
  if (el.name === 'word_en' && el.closest('#card-form')) {
    const hint = root.querySelector('#lemma-hint');
    if (hint) hint.textContent = lemmaHint(el.value);
  }
  // While an IME (e.g. Zhuyin) is composing, re-rendering would recreate the
  // input and cut the composition off; wait for compositionend instead.
  if (el.name === 'search' && !event.isComposing) applySearch(el);
});
root.addEventListener('compositionend', (event) => {
  if (event.target.name === 'search') applySearch(event.target);
});
function applySearch(el) {
  const pos = el.selectionStart;
  state.filters.search = el.value;
  render();
  const next = root.querySelector('[name="search"]');
  next.focus();
  next.setSelectionRange(pos, pos);
}
document.addEventListener('keydown', (event) => {
  if (document.querySelector('dialog[open]')) return;
  if (
    event.key === 'Enter' &&
    state.page === 'review' &&
    !state.session.mode.startsWith('flip') &&
    state.session.revealed &&
    !state.busy
  ) {
    event.preventDefault();
    finishCard(false);
  }
  if (
    event.key === '/' &&
    state.page === 'library' &&
    !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName)
  ) {
    event.preventDefault();
    root.querySelector('[name="search"]')?.focus();
  }
});
window.addEventListener('beforeunload', (event) => {
  if (
    state.page === 'review' ||
    (state.page === 'result' && state.sync !== 'saved') ||
    state.busy
  ) {
    event.preventDefault();
    event.returnValue = '';
  }
});
// ?add=1 (or ?add=word) opens quick capture once the library is ready; the
// parameter is removed so a refresh does not reopen it.
let addParam = new URLSearchParams(location.search).get('add');
function consumeAddParam() {
  if (addParam === null) return;
  const word = addParam;
  addParam = null;
  const url = new URL(location.href);
  url.searchParams.delete('add');
  history.replaceState({}, '', url);
  openQuickAdd(word === '1' ? '' : word);
}
if (state.bypass) {
  store = new MockStore();
  state.user = testUser();
  await loadCards();
  consumeAddParam();
} else {
  renderLogin();
  try {
    await ensureAuth();
  } catch {
    renderLogin();
  }
}
