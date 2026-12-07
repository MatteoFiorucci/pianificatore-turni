/* Scarica da SmartBusiness: lo apre il pulsante nei preferiti ("Turni: SmartBusiness").
 * 1) Su www.smart-business.info (già collegati): chiede il periodo, fa preparare a SmartBusiness i report
 *    (fasce orarie per ogni CDC del locale + Controllo VLH) e apre il primo.
 * 2) Sulla pagina del report (tisssrsapi.timeware.it), premendo di nuovo il preferito: legge tutti i report in Excel
 *    e li manda all'app che ha aperto SmartBusiness (o a una nuova scheda dell'app), che li carica come
 *    "Carica i file SmartBusiness". Se l'app non risponde, si possono scaricare i file.
 * La lista dei report passa da una pagina all'altra in window.name. I codici d'accesso di SmartBusiness restano
 * nella pagina: non vengono salvati né mandati all'app (all'app vanno solo i file Excel dei report).
 */
(function () {
  'use strict';
  const APP = (document.currentScript && document.currentScript.dataset.app) || 'https://matteofiorucci.github.io/pianificatore-turni/';
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];
  const MEM = 'turni-sb-ultimo', TAG = 'turni-sb:', BS = String.fromCharCode(92);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const BTN = 'background:#ffbc0d;border:0;border-radius:8px;padding:10px 16px;font:600 15px sans-serif;cursor:pointer;color:#000;text-decoration:none;display:inline-block';
  const BTN2 = BTN.replace('#ffbc0d', '#eee');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ---------- riquadro con i messaggi ----------
  function box(html, colore) {
    let b = document.getElementById('turni-sb-box');
    if (!b) {
      b = document.createElement('div');
      b.id = 'turni-sb-box';
      b.style.cssText = 'position:fixed;top:20px;right:20px;z-index:2147483647;width:390px;max-width:calc(100vw - 40px);background:#fff;color:#1a1a1a;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.3);font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;padding:18px 20px;border-top:6px solid #ffbc0d;text-align:left';
      document.body.appendChild(b);
    }
    b.style.borderTopColor = colore || '#ffbc0d';
    b.innerHTML = '<div style="font-weight:700;font-size:16px;margin-bottom:8px">📅 Turni · SmartBusiness</div>' + html;
    return b;
  }
  function errore(msg) {
    const b = box('<p style="margin:0">❌ ' + msg + '</p><p style="margin:12px 0 0"><button id="tsb-x" style="' + BTN2 + '">Chiudi</button></p>', '#d33');
    b.querySelector('#tsb-x').addEventListener('click', () => b.remove());
  }

  // ---------- date nel formato di SmartBusiness ----------
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const daIso = (s) => { const [y, m, g] = s.split('-').map(Number); return new Date(y, m - 1, g); };
  const piu = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const oggi = () => new Date(new Date().toDateString());
  const it = (d) => d.getDate() + ' ' + MESI[d.getMonth()].slice(0, 3) + ' ' + d.getFullYear();
  const dm = (d) => String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
  const itData = (d) => d.toLocaleDateString('it-IT');
  function settimana(d) { // settimana ISO: [anno, "Wk.45 02/11-08/11"]
    const lun = piu(d, -((d.getDay() + 6) % 7)), dom = piu(lun, 6), gio = piu(lun, 3);
    const anno = gio.getFullYear(), primo = new Date(anno, 0, 4);
    const n = 1 + Math.round((lun - piu(primo, -((primo.getDay() + 6) % 7))) / 6048e5);
    return [anno, 'Wk.' + String(n).padStart(2, '0') + ' ' + dm(lun) + '-' + dm(dom)];
  }
  function dataParam(a, b) { // parametro "Data" come lo costruisce SmartBusiness in modalità Periodo
    const [ya, wa] = settimana(a), [yb, wb] = settimana(b), Y = a.getFullYear(), m = (d) => MESI[d.getMonth()];
    return [iso(a), iso(b), '[Tempo].[Data].[All].[' + it(a) + ']', '[Tempo].[Data].[All].[' + it(b) + ']',
      String(Y), '[Tempo].[Anno].[All].[' + Y + ']', '[Tempo].[Anno].&[' + Y + ']', '[Tempo].[Anno Fiscale].[All].[' + ya + ']',
      m(a)[0].toUpperCase() + m(a).slice(1), a.getMonth() + 1, '', '', '', '', '', wa, '',
      '[Tempo].[Fiscale Settimana].[All].[' + ya + '].[' + wa + '].[' + it(a) + ']',
      '[Tempo].[Fiscale Settimana].[All].[' + yb + '].[' + wb + '].[' + it(b) + ']',
      '[Tempo].[Gerarchia Mese].[All].[' + Y + '].[' + m(a) + ' ' + Y + '].[' + it(a) + ']',
      '[Tempo].[Gerarchia Mese].[All].[' + b.getFullYear() + '].[' + m(b) + ' ' + b.getFullYear() + '].[' + it(b) + ']',
      '', '4', '[Tempo].[Gerarchia Mese].[Data].&[' + iso(a) + 'T00:00:00]', '[Tempo].[Gerarchia Mese].[Data].&[' + iso(b) + 'T00:00:00]',
      '[Tempo].[Anno Fiscale].&[' + ya + ']', '[Solare].[Data].[All].[' + it(a) + ']', '[Solare].[Data].[All].[' + it(b) + ']', null, null];
  }

  // ---------- 1) su SmartBusiness: prepara i report ----------
  async function intestazioni() {
    // l'app di SmartBusiness aggiunge da sola le intestazioni alle sue richieste: le riusiamo (restano nella pagina)
    const hdr = {}, X = XMLHttpRequest.prototype, o = X.open, sh = X.setRequestHeader;
    X.open = function (m, u) { this.__u = String(u); return o.apply(this, arguments); };
    X.setRequestHeader = function (k, v) { if ((this.__u || '').indexOf('api.smart-business.info') >= 0) hdr[k] = v; return sh.apply(this, arguments); };
    location.hash = '#/dashboards/reports/parameters?parameters=vw%3D18%26rn%3D%2FTIS%2FHourlySalesxData';
    for (let i = 0; i < 30 && !hdr.Authorization; i++) await sleep(500);
    X.open = o; X.setRequestHeader = sh;
    return hdr.Authorization ? hdr : null;
  }
  function chiama(hdr, metodo, percorso, corpo) {
    return new Promise((res) => {
      const x = new XMLHttpRequest();
      x.open(metodo, 'https://api.smart-business.info/api/' + percorso);
      for (const k in hdr) x.setRequestHeader(k, hdr[k]);
      x.onload = () => res(x.status === 200 ? x.responseText : null);
      x.onerror = () => res(null);
      x.send(corpo ? JSON.stringify(corpo) : null);
    });
  }
  async function locali(hdr) { // i locali che questo utente vede in SmartBusiness, con i canali (CDC) che hanno
    const t = await chiama(hdr, 'GET', 'report/getView/18/it');
    let trovati = [];
    const cerca = (v) => {
      if (Array.isArray(v)) { if (v[0] && v[0].Locale && /\(\d+\)\s*$/.test(v[0].Locale)) trovati = trovati.concat(v); else v.forEach(cerca); }
      else if (v && typeof v === 'object') for (const k in v) cerca(v[k]);
    };
    try { cerca(JSON.parse(t)); } catch (e) { return []; }
    return trovati.filter((r) => /\((\d+)\)\s*$/.test(r.Locale)).map((r) => ({ nome: r.Locale, id: Number(/\((\d+)\)\s*$/.exec(r.Locale)[1]), drive: r.Drive === 'S', cafe: r.Cafe === 'S', chiosco: r.Chiosco === 'S', front: r.Front === 'S' }));
  }
  // Dati già aggiornati fino a ieri (secondo l'app, o l'ultimo scaricamento di questo locale): lo dice prima di tutto
  function giaAggiornati(elenco, suggerito) {
    let mem = {}; try { mem = JSON.parse(localStorage.getItem(MEM) || '{}'); } catch (e) { /* niente */ }
    const ieri = iso(piu(oggi(), -1));
    const si = suggerito ? (suggerito.dal && suggerito.dal > ieri) || (suggerito.ultimo && suggerito.ultimo >= ieri)
      : elenco.length === 1 && mem[elenco[0].nome] ? mem[elenco[0].nome] >= ieri : false;
    if (!si) return Promise.resolve(false);
    const b = box('<p style="margin:0;font-size:16px">✅ <b>Non c\'è bisogno di scaricare:</b> i dati sono già aggiornati fino a ieri (' + itData(piu(oggi(), -1)) + ').</p>'
      + '<p style="margin:8px 0 0;font-size:13px;color:#555">I dati di oggi si possono scaricare da domani.</p>'
      + '<p style="margin:12px 0 0;display:flex;gap:8px"><button id="tsb-chiudi" style="' + BTN + '">OK, chiudi</button><button id="tsb-comunque" style="' + BTN2 + '">Scarica comunque</button></p>');
    return new Promise((res) => {
      b.querySelector('#tsb-chiudi').addEventListener('click', () => { b.remove(); res(true); });
      b.querySelector('#tsb-comunque').addEventListener('click', () => { b.remove(); res(false); });
    });
  }
  function chiediPeriodo(elenco, suggerito) {
    let mem = {}; try { mem = JSON.parse(localStorage.getItem(MEM) || '{}'); } catch (e) { /* niente */ }
    const ieri = piu(oggi(), -1);
    const sel = elenco.length > 1
      ? '<label style="display:block;margin:4px 0">Locale</label><select id="tsb-loc" style="width:100%;padding:8px;font-size:15px">' + elenco.map((l, i) => '<option value="' + i + '">' + esc(l.nome) + '</option>').join('') + '</select>'
      : '<p style="margin:0 0 6px">Locale: <b>' + esc(elenco[0].nome) + '</b></p>';
    const b = box(sel + '<div style="display:flex;gap:10px;margin-top:8px"><label style="flex:1">Dal<br><input type="date" id="tsb-dal" style="width:100%;padding:7px;font-size:15px;box-sizing:border-box"></label>'
      + '<label style="flex:1">Al<br><input type="date" id="tsb-al" style="width:100%;padding:7px;font-size:15px;box-sizing:border-box"></label></div>'
      + '<p id="tsb-nota" style="margin:8px 0 0;font-size:13px;color:#555"></p>'
      + '<p style="margin:12px 0 0;display:flex;gap:8px"><button id="tsb-ok" style="' + BTN + '">Prepara i report</button><button id="tsb-no" style="' + BTN2 + '">Annulla</button></p>');
    const loc = () => elenco[elenco.length > 1 ? Number(b.querySelector('#tsb-loc').value) : 0];
    const aggiorna = () => {
      const l = loc();
      let dal, nota;
      // solo i giorni che mancano se l'app ha già il suo storico (almeno 4 settimane); se no, la prima volta un anno intero
      if (suggerito && suggerito.dal && !(suggerito.storico < 28)) { dal = daIso(suggerito.dal); nota = suggerito.dal > iso(ieri) ? 'Nell\'app i dati sono già aggiornati: puoi comunque riscaricare gli ultimi giorni.' : 'Nell\'app ci sono i dati fino al ' + itData(piu(dal, -1)) + ': parto dal giorno dopo.'; }
      else if (suggerito && suggerito.ultimo) { dal = piu(ieri, -364); nota = 'Nell\'app ci sono le previsioni (dati fino al ' + itData(daIso(suggerito.ultimo)) + ') ma non ancora lo storico delle vendite: questa volta scarico un anno intero, poi solo i giorni che mancano (ci mette un paio di minuti).'; }
      else if (suggerito) { dal = piu(ieri, -364); nota = 'Nell\'app non ci sono ancora dati di SmartBusiness: scarico un anno intero (serve per confrontare con l\'anno scorso; ci mette qualche secondo in più).'; }
      else if (mem[l.nome]) { dal = piu(daIso(mem[l.nome]), 1); nota = 'L\'ultima volta hai scaricato fino al ' + itData(daIso(mem[l.nome])) + ': parto dal giorno dopo.'; }
      else { dal = piu(ieri, -59); nota = 'Propongo gli ultimi 60 giorni.'; }
      if (dal > ieri) dal = piu(ieri, -6);
      b.querySelector('#tsb-dal').value = iso(dal);
      b.querySelector('#tsb-al').value = iso(ieri);
      b.querySelector('#tsb-nota').textContent = nota;
    };
    aggiorna();
    if (elenco.length > 1) {
      if (suggerito && suggerito.locale) { const i = elenco.findIndex((l) => l.nome.toLowerCase().indexOf(suggerito.locale.toLowerCase()) >= 0); if (i >= 0) b.querySelector('#tsb-loc').value = String(i); aggiorna(); }
      b.querySelector('#tsb-loc').addEventListener('change', aggiorna);
    }
    return new Promise((res) => {
      b.querySelector('#tsb-no').addEventListener('click', () => { b.remove(); res(null); });
      b.querySelector('#tsb-ok').addEventListener('click', () => {
        const dal = b.querySelector('#tsb-dal').value, al = b.querySelector('#tsb-al').value;
        if (!dal || !al || dal > al) { b.querySelector('#tsb-nota').textContent = 'Controlla le date: "Dal" deve venire prima di "Al".'; return; }
        if (al >= iso(oggi())) { b.querySelector('#tsb-nota').textContent = 'Il giorno di oggi non è ancora finito: "Al" può arrivare al massimo a ieri.'; return; }
        res({ loc: loc(), a: daIso(dal), b: daIso(al) });
      });
    });
  }
  // Se la scheda è stata aperta dall'app, chiede all'app (aperta nell'altra scheda) i dati di adesso:
  // window.name può essere vecchio (scheda aperta prima di un aggiornamento dei dati o dell'app).
  // Le versioni dell'app a cui si possono mandare i dati: quella del preferito, il sito pubblicato e la prova sul computer.
  // Così funziona anche se il preferito è di una versione e SmartBusiness è stato aperto dall'altra.
  const SITO = 'https://matteofiorucci.github.io/pianificatore-turni/';
  const FIDATI = [new URL(APP).origin, new URL(SITO).origin, 'http://127.0.0.1:8765', 'http://127.0.0.1:8766', 'http://localhost:8765']
    .filter((o, i, a) => a.indexOf(o) === i);
  let appScelta = APP; // indirizzo dell'app che ha aperto questa scheda (se ha risposto)
  function chiediAllApp() {
    return new Promise((res) => {
      let op = null; try { op = window.opener; } catch (e) { /* niente */ }
      if (!op) return res(null);
      const fine = (v) => { clearTimeout(t); window.removeEventListener('message', f); res(v); };
      const f = (ev) => {
        if (FIDATI.indexOf(ev.origin) < 0 || !ev.data || ev.data.tipo !== 'turni-sb-info') return;
        const info = ev.data.info || {};
        if (typeof info.app === 'string' && info.app.indexOf(ev.origin + '/') === 0) appScelta = info.app;
        else if (ev.origin !== new URL(APP).origin) return; // versione dell'app senza indirizzo: solo se è la stessa del preferito
        fine(info);
      };
      const t = setTimeout(() => fine(null), 1500);
      window.addEventListener('message', f);
      FIDATI.forEach((o) => { try { op.postMessage({ tipo: 'turni-sb-info?' }, o); } catch (e) { /* niente */ } });
    });
  }
  async function suSmartBusiness() {
    // l'app, quando apre SmartBusiness, scrive in window.name da che giorno servono i dati
    let suggerito = null;
    try { if (window.name.indexOf('turni-app:') === 0) suggerito = JSON.parse(window.name.slice(10)); } catch (e) { /* niente */ }
    if (/\/pages\/login/.test(location.hash)) return errore('Prima entra in SmartBusiness con il tuo nome utente e la tua password, poi premi di nuovo il preferito.');
    box('<p style="margin:0">Mi collego a SmartBusiness…</p>');
    const hdr = await intestazioni();
    if (!hdr) return errore('Non riesco a collegarmi. Ricarica la pagina di SmartBusiness (o rientra) e premi di nuovo il preferito.');
    const elenco = await locali(hdr);
    if (!elenco.length) return errore('Non trovo il tuo locale in SmartBusiness.');
    const fresco = await chiediAllApp();
    if (fresco) { suggerito = fresco; try { window.name = 'turni-app:' + JSON.stringify(fresco); } catch (e) { /* niente */ } }
    if (await giaAggiornati(elenco, suggerito)) return;
    const scelta = await chiediPeriodo(elenco, suggerito);
    if (!scelta) return;
    const { loc, a, b } = scelta, utente = localStorage.getItem('user') || '';
    box('<p style="margin:0">Chiedo i report a SmartBusiness…</p>');
    const P = (name, type, value) => ({ name, type, value });
    const DF = dataParam(a, b), DV = dataParam(a, piu(oggi(), 13));
    const fasce = (cdc) => ({ reportName: '/TIS/HourlySalesxDataPeriod', callId: '2879', reportParameters: [
      P('Data', 'Array', DF), P('Fascia', 'Array', ['[Fasce].[F 15Min].[F 15Min]', '[Fasce].[F 15Min].[All]']),
      P('CDC', 'String', [cdc]), P('ExcludiFasceVuote', 'bit', [false]),
      P('TempoGioSettimana', 'Array', GIORNI.map((g) => '[Tempo].[Gio Settimana].[All].[' + g + ']')),
      P('UtentiLoginUtente', 'String', [utente]), P('Lingua', 'String', ['[CostantiLingua].[Lingua].&[it-IT]']),
      P('LocaleLocale', 'Array', ['[Locale].[Locale].[All].[' + loc.nome + ']']),
      P('TipoValore', 'Array', ['[TipoValore].[Valore].[All].[Sales]', '[TipoValore].[Valore].[All].[GC]'])] });
    const reports = [{ nome: 'Vendite (Tutti)', body: fasce('[CDC].[CDC].[All]') }];
    if (loc.front) reports.push({ nome: 'Front', body: fasce('[CDC].[CDC].&[1]') });
    if (loc.drive) reports.push({ nome: 'Drive', body: fasce('[CDC].[CDC].&[2]') });
    if (loc.cafe) reports.push({ nome: 'McCafé', body: fasce('[CDC].[CDC].&[3]') });
    if (loc.chiosco) reports.push({ nome: 'Chiosco', body: fasce('[CDC].[CDC].&[4]') });
    reports.push({ nome: 'Controllo VLH', body: { reportName: '/TIS/Rpt_Projections', callId: '7345', reportParameters: [P('Data', 'Array', DV), P('listaLocali', 'Array', [loc.id])] } });
    const lista = [];
    // ogni report si riprova fino a 3 volte; solo "Vendite (Tutti)" è indispensabile: gli altri, se mancano, si saltano
    // (es. un locale senza il Report Controllo VLH) e l'app lo dice alla fine
    const mancanti = [];
    for (const rep of reports) {
      let tok = null;
      for (let prova = 0; prova < 3 && !tok; prova++) {
        if (prova) await sleep(2000);
        const t = await chiama(hdr, 'POST', 'report/getReportRequestToken', rep.body);
        try { tok = t && JSON.parse(t).reportRequestToken; } catch (e) { /* niente */ }
      }
      if (!tok && rep === reports[0]) return errore('SmartBusiness non ha preparato il report "' + rep.nome + '", che serve per forza. Riprova tra poco.');
      if (!tok) { mancanti.push(rep.nome); continue; }
      lista.push({ nome: rep.nome, url: 'https://tisssrsapi.timeware.it/Pages/ReportViewer.aspx?R=' + encodeURIComponent(rep.body.reportName) + '&T=' + tok + '&CI=' + rep.body.callId + '&C=Client&E=MCD' });
    }
    try { const mem = JSON.parse(localStorage.getItem(MEM) || '{}'); mem[loc.nome] = iso(b); localStorage.setItem(MEM, JSON.stringify(mem)); } catch (e) { /* niente */ }
    // la pagina "di passaggio" è il primo report: lì il preferito può leggere tutti i report (stesso sito)
    window.name = TAG + JSON.stringify({ locale: loc.nome, dal: iso(a), al: iso(b), app: appScelta, lista, mancanti });
    box('<p style="margin:0">✅ Report pronti (' + lista.length + ').</p><p style="margin:8px 0 0">Si apre una pagina di SmartBusiness con il primo report: quando la vedi, <b>premi di nuovo il preferito</b> e i dati arrivano all\'app.</p>', '#2a9d4a');
    await sleep(3000);
    location.href = lista[0].url;
  }

  // ---------- 2) sulla pagina del report: legge tutti i report e li manda all'app ----------
  async function leggiReport(r, primo) {
    let html, base;
    if (primo && /ExportUrlBase/.test(document.documentElement.innerHTML)) { html = document.documentElement.innerHTML; base = location.href; }
    else {
      const res = await fetch(r.url, { credentials: 'include' });
      html = await res.text(); base = res.url;
    }
    const m = /ExportUrlBase"?\s*:\s*"([^"]+)"/.exec(html);
    if (!m) throw new Error('report "' + r.nome + '" non pronto');
    const url = new URL(m[1].split(BS + 'u0026').join('&').replace(/&amp;/g, '&') + 'EXCELOPENXML', base).href;
    const x = await fetch(url, { credentials: 'include' });
    const buf = await x.arrayBuffer();
    const sig = new Uint8Array(buf.slice(0, 2));
    if (x.status !== 200 || sig[0] !== 0x50 || sig[1] !== 0x4b) throw new Error('Excel del report "' + r.nome + '" non arrivato');
    return { nome: 'SmartBusiness ' + r.nome + '.xlsx', buf };
  }
  function scaricaFile(files) {
    for (const f of files) {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([f.buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      a.download = f.nome; document.body.appendChild(a); a.click(); a.remove();
    }
  }
  async function suReport() {
    let st = null;
    try { st = window.name.indexOf(TAG) === 0 ? JSON.parse(window.name.slice(TAG.length)) : null; } catch (e) { /* niente */ }
    if (!st) return errore('Non so quali report leggere. Torna su <b>www.smart-business.info</b> e premi lì il preferito.');
    // senza la scheda dell'app che ha aperto SmartBusiness si apre il sito vero (mai una prova sul computer)
    const prova = /^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(st.app);
    const base = prova ? SITO : st.app;
    const appUrl = base + (base.indexOf('?') >= 0 ? '&' : '?') + 'sb=1';
    const opener = window.opener && !window.opener.closed ? window.opener : null;
    // destOrigin = null: non sappiamo quale delle nostre app ha aperto la scheda; Chrome consegna solo a quella giusta
    let dest = opener, destOrigin = null, dati = null, ricevuto = false, nuova = false;
    const manda = () => {
      if (!dest || !dati) return;
      (destOrigin ? [destOrigin] : FIDATI).forEach((o) => { try { dest.postMessage(dati, o); } catch (e) { /* niente */ } });
    };
    const finito = () => {
      const b = box('<p style="margin:0">✅ Report arrivati nell\'app. Puoi chiudere questa scheda.</p><p style="margin:12px 0 0"><button id="tsb-chiudi" style="' + BTN + '">Chiudi la scheda</button></p>', '#2a9d4a');
      b.querySelector('#tsb-chiudi').addEventListener('click', () => window.close());
      if (opener) setTimeout(() => { try { opener.focus(); } catch (e) { /* niente */ } window.close(); }, 1500);
    };
    window.addEventListener('message', (ev) => {
      if (FIDATI.indexOf(ev.origin) < 0 || !ev.data) return;
      if (ev.data.tipo === 'turni-sb-pronto' && ev.source) { dest = ev.source; destOrigin = ev.origin; manda(); }
      if (ev.data.tipo === 'turni-sb-ricevuto' && !ricevuto) { ricevuto = true; finito(); }
    });
    // se non è stata l'app ad aprire SmartBusiness, apriamo subito l'app in una scheda nuova (va fatto al clic sul preferito)
    if (!opener) { try { nuova = !!window.open(appUrl, '_blank'); } catch (e) { /* niente */ } }
    const files = [], mancanti = Array.isArray(st.mancanti) ? st.mancanti.slice() : [];
    try {
      for (let i = 0; i < st.lista.length; i++) {
        box('<p style="margin:0">Leggo i report: ' + (i + 1) + ' di ' + st.lista.length + ' (<b>' + esc(st.lista[i].nome) + '</b>)…</p>'
          + '<p style="margin:8px 0 0;font-size:13px;color:#555">Lascia aperta questa scheda. Con un periodo lungo (un anno) ci vuole un paio di minuti.</p>');
        let f = null, err = null;
        for (let prova = 0; prova < 3 && !f; prova++) {
          if (prova) await sleep(2000);
          try { f = await leggiReport(st.lista[i], i === 0 && prova === 0); } catch (e) { err = e; }
        }
        if (f) files.push(f);
        else if (i === 0) throw err;
        else mancanti.push(st.lista[i].nome);
      }
    } catch (e) {
      return errore('Non sono riuscito a leggere il report che serve per forza (' + esc(e.message) + '). Torna su www.smart-business.info e ricomincia dal preferito.');
    }
    window.name = '';
    dati = { tipo: 'turni-sb', locale: st.locale, dal: st.dal, al: st.al, files, mancanti };
    box('<p style="margin:0">Mando i dati all\'app…</p>');
    manda();
    for (let i = 0; i < 40 && !ricevuto; i++) await sleep(500);
    if (ricevuto) return;
    const b = box('<p style="margin:0">L\'app non ha risposto' + (opener || nuova ? '' : ' (Chrome ha bloccato l\'apertura della scheda)') + '.</p>'
      + '<p style="margin:8px 0 0">Apri l\'app da qui (deve essere collegata al tuo locale) oppure scarica i ' + files.length + ' file e caricali tu con <b>Carica i file SmartBusiness</b>.</p>'
      + '<p style="margin:12px 0 0;display:flex;gap:8px;flex-wrap:wrap"><button id="tsb-app" style="' + BTN + '">Apri l\'app</button><button id="tsb-file" style="' + BTN2 + '">Scarica i file</button></p>');
    b.querySelector('#tsb-app').addEventListener('click', () => { window.open(appUrl, '_blank'); });
    b.querySelector('#tsb-file').addEventListener('click', () => scaricaFile(files));
  }

  if (/(^|\.)smart-business\.info$/.test(location.hostname)) suSmartBusiness();
  else if (/(^|\.)timeware\.it$/.test(location.hostname)) suReport();
  else errore('Questo pulsante funziona su <b>www.smart-business.info</b>: aprilo, entra con il tuo utente e premi lì il preferito.');
})();
