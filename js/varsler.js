/* Varsler om nye oppdrag. Brukes på oppdrag.html (skjemaet) og min-side.html (listen under Varsler).
   Varslene lagres i tabellen job_alerts (database/oppdragsvarsel.sql), og funksjonen «varsle» i Supabase sender dem. */
(function () {
  const H = window.H, D = window.HDATA;
  const KM = [5, 10, 25, 50, 100, 200];
  const FIELDS = 'id,cat,place,km,email,push';
  const mail = () => (H.S.user && H.S.user.email) || '';
  const run = async (q) => {
    const r = await q;
    if (!r.error) return r.data;
    const m = r.error.message || '';
    if (/schema cache|does not exist/i.test(m)) throw new Error('Varsler om nye oppdrag er ikke slått på ennå. Prøv igjen senere.');
    if (r.error.code === '23505') throw new Error('Du har allerede dette varselet. Du kan endre det under Min side, Varsler.');
    throw new Error(H.errText ? H.errText(r.error) : m);
  };
  const A = (H.alerts = {
    // Krever database. I demo-modus vises ikke knappen.
    ready: () => !!(window.Cloud && Cloud.on),
    list: () => run(Cloud.sb.from('job_alerts').select(FIELDS).order('created_at')),
    add: (a) => run(Cloud.sb.from('job_alerts').insert(a)),
    set: (id, ch) => run(Cloud.sb.from('job_alerts').update(ch).eq('id', id)),
    remove: (id) => run(Cloud.sb.from('job_alerts').delete().eq('id', id)),
    catTxt: (a) => (a.cat === 'alle' ? 'Alle fagfelt' : H.cat(a.cat).name),
    placeTxt: (a) => (a.km ? `Innen ${a.km} km fra ${a.place}` : 'Hele landet')
  });

  // Skjemaet. pre: { cat, km, place } fra filtrene. Uten place brukes området i profilen. done kalles når varselet er lagret.
  A.open = (pre = {}, done) => {
    const last = document.activeElement, email = mail();
    const cat = D.CATS.some((c) => c.id === pre.cat) ? pre.cat : 'alle', km = KM.includes(+pre.km) ? +pre.km : 0;
    const wrap = document.createElement('div');
    wrap.className = 'crop-wrap'; wrap.setAttribute('role', 'dialog'); wrap.setAttribute('aria-modal', 'true'); wrap.setAttribute('aria-labelledby', 'alTitle');
    wrap.innerHTML = `<form class="crop-box folder-box" novalidate>
      <div class="row" style="justify-content:space-between;flex-wrap:nowrap"><b style="font-size:17px" id="alTitle">Varsle meg om nye oppdrag</b><button type="button" class="ibtn" data-al="close" aria-label="Lukk">${H.icon('close', 18, 2)}</button></div>
      <label class="field"><span class="label">Fagfelt</span><select class="inp" id="alCat"><option value="alle">Alle fagfelt</option>${D.CATS.map((c) => `<option value="${c.id}" ${c.id === cat ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
      <label class="field"><span class="label">Område</span><select class="inp" id="alKm"><option value="0">Hele landet</option>${KM.map((k) => `<option value="${k}" ${k === km ? 'selected' : ''}>Innen ${k} km</option>`).join('')}</select></label>
      <label class="field" id="alPlaceF" ${km ? '' : 'hidden'}><span class="label">Fra sted</span><input class="inp" id="alPlace" maxlength="60" placeholder="F.eks. Drammen" autocomplete="off" value="${H.esc(pre.place || (H.S.profile && H.S.profile.area) || '')}"></label>
      <fieldset style="border:0;padding:0;margin:0"><legend class="label">Send varsel på</legend>
        <label class="check"><input type="checkbox" id="alMail" ${email ? 'checked' : 'disabled'}> <span style="min-width:0;overflow-wrap:anywhere">E-post${email ? ` til ${H.esc(email)}` : ' (kontoen din har ingen e-postadresse)'}</span></label>
        <label class="check"><input type="checkbox" id="alPush"> <span>Push på denne enheten</span></label></fieldset>
      <span class="err-text" id="alErr" role="alert"></span>
      <button class="btn primary" type="submit">Lagre varselet</button>
      <p class="hint">Du kan endre eller slette varselet når som helst under Min side, Varsler.</p>
    </form>`;
    const $ = (id) => wrap.querySelector('#' + id), btn = wrap.querySelector('[type=submit]');
    const close = () => { document.removeEventListener('keydown', key); wrap.remove(); document.body.style.overflow = ''; if (last && last.isConnected && last.focus) last.focus(); };
    // Escape lukker, og Tab holder seg inne i skjemaet
    const key = (e) => {
      if (e.key === 'Escape') return close();
      if (e.key !== 'Tab') return;
      const f = [...wrap.querySelectorAll('button,select,input')].filter((n) => !n.disabled && n.offsetParent), end = e.shiftKey ? f[0] : f[f.length - 1];
      if (document.activeElement === end || !wrap.contains(document.activeElement)) { e.preventDefault(); (e.shiftKey ? f[f.length - 1] : f[0]).focus(); }
    };
    const fail = (t, el) => { $('alErr').textContent = t; if (el) el.focus(); };
    const busy = (on) => { btn.disabled = on; btn.textContent = on ? 'Lagrer …' : 'Lagre varselet'; };
    wrap.addEventListener('click', (e) => { if (e.target === wrap || e.target.closest('[data-al=close]')) close(); });
    $('alKm').addEventListener('change', () => { $('alPlaceF').hidden = !+$('alKm').value; });
    wrap.addEventListener('submit', async (e) => {
      e.preventDefault(); if (btn.disabled) return;
      const a = { cat: $('alCat').value, email: $('alMail').checked, push: $('alPush').checked }, k = +$('alKm').value, place = H.clip($('alPlace').value, 60);
      if (k && !place) return fail('Skriv hvilket sted avstanden skal regnes fra.', $('alPlace'));
      if (!a.email && !a.push) return fail('Velg e-post, push eller begge.', $('alMail').disabled ? $('alPush') : $('alMail'));
      fail(''); busy(true);
      try {
        // Nettleseren spør om lov med en gang, mens trykket på knappen fortsatt gjelder
        if (a.push && (await H.push.state()) !== 'on') await H.push.enable();
        if (k) {
          const pos = await H.geocode(place).catch(() => { throw new Error('Fikk ikke slått opp stedet. Prøv igjen om litt.'); });
          if (!pos) { busy(false); return fail('Fant ikke stedet. Skriv en by, et tettsted eller en kommune i Norge.', $('alPlace')); }
          Object.assign(a, { place, km: k, lat: pos[0], lng: pos[1] });
        }
        await A.add(a);
        close(); H.toast('Varselet er lagret. Du får beskjed når det kommer nye oppdrag.');
        if (done) done();
      } catch (x) { busy(false); fail(x.message); }
    });
    document.addEventListener('keydown', key); document.body.appendChild(wrap); document.body.style.overflow = 'hidden';
    H.push.state().then((s) => { if (s === 'on') $('alPush').checked = true; if (s === 'unsupported') { $('alPush').disabled = true; $('alPush').nextElementSibling.textContent = 'Push (denne nettleseren støtter det ikke)'; } });
    $('alCat').focus();
  };

  // Listen på Min side. Fyller [data-alerts].
  A.fill = async () => {
    const el = document.querySelector('[data-alerts]'); if (!el) return;
    if (!A.ready()) { el.innerHTML = '<p class="muted small">Varsler om nye oppdrag krever at databasen er koblet til.</p>'; return; }
    let list;
    try { list = await A.list(); } catch (e) { el.innerHTML = `<p class="muted small">${H.esc(e.message)}</p>`; return; }
    const sw = (a, k, label, dis) => `<span class="row small" style="gap:8px;flex-wrap:nowrap">${label}<button class="sw" role="switch" aria-checked="${!!a[k]}" aria-label="${label}: ${H.esc(A.catTxt(a) + ', ' + A.placeTxt(a))}" data-a="alertSet" data-v="${a.id}|${k}" ${dis ? 'disabled' : ''}></button></span>`;
    el.innerHTML = (list.length ? list.map((a) => `<div class="toggle" style="flex-wrap:wrap"><span style="min-width:0;overflow-wrap:anywhere"><b style="font-size:15px">${A.catTxt(a)}</b><br><span class="muted small">${H.esc(A.placeTxt(a))}</span></span>
        <span class="row" style="gap:14px">${sw(a, 'email', 'E-post', !mail() && !a.email)}${sw(a, 'push', 'Push')}<button class="btn ghost sm" data-a="alertRm" data-v="${a.id}" aria-label="Slett varselet: ${H.esc(A.catTxt(a) + ', ' + A.placeTxt(a))}">Slett</button></span></div>`).join('') : '<p class="muted small">Du har ingen varsler om nye oppdrag. Velg fagfelt og område, så sier vi fra.</p>')
      + '<button class="btn soft sm" style="align-self:flex-start;margin-top:12px" data-a="alertNew">Legg til varsel</button>';
  };
  Object.assign(H.actions, {
    alertNew: () => A.open({ cat: H.S.profile && H.S.profile.cat, km: 0 }, A.fill),
    alertRm: async (v, el) => { el.disabled = true; try { await A.remove(v); H.toast('Varselet er slettet.'); } catch (e) { H.toast(e.message); } A.fill(); },
    alertSet: async (v, el) => {
      const [id, k] = v.split('|'), on = el.getAttribute('aria-checked') !== 'true'; el.disabled = true;
      try {
        if (k === 'push' && on && (await H.push.state()) !== 'on') { await H.push.enable(); H.pushFill(); }
        await A.set(id, { [k]: on });
      } catch (e) { H.toast(e.message); }
      await A.fill();
      const b = document.querySelector(`[data-a="alertSet"][data-v="${v}"]`); if (b) b.focus();
    }
  });
})();
