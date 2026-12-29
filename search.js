// The search engine is independent of the DOM. Run its tests with node --test.
const CompanySearch = (() => {
  'use strict';
  const MAX_LENGTH = 120;

  function normalise(value) {
    return String(value).normalize('NFKD').toLowerCase()
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ').trim()
      .replace(/pvt\s*ltd$/, 'private limited')
      .replace(/\b(pvt|priv)\b/g, 'private')
      .replace(/\bltd\b/g, 'limited');
  }

  function prepareName(value) {
    const text = normalise(value);
    const base = text.replace(/ (?:private )?limited$/, '');
    return {
      text,
      compact: text.replaceAll(' ', ''),
      rawKey: value.toLowerCase().replace(/[^a-z0-9]/g, ''),
      abbreviated: text.replace(/private limited$/, 'pvtltd').replace(/limited$/, 'ltd').replaceAll(' ', ''),
      base: base.replaceAll(' ', ''),
      words: text.split(' ')
    };
  }

  function buildIndex(records) {
    return records.map(company => ({
      company,
      current: prepareName(company.name),
      former: company.old_name ? prepareName(company.old_name) : null
    }));
  }

  // Bounded edit distance. Inserting, deleting, replacing or swapping two
  // adjacent characters costs one. Only the previous two rows are needed.
  function distance(a, b, limit) {
    if (a === b) return 0;
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let previous = Array.from({length: b.length + 1}, (_, i) => i);
    let older;
    for (let i = 1; i <= a.length; i++) {
      const row = [i];
      let smallest = i;
      for (let j = 1; j <= b.length; j++) {
        const changed = a[i - 1] === b[j - 1] ? 0 : 1;
        row[j] = Math.min(row[j - 1] + 1, previous[j] + 1, previous[j - 1] + changed);
        if (i > 1 && j > 1 && a[i-1] === b[j-2] && a[i-2] === b[j-1]) {
          row[j] = Math.min(row[j], older[j - 2] + 1);
        }
        smallest = Math.min(smallest, row[j]);
      }
      if (smallest > limit) return limit + 1;
      older = previous;
      previous = row;
    }
    return previous[b.length];
  }

  // A short prefix is useful but a fuzzy one-letter query is noise.
  function wordCost(part, word) {
    if (part === word) return 0;
    if (word.startsWith(part)) return 1;
    if (part.length < 4) return Infinity;
    const limit = part.length >= 6 && word.length >= 6 ? 2 : 1;
    const edits = distance(part, word, limit);
    return edits <= limit ? 3 + edits : Infinity;
  }

  // Lower scores rank higher. We keep "India" and the legal form in the
  // original key to distinguish neighbouring records with different names.
  function nameScore(query, name) {
    if (!name) return Infinity;
    if (name.text === query.text) return 0;
    if (name.compact === query.compact) return 1;
    if (name.base === query.compact) return 2;
    if (name.compact.startsWith(query.compact)) return 4;
    if (query.compact.length >= 2 && name.compact.includes(query.compact)) return 6;

    // Match complete query words, including reordered words, to distinct tokens.
    let best = Infinity;
    if (query.words.length <= name.words.length) {
      const available = name.words.slice();
      let cost = 0;
      for (const part of query.words) {
        const costs = available.map(word => wordCost(part, word));
        const minimum = Math.min(...costs);
        if (minimum === Infinity) { cost = Infinity; break; }
        available.splice(costs.indexOf(minimum), 1);
        cost += minimum;
      }
      if (cost < Infinity) best = 8 + cost + available.length * 0.1;
    }

    // Also support a misspelled name pasted without spaces.
    if (query.compact.length >= 5) {
      const limit = query.compact.length >= 8 ? 2 : 1;
      for (const key of [name.base, name.compact]) {
        const edits = distance(query.compact, key, limit);
        if (edits <= limit) best = Math.min(best, 10 + edits);
      }
    }
    // Compare the abbreviated spelling as typed too. Expanding only part
    // of a damaged suffix (for example "Pv Ltd") can hide a one-letter error.
    if (query.rawKey.length >= 7 && distance(query.rawKey, name.abbreviated, 1) <= 1) {
      best = Math.min(best, 11);
    }
    return best;
  }

  function matchNumber(query, cin) {
    if (cin === query) return {score: 0, kind: 'number'};
    if (query.length >= 3 && cin.includes(query)) return {score: 2, kind: 'part-number'};
    if (query.length >= 20 && query.length <= 22 && distance(query, cin, 1) === 1) {
      return {score: 10, kind: 'similar-number'};
    }
    return null;
  }

  function matchName(query, record) {
    const current = nameScore(query, record.current);
    const former = nameScore(query, record.former);
    if (current === Infinity && former === Infinity) return null;
    const old = former < current;
    const score = old ? former : current;
    return {
      score: score + (old ? 0.45 : 0),
      kind: old ? 'former' : 'current',
      fuzzy: score >= 11
    };
  }

  function sortResults(hits, order) {
    hits.sort((left, right) => {
      const a = left.company;
      const b = right.company;
      const newest = b.incorporated.localeCompare(a.incorporated);
      const byName = a.name.localeCompare(b.name, 'en-IN');
      let first = left.score - right.score;
      if (order === 'name') first = byName;
      if (order === 'newest') first = newest;
      if (order === 'oldest') first = -newest;
      if (order === 'capital') first = b.paid_up_capital_inr - a.paid_up_capital_inr;
      return first || newest || byName || a.company_number.localeCompare(b.company_number);
    });
    return hits;
  }

  function search(index, options = {}) {
    const {text = '', state = '', status = '', order = 'relevance', saved = null} = options;
    function invalid(message) { return {hits: [], error: message, unfiltered: 0}; }
    if (text.length > MAX_LENGTH) return invalid('Use up to 120 characters. Try just the first part of the name or the company number.');
    const raw = text.trim();
    const query = prepareName(raw);
    if (raw && !query.text) return invalid('Enter a name or a company number using letters or digits.');
    const number = query.compact.toUpperCase();
    const isNumber = /\d/.test(number) && (/^U\d/.test(number) || /\d.*\d/.test(number) || /^\d+$/.test(number));
    if (isNumber && number.length < 3) return invalid('Type at least 3 characters of the company number.');
    const hits = [];
    let unfiltered = 0;
    for (const record of index) {
      const c = record.company;
      if (saved && !saved.has(c.company_number)) continue;
      let result;
      if (!raw) result = {score: 0, kind: 'browse'};
      else result = isNumber ? matchNumber(number, c.company_number) : matchName(query, record);
      if (!result) continue;
      unfiltered++;
      if (state && state !== c.state) continue;
      if (status && status !== c.status) continue;
      hits.push({company: c, ...result});
    }
    return {hits: sortResults(hits, order), error: '', unfiltered};
  }

  return {buildIndex, search, normalise, distance, MAX_LENGTH};
})();
if (typeof module !== 'undefined') module.exports = CompanySearch;
