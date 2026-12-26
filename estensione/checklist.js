// Edison – Checklist Turno: pulsanti dentro la Checklist Turno di SmartBusiness (aperta dalla pagina principale).
// - prima pagina: sceglie il turno e scrive il nome del manager preso dal lineare di Edison;
// - checklist: imposta le fasce di punta, "Spunta sezione" sui controlli (lo preme il manager), copia le tabelle per l'email.
// Non salva MAI: il pulsante Salva di SmartBusiness lo preme sempre il manager.
(() => {
  if (window.__edisonChecklist) return;
  // si attiva solo dentro SmartBusiness: la pagina stessa o un riquadro aperto da una pagina di SmartBusiness
  const sb = (h) => /(^|\.)smart-business\.info$/i.test(h || '');
  const antenati = (() => { try { return [...(location.ancestorOrigins || [])].map((o) => new URL(o).hostname); } catch (e) { return []; } })();
  const daRef = (() => { try { return document.referrer ? new URL(document.referrer).hostname : ''; } catch (e) { return ''; } })();
  if (!sb(location.hostname) && !antenati.some(sb) && !sb(daRef)) return;
  // gira in tutte le pagine di SmartBusiness, ma si mostra solo nella Checklist Turno
  // (la checklist può essere caricata dentro la pagina principale: indirizzo .../#/dashboards/remote-loader/...)
  const inChecklist = () => window !== window.top && /checklist/i.test(location.href);
  window.__edisonChecklist = true;
  const api = globalThis.browser || globalThis.chrome;
  const FASCE = { A: [12, 13, 14], C: [18, 19, 20] };
  const NOME = { A: 'Apertura', C: 'Chiusura' };
  const due = (n) => String(n).padStart(2, '0');
  const oggi = () => { const d = new Date(); return `${d.getFullYear()}-${due(d.getMonth() + 1)}-${due(d.getDate())}`; };
  const oggiIt = () => oggi().split('-').reverse().join('/');
  const attendi = (ms) => new Promise((r) => setTimeout(r, ms));
  const testo = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  const visibile = (el) => !!(el && el.getClientRects().length);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // cerca anche dentro i componenti "chiusi" della pagina (shadow DOM aperto)
  const ombre = () => { const out = []; const giro = (r) => { for (const el of r.querySelectorAll('*')) if (el.shadowRoot) { out.push(el.shadowRoot); giro(el.shadowRoot); } }; giro(document); return out; };
  const tutti = (sel) => [document, ...ombre()].flatMap((r) => [...r.querySelectorAll(sel)]);
  const nostro = (el) => !!el.closest('#edison-pannello, .edison-spunta');

  let mgr = null;
  const leggiMgr = async () => { try { const s = await api.storage.local.get('mgr'); mgr = s.mgr && s.mgr.iso === oggi() ? s.mgr : null; } catch (e) { mgr = null; } };
  api.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.mgr) leggiMgr().then(disegna); });
  const turno = () => sessionStorage.getItem('edison-turno') || (new Date().getHours() < 15 ? 'A' : 'C');
  const fasceDi = (t) => (mgr && mgr.fasce && Array.isArray(mgr.fasce[t]) && mgr.fasce[t].length ? mgr.fasce[t] : FASCE[t]);
  const fasceTxt = (t) => { const f = fasceDi(t); return `${f[0]}–${f[f.length - 1] + 1}`; };

  // ---------- stile e pannello ----------
  const css = document.createElement('style');
  css.textContent = `#edison-pannello{position:fixed;right:12px;top:12px;z-index:2147483000;width:250px;background:#fff;border:2px solid #1e5631;border-radius:12px;box-shadow:0 6px 24px rgba(0,0,0,.18);font:13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;color:#222}
#edison-pannello .t{display:flex;align-items:center;gap:6px;background:#1e5631;color:#ffcc00;font-weight:700;padding:7px 10px;border-radius:9px 9px 0 0;cursor:pointer}
#edison-pannello .t span{flex:1}#edison-pannello .c{padding:8px 10px;display:flex;flex-direction:column;gap:6px}
#edison-pannello button,.edison-spunta{font:inherit;border:1px solid #1e5631;background:#fff;color:#1e5631;border-radius:8px;padding:6px 8px;cursor:pointer;text-align:left}
#edison-pannello button.p{background:#ffcc00;border-color:#e0b400;color:#222;font-weight:600}
#edison-pannello .m{font-size:12px;color:#555}#edison-pannello .ok{color:#1e7a3a}#edison-pannello .err{color:#b3261e}
#edison-pannello.chiuso .c{display:none}
.edison-spunta{display:inline-block;margin:6px 0 4px 10px;font-size:12px}.edison-spunta.conf{background:#ffcc00;border-color:#e0b400;color:#222}`;
  (document.head || document.documentElement).appendChild(css);
  const pan = document.createElement('div');
  pan.id = 'edison-pannello';
  let modo = '', msg = '', msgTipo = '';
  const avviso = (m, tipo) => { msg = m; msgTipo = tipo || ''; disegna(true); };

  // ---------- campi di SmartBusiness (Angular): scrivere come farebbe una persona ----------
  function scrivi(input, val) {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    input.focus(); set.call(input, val);
    input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true }));
    input.blur();
  }
  const campoManager = () => tutti('input').find((i) => !nostro(i) && /manager/i.test(i.placeholder || '') && visibile(i));
  const pulsanteTurno = (t) => tutti('button, [role=button], [role=radio], .p-togglebutton, .p-selectbutton div')
    .find((b) => !nostro(b) && testo(b) === NOME[t] && visibile(b));
  const tendine = () => tutti('p-select, p-dropdown').filter((s) => !nostro(s) && visibile(s));
  const etichetta = (s) => testo(s.querySelector('.p-select-label, .p-dropdown-label') || s);
  const ORA = /^(\d{1,2})[:.]\d{2}\s*-\s*\d{1,2}[:.]\d{2}/;
  const tabellaDi = (s) => s.closest('table') || tutti('table').find((t) => s.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING);
  const tendineFascia = () => tendine().filter((s) => s.closest('table') || ORA.test(etichetta(s)));
  const paginaChecklist = () => /Previsioni Orarie/i.test(document.body.textContent || '') || tendineFascia().length > 0;

  // SmartBusiness mentre ricarica i numeri blocca le tendine: si aspetta che siano di nuovo libere
  const occupata = (s) => !!(s.matches('.p-disabled, [aria-disabled=true]') || s.querySelector('.p-disabled, [aria-disabled=true], .p-select-loading-icon, .p-dropdown-loading-icon'))
    || tutti('.p-blockui, .p-blockui-mask, .p-progress-spinner, .p-progressspinner, ngx-spinner, .spinner, .loader, .loading').some(visibile);
  const premi = (el) => { const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
    el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new MouseEvent('mousedown', o));
    el.dispatchEvent(new PointerEvent('pointerup', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o)); };
  const opzioni = () => tutti('[role=option]').filter(visibile);
  let diario = '';
  async function scegliFascia(s, ora) {
    const hh = due(ora) + ':';
    for (let k = 0; k < 75 && occupata(s); k++) await attendi(200); // fino a 15 secondi
    if (occupata(s)) { diario = 'tendina bloccata'; return false; }
    const box = s.matches('.p-select, .p-dropdown') ? s : (s.querySelector('.p-select, .p-dropdown') || s);
    for (let prova = 0; prova < 4; prova++) {
      if (!opzioni().length) { (s.querySelector('.p-select-dropdown, .p-dropdown-trigger, .p-select-label, .p-dropdown-label') || box).scrollIntoView({ block: 'center' }); premi(prova % 2 ? box : (box.querySelector('.p-select-label, .p-dropdown-label') || box)); }
      for (let i = 0; i < 10; i++) {
        await attendi(100);
        const opt = opzioni().find((o) => testo(o).startsWith(hh));
        if (opt) { opt.scrollIntoView({ block: 'nearest' }); premi(opt); await attendi(300); return true; }
      }
    }
    diario = opzioni().length ? 'ora ' + hh + '00 non trovata nell\'elenco' : 'l\'elenco non si apre';
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    return false;
  }

  // ---------- prima pagina: turno e nome ----------
  async function compila(t) {
    sessionStorage.setItem('edison-turno', t);
    const b = pulsanteTurno(t);
    if (b) { b.click(); await attendi(200); }
    const nome = mgr ? mgr[t] : '';
    const c = campoManager();
    if (nome && c) { scrivi(c, nome); sessionStorage.setItem('edison-manager', nome); }
    const data = tutti('input').find((i) => !nostro(i) && /^\d{2}\/\d{2}\/\d{4}$/.test(i.value));
    const errori = [!b && 'non trovo il pulsante del turno', nome && !c && 'non trovo il campo Manager'].filter(Boolean);
    if (errori.length) return avviso('⚠️ ' + errori.join(', ') + ': fallo a mano.', 'err');
    avviso((data && data.value !== oggiIt() ? '⚠️ La data non è oggi: controllala. ' : '') + (nome ? '✅ Fatto. Controlla e premi Visualizza.' : '✅ Turno scelto. Il nome scrivilo a mano.'), data && data.value !== oggiIt() ? 'err' : 'ok');
  }

  // ---------- checklist: fasce ----------
  // dopo ogni scelta SmartBusiness ricarica i numeri e ridisegna le tabelle: le tendine vanno ricercate ogni volta
  const oraDi = (s) => { const m = ORA.exec(etichetta(s)); return m ? +m[1] : null; };
  async function tendina(i) { for (let k = 0; k < 40; k++) { const s = tendineFascia()[i]; if (s && s.isConnected) return s; await attendi(200); } return null; }
  async function impostaFasce() {
    const t = turno(), f = fasceDi(t);
    if (!tendineFascia().length) return avviso('⚠️ Non trovo le fasce orarie: sceglile a mano.', 'err');
    let ok = 0, n = 0; diario = '';
    for (let i = 0; i < f.length; i++) {
      avviso(`⏳ Imposto le fasce… (${i + 1} di ${f.length})`);
      let fatto = false;
      for (let tent = 0; tent < 3 && !fatto; tent++) {
        const s = await tendina(i); if (!s) break;
        n = Math.max(n, i + 1);
        if (oraDi(s) === f[i]) { fatto = true; break; }
        await scegliFascia(s, f[i]);
        for (let k = 0; k < 40 && !fatto; k++) { await attendi(200); const x = tendineFascia()[i]; fatto = !!x && oraDi(x) === f[i]; }
        // i numeri nuovi arrivano dopo: prima della fascia seguente si aspetta che la pagina abbia finito
        if (fatto) { await attendi(800); for (let k = 0; k < 75; k++) { const x = tendineFascia()[i + 1]; if (!x || !occupata(x)) break; await attendi(200); } }
      }
      if (fatto) ok++;
    }
    avviso(ok === f.length ? `✅ Fasce ${fasceTxt(t)} impostate. Attendi i numeri di SmartBusiness.`
      : `⚠️ Impostate ${ok} fasce su ${f.length}${n < f.length ? ': aggiungi le altre e premi di nuovo' : ': controlla le altre a mano'}.${diario ? ' (' + diario + ')' : ''}`, ok ? 'ok' : 'err');
  }

  // ---------- checklist: "Spunta sezione" (lo preme il manager, dopo aver controllato) ----------
  const interruttori = (root) => [...new Set(root.querySelectorAll('input[type=checkbox], [role=switch]'))].filter((x) => !nostro(x) && !x.closest('table'));
  const acceso = (x) => (x.matches('input') ? x.checked : x.getAttribute('aria-checked') === 'true');
  function sezioni() {
    const mappa = new Map();
    for (const t of interruttori(document)) {
      let el = t.parentElement;
      while (el && el !== document.body) {
        const cs = getComputedStyle(el);
        if (parseFloat(cs.borderTopWidth) > 0 && parseFloat(cs.borderTopLeftRadius) > 0 && interruttori(el).length > 1) break;
        el = el.parentElement;
      }
      if (el && el !== document.body) mappa.set(el, (mappa.get(el) || []).concat(t));
    }
    return mappa;
  }
  function pulsantiSezioni() {
    for (const [card, lista] of sezioni()) {
      if (card.querySelector(':scope > .edison-spunta')) continue;
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'edison-spunta'; b.textContent = '✓ Spunta sezione';
      b.title = 'Accende tutti i controlli di questa sezione. Premilo solo dopo averli fatti.';
      let attesa = 0;
      b.addEventListener('click', async (ev) => {
        ev.preventDefault(); ev.stopPropagation();
        if (!attesa) { attesa = setTimeout(() => { attesa = 0; b.classList.remove('conf'); b.textContent = '✓ Spunta sezione'; }, 4000); b.classList.add('conf'); b.textContent = 'Hai controllato tutto? Premi ancora'; return; }
        clearTimeout(attesa); attesa = 0; b.classList.remove('conf');
        let n = 0;
        for (const x of interruttori(card)) if (!acceso(x)) { x.click(); n++; await attendi(60); }
        b.textContent = n ? `✓ ${n} spuntati` : '✓ Già tutti spuntati';
        setTimeout(() => { b.textContent = '✓ Spunta sezione'; }, 3000);
      });
      card.insertBefore(b, card.firstChild);
      void lista;
    }
  }

  // ---------- checklist: leggere le tabelle (per Edison e per l'email) ----------
  const cella = (c) => { const i = c.querySelector('input, textarea'); return i ? i.value.trim() : testo(c); };
  const righeDi = (tab) => [...tab.querySelectorAll('tr')].map((tr) => [...tr.children].map(cella)).filter((r) => r.some((x) => x !== ''));
  function leggiTabelle() {
    const sel = tendineFascia(), tutte = tutti('table');
    return sel.map((s, k) => {
      const tab = tabellaDi(s);
      if (!tab) return null;
      const righe = righeDi(tab);
      if (righe[0]) righe[0][0] = etichetta(s);
      const i = tutte.indexOf(tab), dopo = sel[k + 1] ? tutte.indexOf(tabellaDi(sel[k + 1])) : tutte.length;
      const kt = tutte.slice(i + 1, dopo > i ? dopo : tutte.length).find((t) => /Indicatori di performance/i.test(testo(t)));
      return { fascia: etichetta(s), righe, kpi: kt ? righeDi(kt) : [] };
    }).filter(Boolean);
  }
  const STILE_T = 'border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:13px;margin:0 0 6px';
  const STILE_C = 'border:1px solid #999;padding:3px 7px;text-align:center';
  const STILE_P = 'border:1px solid #999;padding:1px 3px;text-align:center;font-size:10px';
  // una sola tabella degli indicatori per l'email: il Trend è la media delle fasce (arrotondata), il resto come nella prima fascia
  const kpiMedia = (fasce) => {
    const l = fasce.map((f) => f.kpi || []).filter((k) => k.length); if (!l.length) return [];
    const num = (c) => { const v = parseFloat(String(c ?? '').replace(/\s/g, '').replace(',', '.')); return isNaN(v) ? null : v; };
    const hdr = l[0].find((r) => r.length > 2 && String(r[0] || '').trim() === '') || [];
    const tieni = (r) => (r.length === hdr.length ? r.filter((c, j) => j === 0 || String(hdr[j] || '').trim() !== '') : r);
    return l[0].map((r, i) => (/^trend/i.test(String(r[0] || '').trim()) ? r.map((c, j) => {
      if (j === 0) return c;
      const v = l.map((k) => num((k[i] || [])[j])).filter((x) => x != null);
      return v.length ? String(Math.round(v.reduce((a, b) => a + b, 0) / v.length)) : c;
    }) : r.slice())).map(tieni);
  };
  const tabHtml = (righe, piccola) => `<table style="${STILE_T}">${righe.map((r, i) => `<tr>${r.map((x, j) => `<td style="${piccola ? STILE_P : STILE_C}${i === 0 || j === 0 ? ';font-weight:bold;background:#f2f2f2' : ''}">${esc(x)}</td>`).join('')}</tr>`).join('')}</table>`;
  async function copiaTabelle() {
    const fasce = leggiTabelle();
    if (!fasce.length) return avviso('⚠️ Non trovo le tabelle: imposta prima le fasce.', 'err');
    const t = turno(), nome = sessionStorage.getItem('edison-manager') || (mgr ? mgr[t] : '');
    const dato = { iso: oggi(), turno: t, manager: nome, locale: mgr ? mgr.locale : '', fasce, salvato: Date.now() };
    try { await api.storage.local.set({ [`chk:${dato.iso}:${t}`]: dato }); } catch (e) { /* resta la copia */ }
    const html = `<p style="font-family:Calibri,Arial,sans-serif"><b>Checklist ${NOME[t]} – ${oggiIt()}</b>${nome ? ' – ' + esc(nome) : ''}</p>` +
      `<table style="border-collapse:collapse"><tr><td style="vertical-align:top;padding:0 14px 0 0">${fasce.map((f) => tabHtml(f.righe, true)).join('')}</td><td style="vertical-align:top">${kpiMedia(fasce).length ? tabHtml(kpiMedia(fasce)) : ''}</td></tr></table>`;
    const div = document.createElement('div');
    div.contentEditable = 'true'; div.style.cssText = 'position:fixed;left:-9999px;top:0'; div.innerHTML = html;
    document.body.appendChild(div);
    const r = document.createRange(); r.selectNodeContents(div); const s = getSelection(); s.removeAllRanges(); s.addRange(r);
    let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    s.removeAllRanges(); div.remove();
    avviso(ok ? `✅ Tabelle copiate (${fasce.length} fasce) e mandate a Edison. In Outlook incolla con Ctrl+V.` : '✅ Tabelle mandate a Edison. (Copia non riuscita: prepara l\'email da Edison.)', 'ok');
  }

  // ---------- disegno del pannello ----------
  function disegna(forza) {
    const nuovo = campoManager() || (pulsanteTurno('A') && pulsanteTurno('C')) ? 'filtro' : paginaChecklist() ? 'checklist' : inChecklist() ? 'attesa' : '';
    if (nuovo !== modo) { modo = nuovo; msg = ''; } else if (!forza) return;
    if (!modo) { pan.remove(); return; }
    const chiuso = pan.classList.contains('chiuso');
    const nomeDi = (t) => (mgr && mgr[t] ? esc(mgr[t]) : '<i>nome a mano</i>');
    const t = turno();
    pan.innerHTML = `<div class="t" data-a="apri">💡 <span>Edison · Checklist</span>${chiuso ? '▸' : '▾'}</div><div class="c">${modo === 'attesa'
      ? '<div class="m">Attendo la pagina della Checklist Turno…</div>'
      : modo === 'filtro'
      ? `<button class="${t === 'A' ? 'p' : ''}" data-a="A">Apertura · ${nomeDi('A')}</button><button class="${t === 'C' ? 'p' : ''}" data-a="C">Chiusura · ${nomeDi('C')}</button>${mgr ? '' : '<div class="m">Per avere i nomi, apri Edison su questo computer (Giornaliero di oggi).</div>'}`
      : `<div class="m">Turno: <b>${NOME[t]}</b> · fasce ${fasceTxt(t)}</div><button class="p" data-a="fasce">⏱ Imposta fasce ${fasceTxt(t)}</button><button data-a="copia">📋 Copia tabelle per email</button><div class="m">I controlli si spuntano con “✓ Spunta sezione”. <b>Salva</b> lo premi tu.</div>`}
      ${msg ? `<div class="m ${msgTipo}">${msg}</div>` : ''}</div>`;
    if (!pan.isConnected) document.body.appendChild(pan);
  }
  pan.addEventListener('click', (ev) => {
    const a = ev.target.closest('[data-a]'); if (!a) return;
    ev.preventDefault(); ev.stopPropagation();
    const k = a.dataset.a;
    if (k === 'apri') { pan.classList.toggle('chiuso'); return disegna(true); }
    if (k === 'A' || k === 'C') return compila(k);
    if (k === 'fasce') return impostaFasce();
    if (k === 'copia') return copiaTabelle();
  });

  leggiMgr().then(() => disegna(true));
  setInterval(() => { disegna(false); if (modo === 'checklist') pulsantiSezioni(); }, 1000);
})();
