/* Recensioni dei clienti (CSAT): lo apre il pulsante nei preferiti ("Turni: Recensioni").
 * Sul sito delle recensioni (feedback.mcdonalds.com, già collegati) chiede al sito gli stessi numeri della dashboard
 * "Panoramica del ristorante" fino a ieri (giorno, mese, anno): soddisfazione generale a scala (media dei voti:
 * 5 = 100%, 4 = 75%, 3 = 50%, 2 = 25%, 1 = 0%, come nel vecchio sito)
 * e divisa per canale, con il numero di questionari, più il voto medio di Google. Il sito mostra solo il locale
 * dell'utente collegato. All'app vanno solo questi numeri (niente commenti, niente nomi).
 */
(function () {
  'use strict';
  const SITO = 'https://matteofiorucci.github.io/pianificatore-turni/';
  const APP = (document.currentScript && document.currentScript.dataset.app) || SITO;
  const FIDATI = [new URL(APP).origin, new URL(SITO).origin, 'http://127.0.0.1:8765', 'http://127.0.0.1:8766', 'http://localhost:8765']
    .filter((o, i, a) => a.indexOf(o) === i);
  const BTN = 'background:#ffbc0d;border:0;border-radius:8px;padding:10px 16px;font:600 15px sans-serif;cursor:pointer;color:#000;text-decoration:none;display:inline-block';
  const BTN2 = BTN.replace('#ffbc0d', '#eee');
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function box(html, colore) {
    let b = document.getElementById('turni-csat-box');
    if (!b) {
      b = document.createElement('div');
      b.id = 'turni-csat-box';
      b.style.cssText = 'position:fixed;top:20px;right:20px;z-index:2147483647;width:390px;max-width:calc(100vw - 40px);background:#fff;color:#1a1a1a;border-radius:14px;box-shadow:0 10px 40px rgba(0,0,0,.3);font:15px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;padding:18px 20px;border-top:6px solid #ffbc0d;text-align:left';
      document.body.appendChild(b);
    }
    b.style.borderTopColor = colore || '#ffbc0d';
    b.innerHTML = '<div style="font-weight:700;font-size:16px;margin-bottom:8px">📅 Turni · Recensioni</div>' + html;
    return b;
  }
  function errore(msg) {
    const b = box('<p style="margin:0">❌ ' + msg + '</p><p style="margin:12px 0 0"><button id="tcs-x" style="' + BTN2 + '">Chiudi</button></p>', '#d33');
    b.querySelector('#tcs-x').addEventListener('click', () => b.remove());
  }

  // ---------- le domande al sito (le stesse della dashboard "Panoramica del ristorante") ----------
  const DS = '0987a804-43c7-318d-1b4e-a68bfad0daa7';
  const FONTE = { type: 'dashboard', containerId: '6901f93164632a00089a0baf', pageId: 'Page_6ef3f661-a832-402a-b244-be483fc9654e', fieldsetId: DS, useUnpublishedFieldset: false };
  const f = (field, operator, operand) => ({ type: 'filter', filter: { field, operator, operand } });
  const BASE = { type: 'or', children: [
    { type: 'and', children: [f('DM_4ua2yhh', 'notIn', ['False']), f('DM_tl35xfx', 'notIn', ['False']), f('DM_buz3fsl', 'notIn', ['False']), f('DM_wygi2yf', 'notIn', ['False']),
      f('DM_z96bxzj', 'in', ['True']), f('DM_s6uym5d', 'present', true), f('DM_ojye0c3', 'notEquals', 'Survey Preview')] },
    { type: 'and', children: [f('_sourceMapId', 'equals', '1C0561D3D140AAB1FDA969F39BAD3B0C')] }], datasetId: DS };
  // tutto fino a ieri (le recensioni di oggi non contano): il mese e l'anno del giorno di ieri, fino a ieri compreso
  // (il primo del mese "mese" è tutto il mese appena finito). Provato sul sito il 14/12/2026.
  const FINO_A_IERI = { endOffsetAtDay: true, offset: { unit: 'day', count: 1 } };
  const PERIODI = { ieri: { unit: 'day', ...FINO_A_IERI }, mese: { unit: 'month', ...FINO_A_IERI }, anno: { unit: 'year', ...FINO_A_IERI } };
  const OSAT = { id: 'osat', label: 'Avg', function: 'avg', field: 'DM_0ovbtdz' }; // media dei voti da 1 a 5
  const scala = (v) => (v === null ? null : Math.max(0, Math.min(1, (v - 1) / 4))); // 1 → 0%, 5 → 100%
  const AGG = { component: 'fieldsets-aggregate', isComplete: true, combineGroupedLeafMembers: true, comparisons: [], limit: 350, includeValueMemberCount: true, localizeDataLabels: true, defaultLanguageKeys: true };
  const CONF = {
    tot: { main: { ...AGG, metrics: [OSAT], axes: [] } },
    canali: { main: { ...AGG, metrics: [OSAT], axes: [{ id: 'y-axis', label: 'Y-axis', dimensions: [{ id: 'canale', label: 'Combined_Channel', fieldId: 'DM_pr9u0hc' }] }] } },
    google: { main: { component: 'fieldsets-aggregate', axes: [], metrics: [{ id: 'media', label: 'Avg', function: 'avg', field: 'DM_ilvb1wq' }] },
      stelle: { component: 'fieldsets-aggregate', axes: [{ id: 'field', label: 'Field', dimensions: [{ fieldId: 'DM_ilvb1wq', id: 'stelle', label: 'Dimension' }] }], metrics: [{ id: 'n', label: 'Count', function: 'count', field: '_recordId' }] } },
  };
  async function chiedi(tipo, periodo) {
    const corpo = { component: 'multi', configurations: CONF[tipo], isComplete: true, tableShapeOptions: { noDifferenceColumnForComparisonMetrics: true },
      filters: [BASE, { field: 'DM_f5swlu2', type: 'relative-date-range', endOffsetAtDay: false, relativeToParent: false, ...PERIODI[periodo], datasetId: DS }],
      includeRecordCount: true, timezone: 'Europe/Rome', dataSource: FONTE }; // giorni all'ora italiana (la dashboard usa GMT: tra mezzanotte e l'una "ieri" sarebbe l'altro ieri)
    for (let t = 0; t < 3; t++) {
      try {
        const r = await fetch('/data-shape-service/v1/evaluate-data-configuration', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), credentials: 'include' });
        if (r.status === 401 || r.status === 403) throw Object.assign(new Error('accesso'), { fatale: true });
        if (r.ok) return (await r.json()).data.shapes;
      } catch (e) { if (e.fatale) throw e; }
      await sleep(800 * (t + 1));
    }
    throw new Error('Il sito non ha risposto');
  }
  const num = (x) => (typeof x === 'number' && isFinite(x) ? x : null);
  const quanti = (meta) => (meta ? num(meta.denominatorRecordCount) ?? num(meta.recordCount) ?? (meta.memberCount && num(meta.memberCount.value)) : null);
  async function periodo(p) {
    const [t, c] = await Promise.all([chiedi('tot', p), chiedi('canali', p)]);
    const md = t.main.data || {}, canali = {};
    const dim = ((c.main.axes || [])[0] || {}).dimensions || [], membri = (dim[0] && dim[0].members) || {};
    (Array.isArray(c.main.data) ? c.main.data : []).forEach((d) => {
      const n = quanti(d.meta), v = scala(num(d.value));
      if (d && typeof d.id === 'string' && n) canali[d.id.slice(0, 40)] = { n, p: v, nome: String((membri[d.id] || {}).label || d.id).slice(0, 40) };
    });
    const somma = Object.values(canali).reduce((s, x) => s + x.n, 0);
    const n = quanti(md.meta) || quanti(t.main.meta) || somma;
    return { tot: { n: num(md.value) === null && !somma ? 0 : n, p: scala(num(md.value)) }, canali };
  }
  async function google(p) {
    const g = await chiedi('google', p), stelle = [0, 0, 0, 0, 0];
    (Array.isArray(g.stelle && g.stelle.data) ? g.stelle.data : []).forEach((d) => { const k = Number(d.id); if (k >= 1 && k <= 5) stelle[k - 1] = num(d.value) || 0; });
    return { media: num((g.main.data || {}).value), n: stelle.reduce((s, x) => s + x, 0) || quanti(g.main.meta) || 0, stelle };
  }

  // ---------- invio all'app ----------
  function invia(dati) {
    return new Promise((res) => {
      let op = null; try { op = window.opener && !window.opener.closed ? window.opener : null; } catch (e) { op = null; }
      let fatto = false;
      const ok = (ev) => {
        if (FIDATI.indexOf(ev.origin) < 0 || !ev.data || ev.data.tipo !== 'turni-csat-ricevuto') return;
        fatto = true; window.removeEventListener('message', ok); res(true);
      };
      window.addEventListener('message', ok);
      const manda = (w) => FIDATI.forEach((o) => { try { w.postMessage(dati, o); } catch (e) { /* niente */ } });
      if (op) {
        let n = 0;
        const giro = () => { if (fatto) return; if (n++ > 6) { window.removeEventListener('message', ok); res(false); return; } manda(op); setTimeout(giro, 1000); };
        giro();
      } else res(false);
    });
  }

  async function via() {
    if (!/(^|\.)feedback\.mcdonalds\.com$/.test(location.hostname)) {
      errore('Questo pulsante funziona solo sul sito delle recensioni (feedback.mcdonalds.com). Aprilo dall\'app con <b>Leggi le recensioni</b> e premi di nuovo il preferito.');
      return;
    }
    box('<p style="margin:0">⏳ Leggo le recensioni fino a ieri (giorno, mese e anno)…</p>');
    let dati;
    try {
      const [ieri, mese, anno, gMese, gAnno] = await Promise.all([periodo('ieri'), periodo('mese'), periodo('anno'), google('mese'), google('anno')]);
      dati = { tipo: 'turni-csat', v: 2, scala: true, letto: new Date().toISOString(), ieri, mese, anno, google: { mese: gMese, anno: gAnno } };
    } catch (e) {
      errore(e && e.fatale ? 'Il sito non ti fa vedere i dati: entra con il tuo utente e riprova.' : 'Il sito delle recensioni non ha risposto (forse ha cambiato qualcosa). Riprova tra poco; se succede ancora, scrivi i numeri a mano nell\'app.');
      return;
    }
    const pc = (x) => (x.p === null || !x.n ? '—' : Math.round(x.p * 100) + '%');
    const riepilogo = '<table style="width:100%;border-collapse:collapse;font-size:14px;margin:4px 0 8px"><tr style="color:#666"><td></td><td>Ieri</td><td>Mese</td><td>Anno</td></tr>' +
      '<tr><td><b>Generale</b></td>' + ['ieri', 'mese', 'anno'].map((k) => '<td><b>' + pc(dati[k].tot) + '</b> <span style="color:#888">(' + dati[k].tot.n + ')</span></td>').join('') + '</tr></table>';
    const arrivato = await invia(dati);
    if (arrivato) {
      const b = box('<p style="margin:0 0 4px">✅ Fatto: le recensioni sono arrivate nell\'app.</p>' + riepilogo + '<p style="margin:0"><button id="tcs-x" style="' + BTN + '">Chiudi</button></p>', '#2a9d4b');
      b.querySelector('#tcs-x').addEventListener('click', () => { b.remove(); try { window.opener && window.opener.focus(); } catch (e) { /* niente */ } });
      return;
    }
    // aperto senza l'app (per esempio da un preferito, in una scheda nuova): l'app si apre e legge i numeri dall'indirizzo
    const url = APP + '#csat=' + encodeURIComponent(JSON.stringify(dati));
    const b = box('<p style="margin:0 0 4px">Ho letto le recensioni:</p>' + riepilogo +
      '<p style="margin:0 0 10px">Questa scheda non è stata aperta dall\'app: premi il pulsante per portarle nell\'app.</p>' +
      '<p style="margin:0;display:flex;gap:8px;flex-wrap:wrap"><a id="tcs-app" href="' + url.replace(/"/g, '&quot;') + '" target="_blank" rel="opener" style="' + BTN + '">Apri l\'app</a><button id="tcs-x" style="' + BTN2 + '">Chiudi</button></p>');
    b.querySelector('#tcs-x').addEventListener('click', () => b.remove());
  }
  via();
})();
