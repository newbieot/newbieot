// ==UserScript==
// @name         L.3 | Cek resi massal
// @namespace    local.mile.l3
// @version      1.0.1
// @description  Buka L.3 dengan daftar resi, kantor, dan periode pilihan.
// @match        https://board.mile.app/app/kibana*
// @run-at       document-idle
// @grant        none
// @noframes
// ==/UserScript==

(() => {
  'use strict';
  const route = '#/dashboard/900393b0-cce6-11eb-b616-19e4862faa1d';
  const index = '8ad81d90-bfbf-11eb-b616-19e4862faa1d';
  const state = "('$state':(store:appState),meta:(";
  const defaults = [
    state + "alias:Cancel,disabled:!f,index:'" + index + "',key:connote.connote_state.keyword,negate:!t,params:!(CANCEL,PENDING),type:phrases,value:'CANCEL,%20PENDING'),query:(bool:(minimum_should_match:1,should:!((match_phrase:(connote.connote_state.keyword:CANCEL)),(match_phrase:(connote.connote_state.keyword:PENDING))))))",
    state + "alias:Retur,disabled:!f,index:'" + index + "',key:connote.connote_service.keyword,negate:!t,params:(query:RETURN),type:phrase,value:RETURN),query:(match:(connote.connote_service.keyword:(query:RETURN,type:phrase))))"
  ];

  function phrase(field, value, control, pattern) {
    const quoted = "'" + value + "'";
    return state + "alias:!n,controlledBy:'" + control + "',disabled:!f,index:'" + pattern +
      "',key:" + field + ",negate:!f,params:(query:" + quoted + "),type:phrase,value:" +
      quoted + "),query:(match:(" + field + ":(query:" + quoted + ",type:phrase))))";
  }

  function parseList(text) {
    const tokens = text.toUpperCase().split(/[\s,;|"']+/).filter(Boolean);
    const invalid = tokens.find(code => !/^[A-Z0-9][A-Z0-9_-]*$/.test(code));
    if (invalid) throw Error('Periksa isi kolom resi — ' + invalid.slice(0, 32));
    return [...new Set(tokens)];
  }

  function buildLink(codes, office, customer, period, start, end, exclude) {
    if (!codes.length) throw Error('Tempel minimal satu resi.');
    if (office && !/^\d{5}$/.test(office)) throw Error('NOPEN harus 5 digit atau kosong.');
    if (customer && !/^[A-Z0-9_-]+$/.test(customer)) throw Error('Periksa kode korporat.');
    const filters = exclude ? [...defaults] : [];
    if (office) filters.push(phrase('location_data_created.custom_field.nokprk.keyword',
      office, '1675924378120', '25ba0910-2581-11eb-ad9b-9939de9bd8e4'));
    if (customer) filters.push(phrase('customer_code.keyword', customer, '1623990867900', index));
    let time = 'from:now-' + period + ',to:now';
    if (period === 'manual') {
      if (!start || !end || start > end) throw Error('Periksa tanggal awal dan akhir.');
      const first = new Date(start + 'T00:00:00').toISOString();
      const last = new Date(end + 'T23:59:59.999').toISOString();
      time = "from:'" + first + "',to:'" + last + "'";
    }
    const kql = 'connote.connote_code.keyword: ("' + codes.join('" OR "') + '")';
    const globalState = '(filters:!(),refreshInterval:(pause:!t,value:0),time:(' + time + '))';
    const appState = "(description:'',filters:!(" + filters.join(',') +
      "),query:(language:kuery,query:'" + encodeURIComponent(kql).replace(/%3A/g, ':') +
      "'),viewMode:view)";
    return route + '?_g=' + globalState + '&_a=' + appState;
  }

  const host = document.createElement('div');
  const root = host.attachShadow({mode:'open'});
  root.innerHTML = `
    <style>
      :host {all:initial;position:fixed;bottom:18px;right:18px;z-index:2147483646;
        font:14px/1.45 system-ui,sans-serif;color:#183249}
      * {box-sizing:border-box}
      form {background:white;border:1px solid #c5d4df;border-radius:16px;padding:18px;
        width:min(390px,92vw);max-height:88vh;overflow:auto;box-shadow:0 10px 38px #12345238}
      header,.pair,footer {display:flex;align-items:center;justify-content:space-between;gap:12px}
      strong {font-size:18px}
      label {display:block;flex:1;min-width:0;margin-top:12px;font-weight:600}
      input,textarea,select,button {font:inherit;border-radius:8px;padding:9px}
      input:not([type=checkbox]),select,textarea {background:white;color:#15314d;width:100%;
        font-weight:400;border:1px solid #a8bdca;margin-top:4px}
      textarea {resize:vertical;min-height:95px;font:13px/1.5 monospace}
      button {border:0;background:#075da7;color:white;cursor:pointer;font-weight:600;padding:10px 15px}
      button:hover {filter:brightness(.9)}
      button[type=button] {background:#edf4fa;color:#164c78}
      #open {box-shadow:0 3px 14px #00274938;background:#075da7;color:white}
      p,output {display:block;font-size:13px;color:#496174;margin:6px 0}
      output[role=alert] {color:#ae2919}
      footer {margin-top:14px}
      [hidden] {display:none!important}
    </style>
    <button id="open" type="button">Cek resi L.3</button>
    <form hidden>
      <header><strong>Cek resi L.3</strong><button type="button" id="close" aria-label="Tutup">✕</button></header>
      <label>Daftar resi<textarea id="list" rows="6" spellcheck="false" placeholder="Tempel kolom resi dari Excel atau Sheets"></textarea></label>
      <output id="count" aria-live="polite"></output>
      <div class="pair">
        <label>NOPEN KPRK<input id="office" inputmode="numeric" placeholder="Semua"></label>
        <label>Kode korporat<input id="customer" placeholder="Semua"></label>
      </div>
      <label>Periode kiriman<select id="period">
        <option value="1y">Tanggal tidak diketahui · 1 tahun terakhir</option>
        <option value="30d">30 hari terakhir</option><option value="90d">90 hari terakhir</option>
        <option value="2y">2 tahun terakhir</option><option value="manual">Pilih tanggal sendiri</option>
      </select></label>
      <div class="pair" id="dates" hidden><label>Dari<input type="date" id="start"></label>
        <label>Sampai<input type="date" id="end"></label></div>
      <label><input type="checkbox" id="exclude" checked> Kecualikan CANCEL, PENDING, dan RETURN</label>
      <p>Filter tab ini akan diganti. Jika hasil kurang, cek peringatan Kibana, perluas periode, atau kosongkan NOPEN.</p>
      <output id="error" role="alert"></output>
      <footer><button type="button" id="clear">Hapus daftar</button><button type="submit">Terapkan di L.3</button></footer>
    </form>`;
  const get = id => root.getElementById(id);
  const form = root.querySelector('form');
  const list = get('list');
  function activeFilter(field) {
    for (const button of document.querySelectorAll('button[aria-label="Delete"]')) {
      const label = button.parentElement.innerText.trim();
      if (label.startsWith(field + ': ')) return label.slice(field.length + 2).trim();
    }
    return '';
  }

  function toggle(open) {
    if (open && !form.dataset.initialized) {
      get('office').value = activeFilter('location_data_created.custom_field.nokprk.keyword');
      get('customer').value = activeFilter('customer_code.keyword');
      form.dataset.initialized = 'true';
    }
    form.hidden = !open;
    get('open').hidden = open;
    if (open) list.focus();
  }
  function updateCount() {
    get('error').textContent = '';
    try {
      get('count').textContent = parseList(list.value).length + ' resi unik';
    } catch (error) {
      get('count').textContent = '';
      get('error').textContent = error.message;
    }
  }
  get('open').onclick = () => toggle(true);
  get('close').onclick = () => toggle(false);
  get('period').onchange = () => { get('dates').hidden = get('period').value !== 'manual'; };
  get('clear').onclick = () => {
    list.value = '';
    updateCount();
    list.focus();
  };
  list.oninput = updateCount;
  form.onsubmit = event => {
    event.preventDefault();
    try {
      const hash = buildLink(parseList(list.value), get('office').value.trim(),
        get('customer').value.trim().toUpperCase(), get('period').value,
        get('start').value, get('end').value, get('exclude').checked);
      toggle(false);
      if (location.hash === hash) location.reload();
      else location.hash = hash;
    } catch (error) {
      get('error').textContent = error.message;
    }
  };
  function mount() {
    if (location.hash.split('?')[0] === route) {
      if (!host.isConnected) document.body.append(host);
    } else host.remove();
  }
  window.addEventListener('hashchange', mount);
  window.addEventListener('popstate', mount);
  setInterval(mount, 1200);
  mount();
})();
