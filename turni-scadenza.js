/*
 * Uscita automatica dopo un po' di inattività (computer condivisi nel locale).
 * L'ora dell'ultima attività sta nel browser: vale per tutte le schede e anche se la pagina viene chiusa e riaperta.
 * avvia({ chiave, attiva, minuti, esci }): attiva() = c'è un accesso aperto; minuti() = 0 per non uscire mai;
 * esci() può essere richiamata più volte, finché attiva() non diventa falsa.
 */
(function (root) {
  'use strict';
  const nome = (k) => 'turni-attivita-' + k;
  const segna = (k) => { try { root.localStorage.setItem(nome(k), String(Date.now())); } catch (e) { /* niente */ } };
  const ultima = (k) => { try { return +root.localStorage.getItem(nome(k)) || 0; } catch (e) { return 0; } };
  /** Minuti di inattività passati (0 se non si sa). */
  const fermo = (k) => { const u = ultima(k); return u ? Math.max(0, (Date.now() - u) / 60000) : 0; };
  const scaduta = (k, minuti) => minuti > 0 && fermo(k) >= minuti;
  let o = null, busy = false, scritto = 0;
  const togli = () => { const e = document.getElementById('scade'); if (e) e.remove(); };
  function avviso(sec) {
    let e = document.getElementById('scade');
    if (!e) {
      e = document.createElement('div'); e.id = 'scade'; e.setAttribute('role', 'alert');
      e.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:90;background:#1d1d1f;color:#fff;padding:14px 20px;border-radius:12px;font-weight:600;box-shadow:0 8px 30px rgba(0,0,0,.35);max-width:92vw;text-align:center';
      document.body.appendChild(e);
    }
    e.textContent = `Ci sei ancora? Tra ${sec} secondi si esce da soli. Muovi il mouse o tocca lo schermo per restare.`;
  }
  async function controlla() {
    if (!o || busy) return;
    if (!o.attiva()) return togli();
    if (!ultima(o.chiave)) segna(o.chiave);
    const m = o.minuti(), f = fermo(o.chiave);
    if (!(m > 0)) return togli();
    if (f >= m) { togli(); busy = true; try { await o.esci(); } finally { busy = false; } return; }
    if (m - f <= 1) avviso(Math.max(1, Math.ceil((m - f) * 60))); else togli();
  }
  let px = null;
  function attivita(ev) {
    if (!o || busy) return;
    // messaggi: contano solo i report che arrivano da SmartBusiness o dal sito delle recensioni, non le estensioni del browser
    if (ev.type === 'message' && !(ev.data && typeof ev.data.tipo === 'string' && ev.data.tipo.startsWith('turni-'))) return;
    // il browser manda "movimenti" finti quando la pagina si ridisegna: contano solo se il mouse si è spostato davvero
    if (ev.type === 'pointermove') { const k = ev.screenX + ',' + ev.screenY, fermoLi = px === k || px === null; px = k; if (fermoLi) return; }
    if (o.attiva() && scaduta(o.chiave, o.minuti())) { controlla(); return; } // es. computer riaperto dopo ore: non basta muovere il mouse
    if (Date.now() - scritto > 2000 || document.getElementById('scade')) { scritto = Date.now(); segna(o.chiave); togli(); }
  }
  function avvia(opz) {
    o = opz;
    for (const t of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'message']) root.addEventListener(t, attivita, { passive: true, capture: true });
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') controlla(); });
    setInterval(controlla, 5000);
    controlla();
  }
  root.TurniScadenza = { avvia, segna, scaduta, controlla };
})(window);
