(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const input = $('query');
  const state = $('state');
  const status = $('status');
  const sort = $('sort');
  const list = $('companies');
  const details = $('details');
  const tips = $('tips');
  const storageKey = 'filesure.saved.v1';
  const perPage = 10;
  const money = new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 0
  });
  const dateFormat = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  });
  const dateText = iso => dateFormat.format(new Date(iso + 'T00:00:00Z'));
  let savedOnly = false;
  let page = 1;
  let hits = [];
  let alertTimer;
  let persistent = true;

  function element(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function icon(name) {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    const use = document.createElementNS(ns, 'use');
    svg.setAttribute('class', 'icon');
    svg.setAttribute('aria-hidden', 'true');
    use.setAttribute('href', '#i-' + name);
    svg.append(use);
    return svg;
  }

  function button(label, cls, click, symbol) {
    const b = element('button', cls);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    if (symbol) {
      b.append(icon(symbol));
      b.title = label;
    } else b.textContent = label;
    b.addEventListener('click', click);
    return b;
  }

  function toast(message) {
    clearTimeout(alertTimer);
    const node = $('toast');
    (document.querySelector('dialog[open]') || document.body).append(node);
    node.textContent = message;
    node.hidden = false;
    alertTimer = setTimeout(() => { node.hidden = true; }, 2200);
  }

  if (typeof companyRows === 'undefined' || typeof CompanySearch === 'undefined' || !companyRows.length) {
    $('result-count').textContent = 'Directory unavailable';
    $('list').hidden = $('sort-label').hidden = true;
    $('empty-title').textContent = 'Could not load the company list';
    $('empty-body').textContent = 'Reload the page. If you opened a download, extract the entire project folder first.';
    $('empty').hidden = false;
    $('recover').textContent = 'Reload';
    $('recover').onclick = () => location.reload();
    $('search-form').onsubmit = e => e.preventDefault();
    return;
  }

  const index = CompanySearch.buildIndex(companyRows);
  const byNumber = new Map(companyRows.map(row => [row.company_number, row]));
  const saved = new Set();
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) || '[]');
    if (Array.isArray(stored)) stored.filter(id => byNumber.has(id)).forEach(id => saved.add(id));
  } catch { persistent = false; }

  function fillChoices(select, field) {
    const values = [...new Set(companyRows.map(c => c[field]))].sort();
    values.forEach(value => select.add(new Option(value, value)));
  }
  fillChoices(state, 'state');
  fillChoices(status, 'status');

  function updateBookmarks() {
    $('saved-count').textContent = saved.size;
    $('saved-count').hidden = !saved.size;
    $('saved').setAttribute('aria-pressed', String(savedOnly));
    document.querySelectorAll('[data-save]').forEach(b => {
      const id = b.dataset.save;
      const isSaved = saved.has(id);
      const label = isSaved ? 'Remove from saved' : 'Save company';
      b.setAttribute('aria-pressed', String(isSaved));
      b.setAttribute('aria-label', label + ' · ' + byNumber.get(id).name + ' · ' + id);
      b.title = label;
      if (b.lastElementChild.tagName === 'SPAN') b.lastElementChild.textContent = label;
    });
  }

  function saveButton(c, full = false) {
    const id = c.company_number;
    const b = button('Save company', full ? 'secondary' : 'square bookmark', () => {
      const removing = saved.has(id);
      if (removing) saved.delete(id);
      else saved.add(id);
      try { localStorage.setItem(storageKey, JSON.stringify([...saved])); }
      catch { persistent = false; }
      if (savedOnly) {
        const position = [...list.querySelectorAll('[data-save]')].indexOf(b);
        render();
        if (position >= 0) {
          const buttons = list.querySelectorAll('[data-save]');
          (buttons[Math.min(position, buttons.length - 1)] || $('saved')).focus({preventScroll:true});
        }
      }
      updateBookmarks();
      toast(removing ? 'Removed from saved' : persistent ? 'Saved in this browser' : 'Saved for this session');
    }, 'save');
    b.dataset.save = id;
    if (full) b.append(element('span', '', 'Save company'));
    return b;
  }

  // Keep the number selectable when the clipboard API is unavailable.
  function numberLine(c) {
    const line = element('div', 'copyline');
    const number = element('span', '', c.company_number);
    const copy = button('Copy CIN ' + c.company_number, 'copy', async () => {
      try {
        await navigator.clipboard.writeText(c.company_number);
      } catch {
        const range = document.createRange();
        range.selectNodeContents(number);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        let copied = false;
        try { copied = document.execCommand('copy'); } catch { /* Selection is still available. */ }
        if (!copied) { toast('CIN selected. Use Copy on your device.'); return; }
        selection.removeAllRanges();
      }
      copy.replaceChildren(icon('check'));
      copy.classList.add('done');
      toast('Company number copied');
      setTimeout(() => {
        copy.replaceChildren(icon('copy'));
        copy.classList.remove('done');
      }, 1800);
    }, 'copy');
    line.append(number, copy);
    return line;
  }

  const sectors = {
    Electricals: 'bolt', Healthcare:'health', Software:'code', Foods:'food', Agro:'leaf',
    Steels:'steel', Trading:'trade', Packaging:'box', Chemicals:'lab', Logistics:'truck',
    Textiles:'textile', Infra:'building'
  };

  function sector(c) {
    const key = sectors[c.name.split(' ')[1]] || 'building';
    const square = element('span','sector s-' + key);
    square.append(icon(key));
    return square;
  }

  function badge(c) {
    return element('span', 'badge ' + c.status.toLowerCase().replaceAll(' ', '-'), c.status);
  }

  // Preserve the original spelling and never interpret search input as HTML.
  function highlight(parent, label) {
    const phrase = input.value.trim().replace(/\s+/g, ' ');
    const start = label.toLowerCase().indexOf(phrase.toLowerCase());
    if (phrase.length < 2 || start < 0) { parent.append(label); return; }
    const end = start + phrase.length;
    parent.append(label.slice(0,start), element('mark', '', label.slice(start, end)), label.slice(end));
  }

  function showCompany(c) {
    const box = $('company-info');
    const title = element('h2', '', c.name);
    title.id = 'company-title';
    box.replaceChildren(sector(c), title);
    if (c.old_name) box.append(element('p', 'former', 'Formerly ' + c.old_name));
    const fields = element('dl');
    for (const [label, value] of [
      ['CIN', numberLine(c)], ['State', c.state], ['Status', badge(c)],
      ['Incorporated', dateText(c.incorporated)], ['Paid-up capital', money.format(c.paid_up_capital_inr)]
    ]) {
      const pair = element('div');
      const valueNode = element('dd');
      valueNode.append(value);
      pair.append(element('dt', '', label), valueNode);
      fields.append(pair);
    }
    box.append(fields, saveButton(c, true));
    updateBookmarks();
    details.showModal();
  }

  function companyRow(hit) {
    const c = hit.company;
    const row = element('div', 'row record');
    row.setAttribute('role','row');
    function cell(cls, value, mobileLabel) {
      const node = element('div', cls);
      node.setAttribute('role', 'cell');
      if (mobileLabel) node.append(element('span', 'mobile-label', mobileLabel));
      node.append(value);
      row.append(node);
      return node;
    }
    const copy = element('div', 'company-copy');
    const title = element('button', 'name');
    title.type = 'button';
    title.setAttribute('aria-haspopup','dialog');
    title.setAttribute('aria-label', 'View ' + c.name + ' · ' + c.company_number);
    highlight(title, c.name);
    title.onclick = () => showCompany(c);
    copy.append(title);
    if (c.old_name) {
      const old = element('div','former' + (hit.kind === 'former' ? ' matched' : ''), 'Formerly ');
      highlight(old, c.old_name);
      copy.append(old);
    }
    if (hit.kind === 'similar-number') {
      copy.append(element('div', 'match-reason', 'Possible match · Verify the CIN'));
    } else if (hit.kind === 'part-number') {
      copy.append(element('div', 'match-reason', 'Partial CIN match'));
    } else if (hit.fuzzy) {
      copy.append(element('div', 'match-reason', hit.kind === 'former' ? 'Similar former name' : 'Similar spelling'));
    }
    copy.append(numberLine(c));
    cell('name-cell', sector(c)).append(copy);
    cell('place',c.state);
    cell('standing',badge(c));
    cell('date',dateText(c.incorporated),'Incorporated');
    cell('amount',money.format(c.paid_up_capital_inr),'Paid-up capital');
    cell('save-wrap',saveButton(c));
    row.onclick = event => {
      if (event.target.closest('button, .copyline') || window.getSelection()?.toString()) return;
      title.focus({preventScroll:true});
      showCompany(c);
    };
    return row;
  }

  function pagination(last) {
    const nav = $('pages');
    nav.hidden = last <= 1;
    if (nav.hidden) return;
    const first = (page - 1) * perPage + 1;
    const end = Math.min(page * perPage, hits.length);
    const group = element('div','paging');
    function addPage(target, label, extra = '') {
      const b = button(label, extra, () => {
        page = target;
        showPage();
        $('result-count').focus({preventScroll:true});
        document.querySelector('.directory').scrollIntoView({block:'start'});
      });
      b.disabled = target < 1 || target > last;
      if (label === String(target)) {
        b.setAttribute('aria-label','Page ' + target);
        if (page === target) b.setAttribute('aria-current','page');
      }
      group.append(b);
    }
    addPage(page-1,'Previous');
    let previous = 0;
    for (let p = 1; p <= last; p++) {
      if (p !== 1 && p !== last && Math.abs(p - page) > 1) continue;
      if (previous && p - previous > 1) group.append(element('span','compact','…'));
      const cls = p !== 1 && p !== last && p !== page ? 'optional' : '';
      addPage(p, String(p), cls);
      previous = p;
    }
    addPage(page+1,'Next');
    nav.replaceChildren(element('span','', first + '–' + end + ' of ' + hits.length + ' companies'),group);
  }

  function showPage() {
    const last = Math.max(1,Math.ceil(hits.length/perPage));
    page = Math.max(1, Math.min(page,last));
    list.replaceChildren(...hits.slice((page-1)*perPage, page*perPage).map(companyRow));
    pagination(last);
    updateBookmarks();
  }

  function showEmpty(result) {
    let title = 'No companies found';
    let body = 'Check the spelling, try a shorter name or enter the company number.';
    let action = 'Clear search';
    let recover = () => { input.value = ''; runSearch(); input.focus(); };
    let symbol = 'empty';
    if (savedOnly && !saved.size) {
      title = 'No saved companies yet';
      body = 'Select the bookmark beside a company to keep it here in this browser.';
      symbol = 'save';
      action = 'Browse companies';
      recover = () => switchView(false);
    } else if (result.error) {
      title = 'Check your search';
      body = result.error;
    } else if (result.unfiltered && (state.value || status.value)) {
      body = 'Your filters hide ' + result.unfiltered + (result.unfiltered === 1 ? ' matching company.' : ' matching companies.');
      action = 'Clear filters';
      recover = () => { state.value = status.value = ''; runSearch(); input.focus(); };
    } else if (savedOnly) {
      title = 'No saved companies match';
      body = 'Try searching across the full directory.';
      action = 'Search all companies';
      recover = () => { savedOnly = false; runSearch(); };
    }
    $('empty-symbol').setAttribute('href','#i-' + symbol);
    $('empty-title').textContent = title;
    $('empty-body').textContent = body;
    $('recover').textContent = action;
    $('recover').onclick = recover;
  }

  function render() {
    const hasText = Boolean(input.value.trim());
    const chosen = [state,status].filter(control => control.value);
    $('clear-query').hidden = !input.value;
    $('reset').hidden = !chosen.length && !input.value;
    $('sort-text').textContent = sort.selectedOptions[0].textContent;
    $('page-title').textContent = savedOnly ? 'Saved companies' : 'Company search';
    $('intro-text').textContent = savedOnly ? 'Search the companies bookmarked in this browser.' : 'Find a company by its current name, former name or CIN.';
    const filterList = $('active-filters');
    filterList.hidden = !chosen.length;
    filterList.replaceChildren();
    for (const control of [state,status]) {
      control.classList.toggle('selected',Boolean(control.value));
      if (!control.value) continue;
      const chip = button('Remove ' + control.value, '', () => {
        control.value = '';
        runSearch();
        control.focus();
      }, 'close');
      chip.prepend(control.value);
      filterList.append(chip);
    }
    const result = CompanySearch.search(index, {
      text:input.value, state:state.value, status:status.value,
      order:sort.value, saved:savedOnly ? saved : null
    });
    hits = result.hits;
    const noun = hits.length === 1 ? 'company' : 'companies';
    $('result-count').textContent = result.error ? 'Search results' : hits.length + ' ' + noun;
    $('empty').hidden = hits.length > 0;
    $('list').hidden = !hits.length;
    $('sort-label').hidden = hits.length < 2;
    input.setAttribute('aria-invalid', String(Boolean(result.error)));
    if (result.error) input.setAttribute('aria-describedby','empty-body');
    else input.removeAttribute('aria-describedby');
    if (!hits.length) showEmpty(result);
    if (hasText) document.title = 'Search results · FileSure';
    else document.title = $('page-title').textContent + ' · FileSure';
    showPage();
  }

  function runSearch() {
    page = 1;
    // A name search starts with the strongest match. Browsing starts with recent records.
    if (input.value.trim() && !runSearch.wasTyping) sort.value = 'relevance';
    if (!input.value.trim() && sort.value === 'relevance') sort.value = 'newest';
    runSearch.wasTyping = Boolean(input.value.trim());
    render();
  }

  function switchView(onlySaved) {
    savedOnly = onlySaved;
    input.value = state.value = status.value = '';
    sort.value = 'newest';
    runSearch();
  }

  input.addEventListener('input', runSearch);
  input.addEventListener('keydown', e => {
    if (e.key === 'Escape') { e.preventDefault(); input.value = ''; runSearch(); }
  });
  $('result-count').tabIndex = -1;
  $('search-form').onsubmit = e => {
    e.preventDefault();
    runSearch();
    input.blur();
    if (window.innerWidth <= 560) document.querySelector('.directory').scrollIntoView({block:'start'});
  };
  state.onchange = status.onchange = sort.onchange = runSearch;
  $('clear-query').onclick = () => { input.value = ''; runSearch(); input.focus(); };
  $('reset').onclick = () => { switchView(savedOnly); input.focus(); };
  $('saved').onclick = () => switchView(!savedOnly);
  $('tips-open').onclick = () => tips.showModal();
  document.querySelectorAll('dialog').forEach(dialog => {
    dialog.querySelector('.close').onclick = () => dialog.close();
    dialog.addEventListener('click', event => {
      if (event.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
    });
    dialog.addEventListener('close', () => {
      $('toast').hidden = true;
      document.body.append($('toast'));
      if (dialog === details) $('company-info').replaceChildren();
    });
  });
  document.querySelectorAll('[data-example]').forEach(b => {
    b.onclick = () => {
      tips.close();
      savedOnly = false;
      input.value = b.dataset.example;
      state.value = b.dataset.state || '';
      status.value = b.dataset.status || '';
      sort.value = 'relevance';
      runSearch();
    };
  });
  runSearch();
})();
