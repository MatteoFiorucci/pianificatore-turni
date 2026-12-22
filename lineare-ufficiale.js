/*
 * Lineare ufficiale (modello aziendale), compilato con i turni dell'app.
 * Quando si stampa il lineare giornaliero, dopo il nostro foglio esce anche il lineare ufficiale (A4 verticale).
 * Manager dai loro turni (scheda Manager); VLH, cambi turno, compleanni, training, pulizie e note restano vuoti: si compilano a mano.
 * Marchio, nome del locale e società vengono dai dati del manager (Regole), non dal codice.
 */
(function () {
  'use strict';
  const MESI = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE'];
  const POST = { CUCINA: 'MFY', FRONT: 'OA', MCCAFE: 'McCafè', SERVIZIO: 'Sala', HOSPITALITY: 'SAT' };
  const COL = { CUCINA: '#c8323a', FRONT: '#4a86b0', MCCAFE: '#6e4030', SERVIZIO: '#9a9a9a', HOSPITALITY: '#7e72b8' };
  const YEL = '#f2b632', GREEN = '#2f5f4f', LINE = '#000', THIN = '#000';

  // misure in mm (foglio A4 verticale, margini 6 mm)
  const W = 198, H = 283;
  // griglia: dalle 4:45 alle 5:15 (un quarto d'ora in più prima e dopo, così il "5" non si taglia).
  // X_GS = inizio griglia (4:45), X_G = ore 5:00 (le posizioni dei turni partono da qui), X_GE = fine (5:15)
  const X_POS = 0, X_NAME = 11, X_T1 = 42, X_T2 = 48.5, X_GS = 55, QW = 1, X_G = X_GS + QW;
  const X_GE = X_GS + 98 * QW, X_R = X_GE + 3, RW = W - X_R;
  const RH = 2.35; // altezza riga

  const fmt = (m) => { const x = m > 1440 ? m % 1440 : m; return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`; };
  const num = (x) => (Math.round(x * 100) / 100).toString().replace('.', ',');
  const X = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const name = (e) => `${e.lastName || ''} ${e.firstName || ''}`.trim() || T.fullName(e);

  function dati(day) {
    const ctx = T.makeCtx(state, T.mondayOf(day));
    // malati e assenti: il turno resta scritto con la X sopra e non conta nelle ore (s.x = motivo)
    const barr = window.TurniModifiche ? window.TurniModifiche.barrati(state, day) : [];
    const all = ctx.shifts.filter((s) => s.day === day && ctx.byId.has(s.employeeId)).concat(barr.filter((s) => s.managerId == null && ctx.byId.has(s.employeeId))).sort((a, b) => a.start - b.start || a.end - b.end);
    const typ = (s) => ctx.byId.get(s.employeeId).type;
    const hosp = all.filter((s) => !s.doppio && typ(s) === 'HOSPITALITY');
    const crew = all.filter((s) => !s.doppio && typ(s) === 'CREW');
    // crew come sul foglio: giorno, poi sera (dalle 17), poi McCafè; una riga vuota tra i gruppi
    const isMc = (s) => s.station === 'MCCAFE';
    const groups = [crew.filter((s) => !isMc(s) && s.start < 17 * 60), crew.filter((s) => !isMc(s) && s.start >= 17 * 60), crew.filter(isMc)].filter((g) => g.length);
    const crewRows = []; groups.forEach((g, i) => { if (i) crewRows.push(null); crewRows.push(...g); });
    const doppi = all.filter((s) => s.doppio);
    // manager: il giorno senza turno (e senza assenza) è il loro riposo
    const mgrsAct = (state.managers || []).filter((m) => m.active !== false), mgrOn = new Set((state.mgrShifts || []).filter((s) => s.day === day).map((s) => s.managerId));
    const mgrAss = mgrsAct.map((m) => ({ e: m, a: T.absenceOn(ctx, m.id, day) })).filter((x) => x.a && x.a.type !== 'CHIUSURA');
    const riposi = [...mgrsAct.filter((m) => !mgrOn.has(m.id) && !T.absenceOn(ctx, m.id, day)), ...ctx.employees.filter((e) => T.started(e, day) && T.isRest(e, day) && !all.some((s) => s.employeeId === e.id))];
    const assenze = [...mgrAss, ...ctx.employees.map((e) => ({ e, a: T.absenceOn(ctx, e.id, day) })).filter((x) => x.a && x.a.type !== 'CHIUSURA')];
    // manager: calendario a parte (state.mgrShifts)
    const mg = (state.mgrShifts || []).filter((s) => s.day === day).concat(barr.filter((s) => s.managerId != null)).map((s) => ({ s, m: (state.managers || []).find((x) => x.id === s.managerId) })).filter((x) => x.m)
      .sort((a, b) => a.s.start - b.s.start || a.s.end - b.s.end);
    return { ctx, hosp, crewRows, doppi, riposi, assenze, all, mg };
  }

  /**
   * Scritta in alto a sinistra: nei giorni normali niente; la domenica "CONTEGGIO SETTIMANALE", il lunedì "CONTROLLO
   * SETTIMANALE", l'ultimo giorno del mese "CONTEGGIO MENSILE", il primo "CONTROLLO MENSILE", nei giorni di delivery
   * "DELIVERY" (senza orario), nei giorni dell'ordine "ORDINE" (i "Giorni ordine" dei manager, Squadra manager) e nei due
   * giorni della Carpigiani (smontaggio e rimontaggio) solo "CARPIGIANI".
   */
  function noteGiorno(day) {
    const c = state.config || {}, dw = T.dow(day), dm = new Date(day * 864e5).getUTCDate(), out = [];
    if (dw === 7) out.push('CONTEGGIO SETTIMANALE');
    if (dw === 1) out.push('CONTROLLO SETTIMANALE');
    if (new Date((day + 1) * 864e5).getUTCDate() === 1) out.push('CONTEGGIO MENSILE');
    if (dm === 1) out.push('CONTROLLO MENSILE');
    if ((c.mgrDelivery || [2, 5]).includes(dw)) out.push('DELIVERY'); // senza orario (scelta dell'utente)
    if ((state.managers || []).some((m) => (m.orderDays || []).includes(dw))) out.push('ORDINE');
    const M = window.TurniManager;
    if (M && M.carpiWeek(state, T.mondayOf(day))) {
      const cd = M.carpiDays(state);
      if (dw === cd.sm || dw === cd.rm) out.push('CARPIGIANI');
    }
    return out.join(' · ');
  }

  /** Ore lavorate nell'ora h (5..28) da una lista di turni. */
  const oreIn = (list, h) => list.reduce((t, s) => t + Math.max(0, Math.min(s.end, (h + 1) * 60) - Math.max(s.start, h * 60)), 0) / 60;

  function svg(day) {
    const d = dati(day), ctx = d.ctx;
    const out = [];
    const t = (x, y, s, o = {}) => out.push(`<text x="${x}" y="${y}" font-size="${o.fs || 1.9}" ${o.b ? 'font-weight="700"' : ''} ${o.a ? `text-anchor="${o.a}"` : ''} fill="${o.c || '#000'}" ${o.i ? 'font-style="italic"' : ''} ${o.tr ? `transform="${o.tr}"` : ''}>${X(s)}</text>`);
    const r = (x, y, w, h, o = {}) => out.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${o.f || 'none'}" stroke="${o.s || 'none'}" stroke-width="${o.sw || 0.15}"/>`);
    const l = (x1, y1, x2, y2, c = THIN, w = 0.15) => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="${w}"/>`);

    // barra gialla con le ore 5…24, 1…5
    const hourBar = (y, title) => {
      // fascia gialla unica (senza divisioni); ogni ora è scritta proprio sopra la sua linea verticale marcata
      r(X_GS, y, 98 * QW, 2.2, { f: YEL, s: LINE });
      for (let i = 0; i <= 24; i++) { const h = (5 + i) % 24 || 24; t(X_G + i * 4 * QW, y + 1.65, h, { fs: 1.4, b: 1, a: 'middle' }); }
      if (title) t(X_G + 48 * QW, y - 0.6, title, { fs: 2, b: 1, a: 'middle', i: 1 });
    };
    // una sezione: intestazione + righe; rows = turni (null = riga vuota)
    const section = (y0, title, n, rows) => {
      t(X_POS + 1, y0 + 4, 'Postazione', { fs: 1.4, c: '#444' }); t(X_NAME + 1, y0 + 4, 'NOME', { fs: 2 }); t(X_T1 + 0.5, y0 + 4, 'ORARIO', { fs: 1.9 });
      hourBar(y0 + 2.4, title);
      const y = y0 + 5;
      const gridAt = out.length; // le barre vanno sotto la griglia: le linee restano visibili sopra il colore
      // griglia
      r(X_POS, y, X_T2 + 6.5 - X_POS, n * RH, { s: LINE, sw: 0.2 });
      r(X_GS, y, 98 * QW, n * RH, { s: LINE, sw: 0.2 });
      for (let i = 1; i < n; i++) { l(X_POS, y + i * RH, X_T2 + 6.5, y + i * RH, '#000', 0.15); l(X_GS, y + i * RH, X_GE, y + i * RH, '#000', 0.15); }
      [X_NAME, X_T1, X_T2].forEach((x) => l(x, y, x, y + n * RH, LINE, 0.12));
      for (let q = 0; q <= 96; q++) l(X_G + q * QW, y, X_G + q * QW, y + n * RH, '#000', q % 4 ? 0.15 : 0.35); // ore: linee marcate
      // turni
      rows.slice(0, n).forEach((s, i) => {
        if (!s) return;
        const yy = y + i * RH, ty = yy + RH - 0.6;
        let who, post, col;
        if (s.managerId != null) { const m = (state.managers || []).find((x) => x.id === s.managerId); who = name(m); post = m.role === 'SHIFT' ? 'SHIFT' : 'RDM'; col = '#1f5f46'; }
        else { const e = ctx.byId.get(s.employeeId), lim = T.limitOf(ctx, e.id, s.day); who = name(e); post = lim ? 'RICHIESTA' : POST[s.station] || ((T.STATIONS[s.station] || {}).short || ''); col = COL[s.station] || (T.STATIONS[s.station] || {}).color || '#888'; }
        t(X_NAME - 0.6, ty, post, { fs: 1.25, a: 'end' });
        t(X_NAME + 0.6, ty, who, { fs: 1.6 });
        t(X_T1 + 3.25, ty, fmt(s.start), { fs: 1.55, a: 'middle' }); t(X_T2 + 3.25, ty, fmt(s.end), { fs: 1.55, a: 'middle' });
        const a = Math.max(-1, (s.start - 300) / 15), b = Math.min(97, (s.end - 300) / 15);
        // come sul foglio di carta: la barra riempie tutte le caselle, da linea a linea
        out.splice(gridAt, 0, `<rect x="${X_G + a * QW}" y="${yy}" width="${(b - a) * QW}" height="${RH}" fill="${s.x ? '#e4e4e4' : col}"/>`);
        if (s.x) { // la X su tutto il turno, come a penna, e il nome barrato
          l(X_G + a * QW, yy, X_G + b * QW, yy + RH, '#000', 0.45); l(X_G + a * QW, yy + RH, X_G + b * QW, yy, '#000', 0.45);
          l(X_NAME + 0.5, yy + RH / 2, X_GS - 0.6, yy + RH / 2, '#000', 0.25);
        }
      });
      return y + n * RH;
    };
    // riquadro a destra con titolo verticale verde
    // riquadro a destra (n righe, sulle stesse righe della griglia a sinistra) con titolo verticale verde
    const box = (y, n, title) => {
      const h = n * RH;
      r(X_R, y, RW, h, { s: LINE, sw: 0.2 });
      r(X_R + RW - 3.2, y, 3.2, h, { f: GREEN });
      t(X_R + RW - 1, y + h / 2, title, { fs: 1.7, b: 1, c: '#fff', a: 'middle', tr: `rotate(-90 ${X_R + RW - 1} ${y + h / 2})` });
      l(X_R + (RW - 3.2) / 2, y, X_R + (RW - 3.2) / 2, y + h, THIN, 0.15);
      for (let i = 1; i < n; i++) l(X_R, y + i * RH, X_R + RW - 3.2, y + i * RH, THIN, 0.15);
    };
    // elenco (riposi, ferie): titolo verde su 2 righe, poi un nome per riga, su due colonne
    const listBox = (y, n, title, items) => {
      r(X_R, y, RW, 2 * RH, { f: GREEN }); t(X_R + RW / 2, y + 2 * RH - 1.2, title, { fs: 2.6, b: 1, c: '#fff', a: 'middle' });
      const y1 = y + 2 * RH, per = n - 2;
      r(X_R, y1, RW, per * RH, { s: LINE, sw: 0.2 });
      l(X_R + RW / 2, y1, X_R + RW / 2, y1 + per * RH, THIN, 0.15);
      for (let i = 1; i < per; i++) l(X_R, y1 + i * RH, X_R + RW, y1 + i * RH, THIN, 0.15);
      items.slice(0, per * 2).forEach((s, i) => {
        const x = X_R + (i >= per ? RW / 2 : 0), yy = y1 + (i % per) * RH;
        t(x + 0.6, yy + RH - 0.6, s, { fs: 1.45 });
      });
    };

    // intestazione
    const p = new Date(day * 864e5);
    const notaAlto = noteGiorno(day);
    // la riga sotto la scritta c'è sempre (anche nei giorni senza scritta), lunga almeno come sul foglio di carta
    if (notaAlto) t(0, 4, notaAlto, { fs: 1.8, b: 1, i: 1 });
    l(0, 5, Math.max(40, Math.min(70, notaAlto.length * 1.15 + 1)), 5, '#000', 0.15);
    const cfg = state.config || {}, marchio = (cfg.marchio || '').trim(), locale = (cfg.storeName || '').trim().toUpperCase();
    if (marchio) { t(98, 6, marchio, { fs: 4.2, b: 1, a: 'end' }); t(102, 6, locale, { fs: 4 }); } else t(100, 6, locale, { fs: 4, a: 'middle' });
    t(152, 6, T.DOW_LONG[T.dow(day)], { fs: 3 }); t(172, 6, p.getUTCDate(), { fs: 3.4, b: 1, a: 'middle' }); t(178, 6, MESI[p.getUTCMonth()], { fs: 3 });

    // sezioni: le righe crew riempiono lo spazio che resta
    const nM = 12, nH = Math.max(12, d.hosp.length + 1), nD = Math.max(10, d.doppi.length + 1);
    const TOT_H = 5 * 2.6 + 6;
    const free = H - 9 - 4 * 8 - TOT_H - (nM + nH + nD) * RH;
    const nC = Math.max(d.crewRows.length + 1, Math.floor(free / RH));
    let y = 9;
    const yM = y; y = section(y, 'MANAGER', nM, d.mg.map((x) => x.s)) + 3;
    const yH = y; y = section(y, 'HOSPITALITY', nH, d.hosp) + 3;
    const yC = y; y = section(y, 'CREW', nC, d.crewRows) + 3;
    const yD = y; y = section(y, 'DOPPI TURNI', nD, d.doppi) + 2.5;

    // ore per fascia oraria (manager e VLH non si contano)
    const viene = (s) => s && !s.x;
    const hosp = d.hosp.filter(viene), crew = d.crewRows.filter(viene), dop = d.doppi.filter(viene);
    const mgS = d.mg.map((x) => x.s).filter(viene);
    const rowsT = [['ORE MANAGER', mgS.length ? mgS : null], ['ORE HOSPITALITY', hosp], ['ORE CREW', crew], ['ORE DOPPI TURNI', dop], ['Totali', mgS.concat(hosp, crew, dop)]];
    rowsT.forEach(([lab, list], i) => {
      const yy = y + i * 2.6, bold = lab === 'Totali';
      t(X_T2 - 1, yy + 2, lab, { fs: 1.5, b: 1, i: 1, a: 'end' });
      r(X_T2, yy, 6.5, 2.6, { s: LINE, sw: 0.12 });
      if (list) t(X_T2 + 3.25, yy + 2, num(list.reduce((s, x) => s + x.end - x.start, 0) / 60), { fs: 1.5, b: bold, a: 'middle' });
      for (let k = 0; k < 24; k++) {
        r(X_G + k * 4 * QW, yy, 4 * QW, 2.6, { s: LINE, sw: 0.1, f: bold ? '#eef4ef' : 'none' });
        if (list) t(X_G + k * 4 * QW + 2, yy + 2, num(oreIn(list, 5 + k)), { fs: 1.4, b: bold, a: 'middle' });
      }
    });
    hourBar(y + 5 * 2.6 + 0.8);

    // colonna destra
    // colonna destra: ogni riquadro parte dalla prima riga della sua sezione e usa le stesse righe
    const row0 = (yS) => yS + 5;
    box(row0(yM), nM, 'CAMBI TURNO / ASSENZE');
    // 104 e malattie vanno qui (nome | motivo), non tra le ferie
    const IN_ASS = ['P104', 'MALATTIA', 'ASSENTE'], cw = (RW - 3.2) / 2;
    d.assenze.filter((x) => IN_ASS.includes(x.a.type)).map((x) => [name(x.e), T.absenceInfo(x.a.type).label])
      .sort((a, b) => a[0].localeCompare(b[0], 'it')).slice(0, nM).forEach(([n, why], i) => {
        const yy = row0(yM) + i * RH;
        t(X_R + 0.6, yy + RH - 0.6, n, { fs: 1.45 }); t(X_R + cw + 0.6, yy + RH - 0.6, why, { fs: 1.45 });
      });
    box(row0(yH), nH, 'COMPLEANNI');
    const c0 = row0(yC), nTr = Math.round(nC * 0.2), nPu = Math.round(nC * 0.22), nRi = Math.floor((nC - nTr - nPu - 3) / 2), nFe = nC - nTr - nPu - 3 - nRi;
    box(c0, nTr, 'TRAINING');
    box(c0 + (nTr + 1) * RH, nPu, 'PULIZIE E MANUTENZIONI');
    listBox(c0 + (nTr + nPu + 2) * RH, nRi, 'RIPOSI', d.riposi.map(name).sort((a, b) => a.localeCompare(b, 'it')));
    listBox(c0 + (nTr + nPu + nRi + 3) * RH, nFe, 'FERIE', d.assenze.filter((x) => !IN_ASS.includes(x.a.type)).map((x) => name(x.e) + (x.a.type === 'FERIE' ? '' : ` (${T.absenceInfo(x.a.type).label})`)).sort((a, b) => a.localeCompare(b, 'it')));
    box(row0(yD), nD, 'NOTE');
    if (cfg.societa) t(W - 1, H - 2, String(cfg.societa).toUpperCase(), { fs: 2.6, b: 1, a: 'end', c: GREEN });

    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMin meet" font-family="Arial, Helvetica, sans-serif" shape-rendering="geometricPrecision" text-rendering="geometricPrecision">${out.join('')}</svg>`;
  }

  // stile: invisibile a schermo, in stampa su un foglio A4 verticale dopo il nostro lineare
  const css = document.createElement('style');
  css.textContent = `#lin-uff{display:none}
    @page uff { size: A4 portrait; margin: 0; }
    @media print { #lin-uff{display:block;page:uff;break-before:page;-webkit-print-color-adjust:exact;print-color-adjust:exact} #lin-uff{padding:6mm;box-sizing:border-box} #lin-uff svg{display:block;width:100%;height:auto;max-height:283mm;margin:0 auto} }`;
  document.head.appendChild(css);

  function prepara() {
    const old = document.getElementById('lin-uff'); if (old) old.remove();
    if (typeof ui === 'undefined' || ui.view !== 'giornaliero') return;
    const div = document.createElement('div'); div.id = 'lin-uff';
    try { div.innerHTML = svg(ui.day); } catch (e) { console.error('Lineare ufficiale:', e); return; }
    document.body.appendChild(div);
  }
  window.addEventListener('beforeprint', prepara);
  window.addEventListener('afterprint', () => { const x = document.getElementById('lin-uff'); if (x) x.remove(); });
  /**
   * Il lineare ufficiale come file PDF (A4 verticale), senza passare dalla stampa: il foglio si disegna a 300 dpi e si
   * mette in un PDF fatto qui (un'immagine per pagina, compressa senza perdere qualità). Restituisce un Blob.
   */
  async function pdf(day) {
    const DPI = 300, mm = DPI / 25.4, PW = Math.round(210 * mm), PH = Math.round(297 * mm);
    const src = svg(day).replace('<svg ', `<svg width="${Math.round(W * mm)}" height="${Math.round(H * mm)}" `);
    const img = new Image(), url = URL.createObjectURL(new Blob([src], { type: 'image/svg+xml' }));
    try { await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('Disegno del lineare non riuscito')); img.src = url; }); }
    finally { URL.revokeObjectURL(url); }
    const c = document.createElement('canvas'); c.width = PW; c.height = PH;
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, PW, PH);
    g.drawImage(img, Math.round(6 * mm), Math.round(6 * mm), Math.round(W * mm), Math.round(H * mm));
    const px = g.getImageData(0, 0, PW, PH).data, rgb = new Uint8Array(PW * PH * 3);
    for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
    let dati, filtro;
    if (typeof CompressionStream === 'function') { dati = new Uint8Array(await new Response(new Blob([rgb]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer()); filtro = '/FlateDecode'; }
    else { dati = new Uint8Array(await (await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.95))).arrayBuffer()); filtro = '/DCTDecode'; }
    // PDF minimo: catalogo, pagine, pagina, immagine, disegno
    const enc = (t) => new TextEncoder().encode(t), parti = [], pos = [];
    let n = 0; const add = (x) => { const b = typeof x === 'string' ? enc(x) : x; parti.push(b); n += b.length; };
    const obj = (k, corpo, flusso) => { pos[k] = n; add(`${k} 0 obj\n${corpo}\n`); if (flusso) { add('stream\n'); add(flusso); add('\nendstream\n'); } add('endobj\n'); };
    const disegno = enc('q 595.28 0 0 841.89 0 0 cm /Im0 Do Q');
    add('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    obj(3, '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>');
    obj(4, `<< /Type /XObject /Subtype /Image /Width ${PW} /Height ${PH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter ${filtro} /Length ${dati.length} >>`, dati);
    obj(5, `<< /Length ${disegno.length} >>`, disegno);
    const xref = n;
    add(`xref\n0 6\n0000000000 65535 f \n${pos.slice(1).map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parti, { type: 'application/pdf' });
  }
  /** Nome del file: "Lineare Collestrada 22-12-2026.pdf" */
  function nomeFile(day) {
    const p = new Date(day * 864e5), d = (x) => String(x).padStart(2, '0');
    const loc = String((state.config || {}).storeName || '').replace(/[\\/:*?"<>|]+/g, ' ').trim();
    return `Lineare ${loc ? loc + ' ' : ''}${d(p.getUTCDate())}-${d(p.getUTCMonth() + 1)}-${p.getUTCFullYear()}.pdf`;
  }
  window.LineareUfficiale = { svg, prepara, pdf, nomeFile };
})();
