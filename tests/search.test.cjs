const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const base = path.resolve(__dirname, '..');
const web = fs.existsSync(path.join(base, 'dist/search.js')) ? path.join(base, 'dist') : base;
const data = require(path.join(web, 'companies.js'));
const api = require(path.join(web, 'search.js'));
const index = api.buildIndex(data);
const find = (text, filters = {}) => api.search(index, {text, ...filters}).hits;
const ids = hits => hits.map(hit => hit.company.company_number);
const example = 'U91543WB1991PTC100411';

test('the full directory is available on first load', () => {
  assert.equal(data.length, 600);
  assert.equal(new Set(ids(find(''))).size, 600);
  assert.equal(new Set(data.map(row => row.name)).size, 424);
  assert.equal(data.filter(row => row.old_name).length, 90);
  assert.equal(find('     ').length, 600);
  assert.equal(find('')[0].company.incorporated, '2024-12-17');
});

test('each of the 600 exact company numbers returns only that row', () => {
  for (const c of data) assert.deepEqual(ids(find(c.company_number.toLowerCase())), [c.company_number]);
});

test('every full current name ranks all its exact namesakes above less precise hits', () => {
  for (const name of new Set(data.map(c => c.name))) {
    const expected = data.filter(c => api.normalise(c.name) === api.normalise(name)).map(c => c.company_number);
    const hits = find(name);
    assert.deepEqual(ids(hits.slice(0, expected.length)).sort(), expected.sort(), name);
  }
});

test('all 90 former names identify the correct current companies, including collisions', () => {
  for (const c of data.filter(c => c.old_name)) {
    const hit = find(c.old_name).find(x => x.company.company_number === c.company_number);
    assert.ok(hit, c.old_name);
    assert.equal(hit.kind, 'former', c.old_name);
    assert.ok(hit.score < 1);
  }
});

test('identical company names and states remain separate records', () => {
  const twins = find('Manthan Logistics', {state: 'Telangana', status:'Active'});
  assert.deepEqual(ids(twins).sort(), ['U16488TG1997PTC100685', 'U98736TG2000PTC157129']);
  assert.notEqual(twins[0].company.incorporated, twins[1].company.incorporated);
  const namesakes = find('Manthan Logistics Pvt Ltd');
  assert.equal(namesakes.filter(hit => hit.score === 0).length, 5);
  assert.equal(ids(find('Manthan Logistics India Private Limited'))[0], 'U42931RJ2008PTC175761');
});

test('current and former matches coexist without duplicate rows', () => {
  const hits = find('Harbourly Electricals Private Limited');
  assert.equal(hits[0].kind, 'current');
  assert.ok(hits.some(hit => hit.kind === 'former' && hit.company.company_number === 'U16488TG1997PTC100685'));
  assert.equal(new Set(ids(hits)).size, hits.length);
});

test('spaces, abbreviations, punctuation, partial words and parentheses', () => {
  for (const q of ['  eVERLine  FOODs  ', 'Everline Foods Pvt. Ltd.', 'everlinefoodspvtltd', 'Everline Foods Private Limited', 'Everline Foo']) {
    assert.equal(ids(find(q))[0], example, q);
  }
  assert.equal(ids(find('Girnar Infra India Ltd'))[0], 'U75355DL2019PLC103562');
  assert.ok(ids(find('Agro Quillon')).includes(example));
  assert.deepEqual(ids(find('QuillonAgroIndiaPrivateLimited')).slice(0, 2).sort(), ['U63545DL2023PTC158499', example]);
});

test('transpositions, additions, deletions, substitutions and former-name errors', () => {
  for (const q of ['Manthn Logistics', 'Manhtan Logistics', 'Manthann Logistcs', 'Manthen Logistics', 'ManthanLogistcs']) {
    assert.ok(ids(find(q)).includes('U16488TG1997PTC100685'), q);
  }
  assert.equal(find('Manthn Logistics')[0].fuzzy, true);
  assert.equal(ids(find('Everlien Fooods Pvt Ltd'))[0], example);
  const twins = ids(find('Quilon Agro India Pvt Ltd'));
  assert.deepEqual(twins.slice(0, 2).sort(), ['U63545DL2023PTC158499', example]);
  assert.ok(ids(find('Qulion Agro')).includes(example));
});

test('number formatting, partial number and explicit approximate-number label', () => {
  assert.deepEqual(ids(find('u91543-wb 1991 ptc 100411')), [example]);
  assert.ok(ids(find('100411')).includes(example));
  for (const q of ['U91543WB1991PTC100412','U91543WB1991PTC10411','U95143WB1991PTC100411']) {
    assert.equal(find(q)[0].kind, 'similar-number');
    assert.equal(ids(find(q))[0], example);
  }
  assert.deepEqual(find('U91543WB1991PTC900499'), []);
});

test('each state and status combination agrees with the original rows', () => {
  for (const state of new Set(data.map(c => c.state))) {
    for (const status of new Set(data.map(c => c.status))) {
      const expected = data.filter(c => c.state === state && c.status === status);
      assert.deepEqual(ids(find('', {state,status})).sort(), expected.map(c => c.company_number).sort());
    }
  }
  assert.equal(find('', {state:'Tamil Nadu',status:'Active'}).length, 35);
  const noState = api.search(index, {text:'everline foods',state:'Delhi'});
  assert.equal(noState.hits.length, 0);
  assert.equal(noState.unfiltered, 1);
});

test('saved records filter by unique number and still obey the search and filters', () => {
  const saved = new Set([example]);
  assert.deepEqual(ids(find('',{saved})), [example]);
  assert.deepEqual(ids(find('Everline',{saved})), [example]);
  assert.deepEqual(ids(find('',{saved,state:'Tamil Nadu'})), []);
  assert.deepEqual(find('',{saved:new Set()}), []);
});

test('noisy and long queries return clear outcomes and do not pollute the next search', () => {
  assert.deepEqual(find('zzxxqqww'), []);
  for (const text of ['$$##!!', 'x'.repeat(10000), '42']) {
    const result = api.search(index, {text});
    assert.ok(result.error);
    assert.equal(result.hits.length, 0);
  }
  assert.deepEqual(ids(find(example)), [example]);
});

test('sort orders are stable for names, dates and amounts', () => {
  const newest = find('', {order:'newest'});
  const oldest = find('', {order:'oldest'});
  const capital = find('', {order:'capital'});
  const names = find('', {order:'name'});
  for (let i=1;i<data.length;i++) {
    assert.ok(newest[i-1].company.incorporated >= newest[i].company.incorporated);
    assert.ok(oldest[i-1].company.incorporated <= oldest[i].company.incorporated);
    assert.ok(capital[i-1].company.paid_up_capital_inr >= capital[i].company.paid_up_capital_inr);
    assert.ok(names[i-1].company.name.localeCompare(names[i].company.name,'en-IN') <= 0);
  }
});

test('a one-letter deletion anywhere in any current or former name still matches its own record', () => {
  // Isolate each row to test match eligibility. Ordering is tested on the full index above.
  let count = 0;
  for (const record of index) {
    for (const name of [record.company.name, record.company.old_name]) {
      for (let i = 0; i < name.length; i++) {
        if (!/[a-z]/i.test(name[i])) continue;
        const text = name.slice(0, i) + name.slice(i + 1);
        assert.equal(api.search([record], {text}).hits.length, 1, text);
        count++;
      }
    }
  }
  assert.equal(count, 20643);
});
