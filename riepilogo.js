/*
 * Riepilogo settimanale degli orari, come i fogli Excel di riepilogo dei reparti:
 * una tabella per Manager, Hospitality, Crew e Doppi; righe = persone, colonne = lunedì…domenica,
 * nelle caselle l'orario ("7:30 14:30") oppure RIPOSO, FERIE, ASSENTE, MALATTIA…
 * Anteprima nell'app, stampa (anche "Salva come PDF") ed export in Excel (.xlsx, senza librerie esterne).
 * Marchio, nome del locale e società vengono dai dati del manager (Regole), non dal codice.
 */
(function () {
  'use strict';
  const MESI = ['GENNAIO', 'FEBBRAIO', 'MARZO', 'APRILE', 'MAGGIO', 'GIUGNO', 'LUGLIO', 'AGOSTO', 'SETTEMBRE', 'OTTOBRE', 'NOVEMBRE', 'DICEMBRE'];
  const GIORNI = ['LUNEDÌ', 'MARTEDÌ', 'MERCOLEDÌ', 'GIOVEDÌ', 'VENERDÌ', 'SABATO', 'DOMENICA'];
  const SEZIONI = [['MANAGER', 'ORARI MANAGER'], ['HOSPITALITY', 'ORARI HOSPITALITY'], ['CREW', 'ORARI CREW'], ['DOPPI', 'ORARI DOPPI']];
  const X = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const dataOf = (day) => { const d = new Date(day * 864e5); return { g: d.getUTCDate(), m: MESI[d.getUTCMonth()], y: d.getUTCFullYear() }; };
  const orario = (s) => `${T.fmtTime(s.start)} ${T.fmtTime(s.end)}`;
  // dicitura dei giorni senza turno: RIPOSO, FERIE, ASSENTE, MALATTIA, INFORTUNIO, CHIUSO
  // 104 e congedo: scritti in blu su sfondo bianco, come i riposi
  const EVID = ['P104', 'CONGEDO'];
  const absTxt = (a) => (a.type === 'CHIUSURA' ? 'CHIUSO' : T.absenceInfo(a.type).label.toUpperCase());

  /** Le 4 tabelle della settimana ws: { key, title, rows: [{ name, cells: [{ txt, kind }] × 7 }] }. kind: turno | riposo | assenza | vuoto */
  function tabelle(ws) {
    const ctx = T.makeCtx(state, ws), days = [0, 1, 2, 3, 4, 5, 6].map((k) => ws + k);
    const byName = (a, b) => T.fullName(a).localeCompare(T.fullName(b), 'it');
    const week = ctx.shifts.filter((s) => s.day >= ws && s.day <= ws + 6);
    const absOf = (id, d) => (state.absences || []).find((a) => a.employeeId === id && d >= a.from && d <= a.to);
    const cellEmp = (e, d, doppio) => {
      const s = week.filter((x) => x.employeeId === e.id && x.day === d && !!x.doppio === doppio).sort((a, b) => a.start - b.start);
      if (s.length) return { txt: s.map(orario).join(' · '), kind: 'turno' };
      if (!T.started(e, d)) return { txt: '', kind: 'vuoto' };
      const a = T.absenceOn(ctx, e.id, d);
      if (a) return { txt: absTxt(a), kind: EVID.includes(a.type) ? 'evid' : 'assenza' };
      if (T.isRest(e, d)) return { txt: 'RIPOSO', kind: 'riposo' };
      return doppio ? { txt: 'X', kind: 'vuoto' } : { txt: '', kind: 'vuoto' };
    };
    const out = {};
    // manager: giorno senza turno e senza assenza = riposo
    const mgrs = (state.managers || []).filter((m) => m.active !== false).sort(byName);
    out.MANAGER = mgrs.map((m) => ({ name: T.fullName(m), cells: days.map((d) => {
      const s = (state.mgrShifts || []).filter((x) => x.managerId === m.id && x.day === d).sort((a, b) => a.start - b.start);
      if (s.length) return { txt: s.map(orario).join(' · '), kind: 'turno' };
      const a = absOf(m.id, d);
      return a ? { txt: absTxt(a), kind: EVID.includes(a.type) ? 'evid' : 'assenza' } : { txt: 'RIPOSO', kind: 'riposo' };
    }) }));
    const emps = ctx.employees.filter((e) => days.some((d) => T.started(e, d))).sort(byName);
    for (const type of ['HOSPITALITY', 'CREW']) out[type] = emps.filter((e) => e.type === type).map((e) => ({ name: T.fullName(e), cells: days.map((d) => cellEmp(e, d, false)) }));
    // doppi: chi li fa di solito (sezione Doppi) o chi ne ha uno questa settimana; "X" = niente doppio quel giorno
    out.DOPPI = emps.filter((e) => (e.doubleDays || 0) > 0 || week.some((s) => s.doppio && s.employeeId === e.id))
      .map((e) => ({ name: T.fullName(e), cells: days.map((d) => cellEmp(e, d, true)) }));
    return SEZIONI.map(([key, title]) => ({ key, title, rows: out[key] }));
  }

  /**
   * Controllo ore: per ogni persona (manager, hospitality, crew) le ore lavorate giorno per giorno, il totale,
   * le ore di contratto della settimana (già ridotte per ferie, 104, congedi…) e la differenza.
   * Manager: ore lavorate senza la pausa dei turni lunghi, come nell'app. Crew e hospitality: doppi compresi.
   */
  function controllo(ws) {
    const ctx = T.makeCtx(state, ws), days = [0, 1, 2, 3, 4, 5, 6].map((k) => ws + k), M = window.TurniManager;
    const byName = (a, b) => T.fullName(a).localeCompare(T.fullName(b), 'it');
    const groups = [];
    const mgrs = (state.managers || []).filter((m) => m.active !== false).sort(byName);
    if (mgrs.length) groups.push({ label: 'MANAGER', rows: mgrs.map((m) => {
      const d = days.map((day) => (state.mgrShifts || []).filter((x) => x.managerId === m.id && x.day === day).reduce((t, x) => t + (M ? M.workOf(x.end - x.start, state) : x.end - x.start), 0));
      return { name: T.fullName(m), days: d, tot: d.reduce((a, b) => a + b, 0), dbl: 0, contr: M ? M.targetOf(state, m, ws) : null };
    }) });
    const emps = ctx.employees.filter((e) => days.some((d) => T.started(e, d))).sort(byName);
    for (const [type, label] of [['HOSPITALITY', 'HOSPITALITY'], ['CREW', 'CREW']]) {
      const list = emps.filter((e) => e.type === type);
      if (list.length) groups.push({ label, rows: list.map((e) => {
        const d = days.map((day) => ctx.shifts.filter((x) => x.employeeId === e.id && x.day === day).reduce((t, x) => t + (x.end - x.start), 0));
        // i doppi fanno parte del contratto: si aggiungono alle ore di contratto, così non risultano ore in più
        const dbl = T.doubleWorked(ctx, e.id);
        return { name: T.fullName(e), days: d, tot: d.reduce((a, b) => a + b, 0), dbl, contr: T.target(ctx, e) + dbl };
      }) });
    }
    return { key: 'ORE', title: 'CONTROLLO ORE', groups };
  }
  const oreTxt = (m) => { if (!m) return ''; const h = Math.floor(Math.abs(m) / 60), r = Math.abs(m) % 60; return `${m < 0 ? '−' : ''}${h}${r ? ':' + String(r).padStart(2, '0') : ''}`; };
  const diffTxt = (r) => (r.contr == null ? '' : r.tot === r.contr ? '0' : (r.tot > r.contr ? '+' : '') + oreTxt(r.tot - r.contr));

  function intestazione(ws) {
    const c = state.config || {}, a = dataOf(ws), b = dataOf(ws + 6);
    return { marchio: (c.marchio || '').trim(), locale: (c.storeName || '').trim(), societa: (c.societa || '').trim(), dal: a, al: b };
  }

  // ---------- anteprima e stampa ----------
  function htmlTabella(t, h) {
    const head = `<div class="rp-head"><div class="rp-brand">${h.marchio ? `<b>${X(h.marchio)}</b>` : ''}${h.locale ? `<span>${X(h.locale)}</span>` : ''}</div>
      <div class="rp-title">${X(t.title)}</div>
      <div class="rp-dates"><div><small>DAL</small><b>${h.dal.g}</b> ${h.dal.m}</div><div><small>AL</small><b>${h.al.g}</b> ${h.al.m}</div></div></div>`;
    const rows = t.rows.length ? t.rows.map((r) => `<tr><td class="rp-name">${X(r.name)}</td>${r.cells.map((c) => `<td class="rp-${c.kind}">${X(c.txt)}</td>`).join('')}</tr>`).join('')
      : '<tr><td class="rp-name rp-vuoto" colspan="8">Nessuna persona in questa tabella</td></tr>';
    return `<section class="rp-sheet${VERT(t) ? ' rp-vert' : ''}">${head}<table class="rp-table"><thead><tr><th></th>${GIORNI.map((g) => `<th>${g}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>
      ${h.societa ? `<div class="rp-foot">${X(h.societa.toUpperCase())}</div>` : ''}</section>`;
  }

  function htmlControllo(t, h) {
    const head = `<div class="rp-head"><div class="rp-brand">${h.marchio ? `<b>${X(h.marchio)}</b>` : ''}${h.locale ? `<span>${X(h.locale)}</span>` : ''}</div>
      <div class="rp-title">${X(t.title)}</div>
      <div class="rp-dates"><div><small>DAL</small><b>${h.dal.g}</b> ${h.dal.m}</div><div><small>AL</small><b>${h.al.g}</b> ${h.al.m}</div></div></div>`;
    const body = t.groups.map((g) => `<tr class="rp-grp"><td colspan="12">${X(g.label)} (${g.rows.length})</td></tr>` + g.rows.map((r) => {
      const df = r.contr == null ? 0 : r.tot - r.contr;
      return `<tr><td class="rp-name">${X(r.name)}</td>${r.days.map((m) => `<td>${oreTxt(m)}</td>`).join('')}<td class="rp-tot">${oreTxt(r.tot) || '0'}</td><td>${oreTxt(r.dbl)}</td><td>${r.contr == null ? '' : oreTxt(r.contr) || '0'}</td><td class="rp-diff${df > 0 ? ' piu' : df < 0 ? ' meno' : ''}">${diffTxt(r)}</td></tr>`;
    }).join('') + `<tr class="rp-sum"><td class="rp-name">Totale ${X(g.label.toLowerCase())}</td>${[0, 1, 2, 3, 4, 5, 6].map((k) => `<td>${oreTxt(g.rows.reduce((a, r) => a + r.days[k], 0))}</td>`).join('')}<td class="rp-tot">${oreTxt(g.rows.reduce((a, r) => a + r.tot, 0))}</td><td>${oreTxt(g.rows.reduce((a, r) => a + (r.dbl || 0), 0))}</td><td>${oreTxt(g.rows.reduce((a, r) => a + (r.contr || 0), 0))}</td><td></td></tr>`).join('');
    return `<section class="rp-sheet rp-ore">${head}<table class="rp-table"><thead><tr><th></th>${GIORNI.map((g) => `<th>${g.slice(0, 3)}</th>`).join('')}<th>TOTALE</th><th>DI CUI DOPPI</th><th>CONTRATTO</th><th>DIFFERENZA</th></tr></thead><tbody>${body || '<tr><td class="rp-name rp-vuoto" colspan="12">Nessuna persona</td></tr>'}</tbody></table>
      <div class="rp-note">Ore lavorate (i manager senza la pausa dei turni lunghi; crew e hospitality con i doppi). Contratto: ore della settimana, già ridotte per ferie, malattie, 104 e congedi; i doppi fanno parte del contratto (non sono ore in più).</div>
      ${h.societa ? `<div class="rp-foot">${X(h.societa.toUpperCase())}</div>` : ''}</section>`;
  }
  // in stampa: manager (e controllo ore) in orizzontale; crew, hospitality e doppi in verticale
  const VERT = (t) => ['HOSPITALITY', 'CREW', 'DOPPI'].includes(t.key);
  const htmlDi = (t, h) => (t.key === 'ORE' ? htmlControllo(t, h) : htmlTabella(t, h));
  /** Tutti i fogli della settimana: le 4 tabelle degli orari + il controllo ore. */
  const fogli = (ws) => [...tabelle(ws), controllo(ws)];

  const css = document.createElement('style');
  css.textContent = `
    .rp-sheet { background:#fff; color:#000; padding:14px 16px; margin:0 auto 16px; max-width:1180px; border:1px solid #ddd; font-family:Arial, Helvetica, sans-serif; }
    .rp-head { display:flex; align-items:center; gap:18px; margin-bottom:12px; }
    .rp-brand { min-width:120px; display:flex; flex-direction:column; font-size:13px; line-height:1.2; }
    .rp-brand b { font-size:16px; }
    .rp-title { flex:1; font-size:34px; white-space:nowrap; font-weight:400; letter-spacing:.5px; }
    .rp-dates { display:flex; gap:22px; white-space:nowrap; } .rp-dates div { text-align:center; font-size:16px; }
    .rp-dates small { display:block; font-size:10px; } .rp-dates b { font-size:26px; font-weight:400; margin-right:4px; }
    .rp-table { width:100%; border-collapse:collapse; table-layout:fixed; font-size:12.5px; }
    .rp-table th { font-weight:400; font-size:12px; padding:2px; }
    .rp-table th:first-child { width:25%; }
    .rp-table td { border:1.5px solid #000; height:26px; padding:2px 3px; text-align:center; white-space:nowrap; overflow:hidden; }
    .rp-table td.rp-name { text-align:left; font-size:13px; text-overflow:ellipsis; }
    .rp-table td.rp-riposo { color:#1d3fc4; text-align:left; }
    .rp-table td.rp-assenza { text-align:left; }
    .rp-table td.rp-evid { color:#1d3fc4; text-align:left; }
    .rp-foot { text-align:right; font-weight:700; font-size:11px; margin-top:6px; }
    .rp-preview .rp-sheet { min-width:900px; }
    .rp-ore .rp-table th:first-child { width:22%; }
    .rp-ore .rp-table td { height:19px; font-size:11.5px; padding:1px 3px; }
    .rp-ore .rp-table tr.rp-grp td { border:0; text-align:left; font-weight:700; padding-top:10px; height:auto; }
    .rp-ore .rp-table tr.rp-sum td { font-weight:700; border-top:2.5px solid #000; }
    .rp-ore .rp-table td.rp-tot { font-weight:700; }
    .rp-ore .rp-table td.rp-diff.piu { color:#9a3412; font-weight:700; } .rp-ore .rp-table td.rp-diff.meno { color:#1d3fc4; font-weight:700; }
    .rp-note { font-size:10.5px; color:#444; margin-top:6px; }
    .modal.rp-modal { max-width:1180px; width:96vw; }
    .rp-bar { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-bottom:12px; }
    #rp-print { display:none; }
    @page riep { size: A4 landscape; margin: 8mm; }
    @page riepv { size: A4 portrait; margin: 8mm; }
    @media print {
      html, body.rp-printing { background:#fff !important; }
      body.rp-printing > *:not(#rp-print) { display:none !important; }
      body.rp-printing #rp-print { display:block; }
      #rp-print .rp-sheet { page: riep; break-after: page; border:0; padding:0; margin:0; max-width:none; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
      #rp-print .rp-sheet.rp-vert { page: riepv; }
      #rp-print .rp-sheet:last-child { break-after: auto; }
    }`;
  document.head.appendChild(css);

  let scelta = 'TUTTE';
  function apri(ws = ui.ws) {
    const tt = fogli(ws), h = intestazione(ws);
    const vis = tt.filter((t) => scelta === 'TUTTE' || t.key === scelta);
    const btn = (k, l) => `<button class="${scelta === k ? 'on' : ''}" onclick="Riepilogo.scegli('${k}',${ws})">${l}</button>`;
    showModal(`<div class="rp-bar"><h3 style="margin:0;flex:1">📄 Riepilogo orari · ${X(T.weekLabel(ws))}</h3>
        <button class="btn" onclick="closeModal()">Chiudi</button></div>
      <div class="rp-bar"><div class="seg">${btn('TUTTE', 'Tutte')}${tt.map((t) => btn(t.key, t.key === 'ORE' ? 'Controllo ore' : t.key[0] + t.key.slice(1).toLowerCase())).join('')}</div>
        <div class="spacer" style="flex:1"></div>
        <button class="btn" onclick="Riepilogo.stampa(${ws})" title="Dalla finestra di stampa puoi anche scegliere &quot;Salva come PDF&quot;">🖨 Stampa / PDF</button>
        <button class="btn primary" onclick="Riepilogo.excel(${ws})">⬇ Excel</button></div>
      <div class="small muted" style="margin-bottom:8px">${scelta === 'TUTTE' ? 'In stampa ogni tabella va su un foglio A4: manager e controllo ore in orizzontale, hospitality, crew e doppi in verticale.' : 'Si stampa e si esporta la tabella scelta.'} Per il PDF: 🖨 Stampa, poi "Salva come PDF".</div>
      <div class="rp-preview" style="overflow:auto;max-height:65vh;background:#f3f4f6;padding:10px">${vis.map((t) => htmlDi(t, h)).join('')}</div>`);
    const m = document.querySelector('#modal .modal'); if (m) m.classList.add('rp-modal');
  }
  /**
   * Ogni foglio deve stare in UNA pagina A4 orizzontale (297×210 mm, margini 8 mm → 281×194 mm):
   * si misura il foglio alla larghezza della pagina e, se è più alto, lo si rimpicciolisce quanto basta.
   */
  function adatta(div) {
    const MM = 96 / 25.4; // pagina utile: 281×194 mm in orizzontale, 194×281 mm in verticale
    div.style.cssText = 'display:block;position:absolute;left:-20000px;top:0';
    for (const sh of div.querySelectorAll('.rp-sheet')) {
      const vert = sh.classList.contains('rp-vert'), W = (vert ? 194 : 281) * MM, H = (vert ? 281 : 194) * MM * 0.9; // 10% di margine: in stampa caratteri e righe vengono un po' diversi
      sh.style.zoom = ''; sh.style.padding = '0'; sh.style.margin = '0'; sh.style.border = '0'; sh.style.maxWidth = 'none'; sh.style.width = W + 'px';
      const hgt = sh.getBoundingClientRect().height;
      if (hgt > H) sh.style.zoom = String(Math.floor((H / hgt) * 1000) / 1000);
    }
    div.style.cssText = '';
  }
  function stampa(ws) {
    const tt = fogli(ws).filter((t) => scelta === 'TUTTE' || t.key === scelta), h = intestazione(ws);
    let div = document.getElementById('rp-print');
    if (!div) { div = document.createElement('div'); div.id = 'rp-print'; document.body.appendChild(div); }
    div.innerHTML = tt.map((t) => htmlDi(t, h)).join('');
    adatta(div);
    document.body.classList.add('rp-printing');
    const fine = () => { document.body.classList.remove('rp-printing'); div.innerHTML = ''; window.removeEventListener('afterprint', fine); };
    window.addEventListener('afterprint', fine);
    window.print();
  }

  // ---------- Excel (.xlsx) ----------
  // un .xlsx è un archivio zip di file XML: qui lo si costruisce a mano (zip senza compressione)
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const enc = new TextEncoder(), parts = [], central = [];
    let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, text] of files) {
      const nm = enc.encode(name), data = enc.encode(text), crc = crc32(data);
      const common = [...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nm.length), ...u16(0)];
      const local = new Uint8Array([...u32(0x04034b50), ...common]);
      parts.push(local, nm, data);
      central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...common, ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nm);
      off += local.length + nm.length + data.length;
    }
    const cSize = central.reduce((t, p) => t + p.length, 0);
    const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(cSize), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...central, end], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  const xe = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  // stili: 0 normale · 1 titolo · 2 giorni · 3 nome (bordo) · 4 orario (bordo, centrato) · 5 riposo (bordo, blu) · 6 assenza (bordo) · 7 "DAL/AL" · 8 numero data · 9 mese · 10 marchio · 11 società · 12 104/congedo (giallo, grassetto)
  const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="9"><font><sz val="12"/><name val="Arial"/></font><font><sz val="32"/><name val="Arial"/></font><font><sz val="11"/><name val="Arial"/></font><font><sz val="13"/><name val="Arial"/></font>
<font><sz val="12"/><color rgb="FF1D3FC4"/><name val="Arial"/></font><font><sz val="9"/><name val="Arial"/></font><font><sz val="24"/><name val="Arial"/></font><font><b/><sz val="14"/><name val="Arial"/></font><font><b/><sz val="12"/><name val="Arial"/></font></fonts>
<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFE14D"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FF000000"/></left><right style="thin"><color rgb="FF000000"/></right><top style="thin"><color rgb="FF000000"/></top><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="13">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center" vertical="bottom"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="5" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="center"/></xf>
<xf numFmtId="0" fontId="6" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>
<xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="right"/></xf>
<xf numFmtId="0" fontId="8" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
</cellXfs></styleSheet>`;
  const COLS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  function foglio(t, h) {
    const rows = [], ref = (c, r) => COLS[c] + r;
    const cell = (c, r, v, s) => (v === '' ? `<c r="${ref(c, r)}" s="${s}"/>` : `<c r="${ref(c, r)}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`);
    // colonne: A nome · per ogni giorno una colonna (B…H) · I margine
    const brand = [h.marchio, h.locale].filter(Boolean).join('\n');
    rows.push(`<row r="1" ht="18" customHeight="1">${cell(4, 1, 'DAL', 7)}${cell(6, 1, 'AL', 7)}</row>`);
    rows.push(`<row r="2" ht="44" customHeight="1">${cell(0, 2, brand, 10)}${cell(1, 2, t.title, 1)}${cell(4, 2, String(h.dal.g), 8)}${cell(5, 2, h.dal.m, 9)}${cell(6, 2, String(h.al.g), 8)}${cell(7, 2, h.al.m, 9)}</row>`);
    rows.push(`<row r="4" ht="18" customHeight="1">${GIORNI.map((g, i) => cell(i + 1, 4, g, 2)).join('')}</row>`);
    let r = 5;
    for (const p of t.rows) {
      rows.push(`<row r="${r}" ht="26" customHeight="1">${cell(0, r, p.name, 3)}${p.cells.map((c, i) => cell(i + 1, r, c.txt, c.kind === 'riposo' || c.kind === 'evid' ? 5 : c.kind === 'assenza' ? 6 : 4)).join('')}</row>`);
      r++;
    }
    // righe vuote con i bordi, come nel modello (per aggiunte a mano), fino ad almeno 20 righe
    for (; r < Math.max(25, 5 + t.rows.length + 3); r++) rows.push(`<row r="${r}" ht="26" customHeight="1">${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => cell(i, r, '', i ? 4 : 3)).join('')}</row>`);
    if (h.societa) rows.push(`<row r="${r + 1}">${cell(7, r + 1, h.societa.toUpperCase(), 11)}</row>`);
    const widths = [30, 16, 16, 16, 16, 16, 16, 16];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
<mergeCells count="1"><mergeCell ref="B2:D2"/></mergeCells>
<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
<pageSetup paperSize="9" orientation="${VERT(t) ? 'portrait' : 'landscape'}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
  function foglioControllo(t, h) {
    const rows = [], ref = (c, r) => COLS[c] + r;
    const cell = (c, r, v, s) => (v === '' ? `<c r="${ref(c, r)}" s="${s}"/>` : `<c r="${ref(c, r)}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`);
    const brand = [h.marchio, h.locale].filter(Boolean).join('\n');
    rows.push(`<row r="1" ht="18" customHeight="1">${cell(6, 1, 'DAL', 7)}${cell(8, 1, 'AL', 7)}</row>`);
    rows.push(`<row r="2" ht="44" customHeight="1">${cell(0, 2, brand, 10)}${cell(1, 2, t.title, 1)}${cell(6, 2, String(h.dal.g), 8)}${cell(7, 2, h.dal.m, 9)}${cell(8, 2, String(h.al.g), 8)}${cell(9, 2, h.al.m, 9)}</row>`);
    rows.push(`<row r="4" ht="18" customHeight="1">${[...GIORNI.map((g) => g.slice(0, 3)), 'TOTALE', 'DI CUI DOPPI', 'CONTRATTO', 'DIFFERENZA'].map((g, i) => cell(i + 1, 4, g, 2)).join('')}</row>`);
    let r = 5;
    for (const g of t.groups) {
      rows.push(`<row r="${r}" ht="22" customHeight="1">${cell(0, r, `${g.label} (${g.rows.length})`, 9)}</row>`); r++;
      for (const p of g.rows) {
        const vals = [...p.days.map(oreTxt), oreTxt(p.tot) || '0', oreTxt(p.dbl), p.contr == null ? '' : oreTxt(p.contr) || '0', diffTxt(p)];
        rows.push(`<row r="${r}" ht="22" customHeight="1">${cell(0, r, p.name, 3)}${vals.map((v, i) => cell(i + 1, r, v, 4)).join('')}</row>`); r++;
      }
      const sum = [0, 1, 2, 3, 4, 5, 6].map((k) => oreTxt(g.rows.reduce((a, x) => a + x.days[k], 0)));
      rows.push(`<row r="${r}" ht="22" customHeight="1">${cell(0, r, 'Totale ' + g.label.toLowerCase(), 3)}${[...sum, oreTxt(g.rows.reduce((a, x) => a + x.tot, 0)), oreTxt(g.rows.reduce((a, x) => a + (x.dbl || 0), 0)), oreTxt(g.rows.reduce((a, x) => a + (x.contr || 0), 0)), ''].map((v, i) => cell(i + 1, r, v, 4)).join('')}</row>`); r += 2;
    }
    if (h.societa) rows.push(`<row r="${r + 1}">${cell(11, r + 1, h.societa.toUpperCase(), 11)}</row>`);
    const widths = [30, 9, 9, 9, 9, 9, 9, 9, 11, 13, 13, 13];
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>
<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
<mergeCells count="1"><mergeCell ref="B2:E2"/></mergeCells>
<printOptions horizontalCentered="1"/><pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.2" footer="0.2"/>
<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
  }
  function xlsx(ws, vuote) {
    const tt = vuote ? SEZIONI.map(([key, title]) => ({ key, title, rows: [] })) : fogli(ws).filter((t) => scelta === 'TUTTE' || t.key === scelta), h = intestazione(ws);
    const names = tt.map((t) => t.key === 'ORE' ? 'Controllo ore' : t.title.replace(/^ORARI /, 'Orari ').replace(/ (\w)(\w+)$/, (m, a, b) => ' ' + a + b.toLowerCase()));
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${tt.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${xe(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${tt.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${tt.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', STYLES],
      ...tt.map((t, i) => [`xl/worksheets/sheet${i + 1}.xml`, t.key === 'ORE' ? foglioControllo(t, h) : foglio(t, h)]),
    ];
    return zip(files);
  }
  const nomeFile = (ws) => { const a = dataOf(ws); return `Orari settimana ${String(a.g).padStart(2, '0')}-${String(new Date(ws * 864e5).getUTCMonth() + 1).padStart(2, '0')}-${a.y}${scelta === 'TUTTE' ? '' : ' ' + scelta.toLowerCase()}.xlsx`; };
  function excel(ws) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(xlsx(ws)); a.download = nomeFile(ws);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  /** Modello vuoto (stesse 4 tabelle) da compilare e ricaricare in Persone → Carica da Excel. */
  function modello() {
    const ws = T.mondayOf(T.todayDay()), a = document.createElement('a');
    a.href = URL.createObjectURL(xlsx(ws, true)); a.download = 'Modello personale.xlsx';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  window.Riepilogo = { tabelle, controllo, adatta, apri, stampa, excel, xlsx, modello, scegli: (k, ws) => { scelta = k; apri(ws); } };
})();
