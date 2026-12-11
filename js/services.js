export async function dictionary(word, { signal } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, 6000);
  try {
    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word.trim().toLowerCase())}`,
      { signal: controller.signal },
    );
    if (!response.ok) return null;
    const items = await response.json();
    const first = items[0];
    if (!first) return null;
    const meanings = items.flatMap((i) => i.meanings || []);
    const groups = new Map();
    for (const m of meanings) {
      const defs = groups.get(m.partOfSpeech) || [];
      groups.set(
        m.partOfSpeech,
        [
          ...new Set([...defs, ...m.definitions.map((d) => d.definition)]),
        ].slice(0, 2),
      );
    }
    return {
      phonetic:
        first.phonetic || first.phonetics?.find((p) => p.text)?.text || '',
      synonyms: [
        ...new Set(
          meanings.flatMap((m) => [
            ...(m.synonyms || []),
            ...m.definitions.flatMap((d) => d.synonyms || []),
          ]),
        ),
      ].slice(0, 5),
      antonyms: [
        ...new Set(
          meanings.flatMap((m) => [
            ...(m.antonyms || []),
            ...m.definitions.flatMap((d) => d.antonyms || []),
          ]),
        ),
      ].slice(0, 5),
      definitions: [...groups],
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function wotdKey(date = new Date()) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}
// A picture from the Wikipedia article with the same title, when there is one.
async function wordImage(word, signal) {
  try {
    const wiki = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&redirects=1&prop=pageimages&piprop=thumbnail|name&pithumbsize=640&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(word)}`,
      { signal },
    );
    if (!wiki.ok) return null;
    const page = (await wiki.json())?.query?.pages?.[0];
    const src = page?.thumbnail?.source || '';
    if (!page?.pageimage || !src.startsWith('https://thumb.wikimedia.org/')) return null;
    const file = `File:${page.pageimage}`;
    // Only pictures with a free licence on Commons, shown with their credit.
    const meta = await fetch(
      `https://commons.wikimedia.org/w/api.php?action=query&prop=imageinfo&iiprop=extmetadata&iiextmetadatafilter=Artist|LicenseShortName|LicenseUrl&format=json&formatversion=2&origin=*&titles=${encodeURIComponent(file)}`,
      { signal },
    );
    if (!meta.ok) return null;
    const m = (await meta.json())?.query?.pages?.[0]?.imageinfo?.[0]?.extmetadata;
    const license = m?.LicenseShortName?.value || '';
    if (!/^(CC |CC0|Public domain|PD)/i.test(license)) return null;
    const artist = (m?.Artist?.value || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
    return {
      src,
      artist: artist.slice(0, 60) || 'Unknown author',
      license,
      page: `https://commons.wikimedia.org/wiki/${encodeURIComponent(file).replace(/%3A/, ':')}`,
    };
  } catch {
    return null;
  }
}
// Wiktionary's English "word of the day": one word and its English definition.
export async function wordOfTheDay({ signal, date = new Date() } = {}) {
  const key = `just-word-wotd8-${wotdKey(date)}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached?.word) return cached;
  } catch {}
  try {
    const page = `Wiktionary:Word_of_the_day/${date.getUTCFullYear()}/${MONTHS[date.getUTCMonth()]}_${date.getUTCDate()}`;
    const response = await fetch(
      `https://en.wiktionary.org/w/api.php?action=parse&page=${encodeURIComponent(page)}&prop=text&format=json&formatversion=2&disablelimitreport=1&origin=*`,
      { signal },
    );
    if (!response.ok) return null;
    const html = (await response.json())?.parse?.text;
    if (!html) return null;
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const clean = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();
    const titleEl = doc.querySelector('#WOTD-rss-title');
    const word = clean(titleEl?.firstChild?.nodeType === 3 ? titleEl.firstChild : titleEl?.querySelector('a, span, b') || titleEl);
    const definition = clean(doc.querySelector('#WOTD-rss-description li') || doc.querySelector('#WOTD-rss-description'));
    if (!word || !definition) return null;
    const result = {
      word,
      definition: definition.slice(0, 220),
      image: await wordImage(word, signal),
    };
    try {
      localStorage.setItem(key, JSON.stringify(result));
    } catch {}
    return result;
  } catch {
    return null;
  }
}
// Swedish: a word from Wiktionary's Parole frequency list (common, but past the very basic),
// with its English definition from Wiktionary.
const SV_LIST = 'Wiktionary:Frequency_lists/Swedish_Parole_corpus/1-5000';
async function swedishWordList(signal) {
  const key = 'just-word-svlist-v1';
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(cached) && cached.length > 500) return cached;
  } catch {}
  const response = await fetch(
    `https://en.wiktionary.org/w/api.php?action=query&prop=revisions&rvprop=content&rvslots=main&titles=${SV_LIST}&format=json&formatversion=2&origin=*`,
    { signal },
  );
  if (!response.ok) return [];
  const text = (await response.json())?.query?.pages?.[0]?.revisions?.[0]?.slots?.main?.content || '';
  const words = [];
  let from = 0;
  for (const part of text.split(/^==\s*(\d+)\s*-\s*\d+\s*==\s*$/m)) {
    if (/^\d+$/.test(part)) {
      from = Number(part);
      continue;
    }
    if (from < 600) continue; // skip the very basic words
    for (const m of part.matchAll(/\[\[([^\]|#:]+)\]\]|\{\{l\|sv\|([^}|]+)\}\}/g)) {
      const w = (m[1] || m[2]).trim();
      if (/^[a-zåäöé]{4,}$/.test(w)) words.push(w);
    }
  }
  const unique = [...new Set(words)];
  try {
    localStorage.setItem(key, JSON.stringify(unique));
  } catch {}
  return unique;
}
async function swedishDefinition(word, signal) {
  try {
    const response = await fetch(
      `https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(word)}`,
      { signal },
    );
    if (!response.ok) return '';
    const entries = (await response.json())?.sv || [];
    const doc = new DOMParser();
    for (const entry of entries) {
      for (const d of entry.definitions || []) {
        const text = (doc.parseFromString(d.definition || '', 'text/html').body.textContent || '').replace(/\s+/g, ' ').trim();
        // Inflected forms ("plural of ...") are not useful as a word of the day.
        if (text && !/^((definite|indefinite|singular|plural|past|present|masculine|feminine|neuter|common|comparative|superlative|genitive|supine|participle|passive|active|imperative|indicative|subjunctive|and|or|,|;|\s)+)$/i.test(text) && !/\b(inflection|plural|definite|past|present|supine|participle|genitive|comparative|superlative|form|indefinite)\b.{0,40}\bof\b/i.test(text)) {
          return text.slice(0, 220);
        }
      }
    }
  } catch {}
  return '';
}
export async function swedishWordOfTheDay({ signal, date = new Date(), skip = () => false } = {}) {
  const key = `just-word-wotd-sv3-${wotdKey(date)}`;
  try {
    const cached = JSON.parse(localStorage.getItem(key) || 'null');
    if (cached?.word && !skip(cached.word)) return cached;
  } catch {}
  try {
    const list = await swedishWordList(signal);
    if (!list.length) return null;
    const seed = [...wotdKey(date)].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7);
    for (let i = 0; i < 12; i++) {
      const word = list[(seed + i * 7919) % list.length];
      if (skip(word)) continue;
      const definition = await swedishDefinition(word, signal);
      if (!definition) continue;
      const result = { word, definition, image: null };
      try {
        localStorage.setItem(key, JSON.stringify(result));
      } catch {}
      return result;
    }
  } catch {}
  return null;
}
export const speechLanguage = (lang) => (lang === 'sv' ? 'sv-SE' : 'en-US');
export const ttsURL = (text, lang) =>
  `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=${lang === 'sv' ? 'sv' : 'en'}&q=${encodeURIComponent(text)}`;
const isMobileBrowser = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
function waitForVoices(synth, timeout = 800) {
  return new Promise((resolve) => {
    const existing = synth.getVoices();
    if (existing.length) return resolve(existing);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      synth.removeEventListener('voiceschanged', finish);
      resolve(synth.getVoices());
    };
    synth.addEventListener('voiceschanged', finish, { once: true });
    setTimeout(finish, timeout);
  });
}
async function nativeSpeech(text, lang) {
  if (!('speechSynthesis' in window)) throw new Error('Speech unavailable');
  const synth = window.speechSynthesis;
  const lang_ = speechLanguage(lang);
  const voices = await waitForVoices(synth);
  const voice =
    voices.find((v) => v.lang === lang_) ||
    voices.find((v) => v.lang?.startsWith(lang)) ||
    null;
  if (!voice) console.warn('No matching speech voice is available.');
  return new Promise((resolve, reject) => {
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = lang_;
    if (voice) speech.voice = voice;
    let settled = false;
    const finish = (ok) => {
      if (settled) return;
      settled = true;
      ok ? resolve() : reject(new Error('Speech unavailable'));
    };
    // Chrome can silently drop speak() called right after cancel(); onend is
    // also unreliable, so treat "started" (or a short grace period) as success
    // instead of waiting for the utterance to actually finish.
    speech.onstart = () => finish(true);
    speech.onerror = () => finish(false);
    synth.cancel();
    setTimeout(() => {
      try {
        synth.speak(speech);
      } catch {
        finish(false);
      }
    }, 0);
    setTimeout(() => finish(true), 1200);
  });
}
function googleSpeech(text, lang) {
  const audio = new Audio(ttsURL(text, lang));
  audio.preload = 'auto';
  audio.playsInline = true;
  // Resolve once playback starts rather than once it ends, so a slow or
  // stalled network stream can't hang the caller.
  return audio.play();
}
export async function speak(text, lang) {
  const engines = isMobileBrowser()
    ? [nativeSpeech, googleSpeech]
    : [googleSpeech, nativeSpeech];
  for (const engine of engines) {
    try {
      await engine(text, lang);
      return;
    } catch {}
  }
  throw new Error('Audio Unavailable');
}
