/* Kobling mellom nettsiden og Supabase.
   Sidene jobber mot det samme objektet (H.S) som i demo-modus. Denne filen:
   1. henter data fra databasen før sidens egen kode kjører (pull)
   2. sender endringer tilbake når siden kaller H.save() (push)
   Finnes ikke tabellene ennå, faller siden tilbake til demo-modus med data i nettleseren. */
(function () {
  const H = window.H, D = window.HDATA, cfg = window.FREELIO_CONFIG || {};
  const C = (window.Cloud = { on: false, down: false, ready: false, uid: null });
  const S = H.S;

  const runPageScripts = () => {
    if (document.readyState === 'loading') { document.addEventListener('DOMContentLoaded', runPageScripts); return; }
    document.querySelectorAll('script[type="text/freelio"]').forEach((s) => {
      const n = document.createElement('script'); n.textContent = s.textContent; s.replaceWith(n);
    });
  };

  if (!cfg.supabaseUrl || !cfg.supabaseKey || !window.supabase) { H.prune(); runPageScripts(); return; }

  // Lenken fra «Glemt passord»-e-posten. Leses før Supabase rydder adressen.
  const hashQ = new URLSearchParams(location.hash.replace(/^#/, ''));
  // Svaret fra Google (se C.signInGoogle). Tas ut av adressen med en gang, så beviset ikke blir liggende i historikken.
  // Det godtas bare når det hører til en innlogging som ble startet i denne nettleseren.
  const G_KEY = 'freelio:google';
  let googleBack = null;
  if (document.body.dataset.page === 'logg-inn' && (hashQ.get('state') || '').startsWith('freelio.')) {
    let sent = null;
    try { sent = JSON.parse(localStorage.getItem(G_KEY)); localStorage.removeItem(G_KEY); } catch (e) {}
    const ok = !!sent && sent.state === hashQ.get('state') && Date.now() - sent.at < 15 * 6e4;
    googleBack = { token: ok ? hashQ.get('id_token') : null, nonce: ok ? sent.nonce : '', cancelled: hashQ.get('error') === 'access_denied' };
    history.replaceState(null, '', 'logg-inn?fra=google' + (ok && sent.next ? '&neste=' + encodeURIComponent(sent.next) : ''));
    [...hashQ.keys()].forEach((k) => hashQ.delete(k));
  }
  // Supabase sender folk til forsiden når adressen ikke står på listen over godkjente adresser.
  // Skjemaet for nytt passord ligger på logg-inn, så send dem videre dit med lenken i behold.
  if (document.body.dataset.page !== 'logg-inn' && (hashQ.get('type') === 'recovery' || hashQ.get('error_code') === 'otp_expired')) {
    location.replace('logg-inn?nytt-passord=1' + location.hash); return;
  }
  C.recovery = hashQ.get('type') === 'recovery' || new URLSearchParams(location.search).has('nytt-passord');
  C.linkError = hashQ.get('error_code') || hashQ.get('error') || '';
  const sb = (C.sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey));
  sb.auth.onAuthStateChange((ev) => { if (ev === 'PASSWORD_RECOVERY') C.recovery = true; });
  C.on = true;
  H.LOAD_MS = 0;

  /* ---------- hjelpere ---------- */
  const ref = cfg.supabaseUrl.replace(/^https?:\/\//, '').split('.')[0];
  const storedSession = () => { try { return JSON.parse(localStorage.getItem(`sb-${ref}-auth-token`) || 'null'); } catch (e) { return null; } };
  const posted = (iso) => {
    const d = Math.floor((Date.now() - Date.parse(iso)) / 864e5);
    return d <= 0 ? 'i dag' : d === 1 ? 'i går' : `for ${d} dager siden`;
  };
  const dateTxt = (iso) => new Date(iso).toLocaleDateString('nb-NO', { day: '2-digit', month: '2-digit', year: 'numeric' });
  // Antall nye feilmeldinger (bare admin får lese tabellen)
  const countBugs = async () => { const r = await sb.from('bug_reports').select('id', { count: 'exact', head: true }).eq('status', 'ny'); return r.error ? 0 : r.count || 0; };
  // Henter alle radene i en liste. Supabase gir høyst 1000 om gangen, så lengre lister hentes i flere deler.
  // make lager spørringen. Den må ha en fast rekkefølge, så ingen rader faller mellom to deler.
  const PAGE = 1000;
  const allRows = async (make) => {
    let rows = [];
    for (let from = 0; ; from += PAGE) {
      const r = await make().range(from, from + PAGE - 1);
      if (r.error) return r;
      rows = rows.concat(r.data);
      if (r.data.length < PAGE) return { data: rows, error: null };
    }
  };
  const must = (r) => { if (r.error) throw r.error; return r.data; };
  const pick = (o, keys) => { const r = {}; Object.keys(o).forEach((k) => { if (!keys.includes(k)) r[k] = o[k]; }); return r; };
  H.uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (crypto.getRandomValues(new Uint8Array(1))[0] & 15).toString(16)));

  // Innlogget bruker fra lagret økt, så menyen er riktig før dataene er hentet
  // Hvordan brukeren logget inn, og navnet vi kan vise før profilen er hentet
  const methodOf = (u) => ({ google: 'Google', phone: 'Telefon' })[(u.app_metadata || {}).provider] || 'E-post';
  // Har kontoen e-post og passord? De som bare bruker Google eller telefon, har ikke noe passord å bytte.
  const hasPass = (u) => { const m = u.app_metadata || {}; return (m.providers || [m.provider]).includes('email'); };
  const metaName = (u) => { const m = u.user_metadata || {}; return m.name || m.full_name || (u.email || '').split('@')[0] || 'Ny bruker'; };
  const sess = storedSession();
  if (sess && sess.user) {
    const u = sess.user;
    S.user = { id: u.id, name: metaName(u), email: u.email, phone: u.phone, method: methodOf(u), hasPass: hasPass(u), since: dateTxt(u.created_at || Date.now()), adult: !!(u.user_metadata || {}).adult };
  } else S.user = null;

  /* ---------- mapping mellom databasen og sidene ---------- */
  const fromFreelancer = (r) => H.fixCats(Object.assign({ rv: [], niches: [], tags: [], pk: [] }, r.data, { id: r.id, demo: r.demo, userId: r.user_id, published: r.published }));
  const freelancerRow = (p) => ({ id: C.uid, user_id: C.uid, demo: false, published: !!p.published, data: pick(p, ['id', 'demo', 'userId', 'published', 'rv']) });

  const jobRow = (j) => ({ id: j.id, owner_id: C.uid, demo: false, status: j.status || 'open', data: pick(j, ['id', 'status', 'offersList', 'mine', 'by', 'posted', 'created']) });
  const orderRow = (o) => ({
    id: o.id, customer_id: o.role === 'freelancer' ? o.customerId : C.uid, freelancer_id: o.fid, job_id: o.jobId || null,
    status: o.status, title: o.title, price: Math.round(o.price), reviewed: !!o.reviewed,
    data: pick(o, ['id', 'fid', 'jobId', 'status', 'title', 'price', 'reviewed', 'role', 'customerId', 'customerName', 'created'])
  });

  /* ---------- hent alt (pull) ---------- */
  let snap = null;
  C.pull = async function () {
    const { data: { session } } = await sb.auth.getSession();
    C.uid = session ? session.user.id : null;

    const [fr, rv, jobs, posts, posters] = await Promise.all([
      allRows(() => sb.from('freelancers').select('id,user_id,demo,published,data').order('created_at').order('id')),
      // author_id og order_id hentes bare når du er logget inn (de trengs for å kjenne igjen og slette egne omtaler).
      // Uinnlogget får dem ikke, så interne id-er ikke lekkes til folk som skraper siden.
      allRows(() => sb.from('reviews').select('id,freelancer_id,author_name,stars,text,job_label,created_at' + (C.uid ? ',author_id,order_id' : '')).order('created_at', { ascending: false }).order('id')),
      // owner_id (hvem som la ut oppdraget) hentes bare når du er logget inn, så det ikke lekkes til uinnlogget
      allRows(() => sb.from('jobs').select('id,demo,status,data,created_at' + (C.uid ? ',owner_id' : '')).order('created_at', { ascending: false }).order('id')),
      sb.from('posts').select('id,freelancer_id,data,created_at').order('created_at', { ascending: false }).limit(300),
      // Hvem som har lagt ut hvert oppdrag (navn og bilde fra profilen). Mangler funksjonen, vises «Kunde på Freelio».
      sb.rpc('job_posters')
    ]);
    const who = {};
    if (!posters.error && Array.isArray(posters.data)) posters.data.forEach((p) => (who[p.job_id] = { name: p.name, photo: p.photo || null, since: p.since, jobs: p.jobs || 0, fid: p.fid || null }));
    const frRows = must(fr), rvRows = must(rv), jobRows = must(jobs);
    // Innlegg. Mangler tabellen, er Utforsk bare tom til database/innlegg.sql er kjørt.
    C.postsReady = !posts.error;
    S.posts = posts.error ? [] : posts.data.map((r) => Object.assign({}, r.data, { id: r.id, fid: r.freelancer_id, at: Date.parse(r.created_at) }));

    // Frilansere og omtaler
    S.extraReviews = {};
    rvRows.forEach((r) => (S.extraReviews[r.freelancer_id] = S.extraReviews[r.freelancer_id] || []).push([r.author_name, r.stars, r.job_label, r.text, r.author_id === C.uid, r.order_id, r.id]));
    // Demo-frilansere og demo-oppdrag vises ikke. Bare ekte brukere.
    const all = frRows.filter((r) => !r.demo).map(fromFreelancer).map((f) => {
      f.reviews = 0; f.rv = []; f.rating = 0;
      return f;
    });
    D.FREELANCERS = all.filter((f) => f.published && f.id !== C.uid);
    S.profile = all.find((f) => f.userId && f.userId === C.uid) || null;

    // Oppdrag
    const myJobRows = jobRows.filter((r) => C.uid && r.owner_id === C.uid);
    D.JOBS = jobRows.filter((r) => !r.demo && !(C.uid && r.owner_id === C.uid)).map((r) => Object.assign({ offers: 0 }, r.data, { id: r.id, status: r.status, posted: r.data.posted || posted(r.created_at), by: (who[r.id] && who[r.id].name) || 'Kunde på Freelio', poster: who[r.id] || null }));
    S.myJobs = myJobRows.reverse().map((r) => Object.assign({}, r.data, { id: r.id, status: r.status, created: Date.parse(r.created_at), postedTxt: dateTxt(r.created_at), offersList: [] }));

    S.orders = []; S.threads = {}; S.sentOffers = {}; S.saved = []; S.partners = {};
    C.admin = false; D.HIDDEN = [];
    let adopted = [];
    if (C.uid) {
      const [prof, offers, orders, msgs, saved, fo, adm] = await Promise.all([
        sb.from('profiles').select('id,name,avatar_url,created_at').eq('id', C.uid).maybeSingle(),
        allRows(() => sb.from('offers').select('job_id,freelancer_id,price,msg,visible_at,seen,created_at').order('created_at').order('id')),
        allRows(() => sb.from('orders').select('id,customer_id,freelancer_id,job_id,status,title,price,reviewed,data,created_at').order('created_at').order('id')),
        // Bare tid i rekkefølgen: meldinger som ble sendt samtidig, skal stå slik de ble lagret
        allRows(() => sb.from('messages').select('customer_id,freelancer_id,sender,text,created_at,files').order('created_at')),
        sb.from('saved').select('freelancer_id'),
        sb.from('saved_folders').select('id,name,items,created_at').order('created_at'),
        // Admin kan fjerne andres annonser (database/admin.sql). Mangler funksjonen, er ingen admin.
        sb.rpc('is_admin')
      ]);
      C.admin = !adm.error && adm.data === true;
      C.bugsNew = C.admin ? await countBugs() : 0;
      // Admin får også skjulte profiler fra databasen. De vises ikke i lister, men kan åpnes og vises igjen.
      D.HIDDEN = C.admin ? all.filter((f) => !f.published && f.id !== C.uid) : [];
      const p = must(prof);
      S.user = Object.assign({}, S.user || {}, { id: C.uid, photo: (p && p.avatar_url) || null, name: (p && p.name) || (S.user && S.user.name) || 'Ny bruker', email: session.user.email, phone: session.user.phone, method: methodOf(session.user), hasPass: hasPass(session.user), since: dateTxt((p && p.created_at) || session.user.created_at) });
      const meta = session.user.user_metadata || {};
      S.user.photoSrc = (S.user.photo && meta.avatar_src) || null; S.user.photoCrop = meta.avatar_crop || null;
      // Bekreftet at brukeren er over 18 år og godtar vilkårene (lagres på kontoen, se C.acceptTerms)
      S.user.adult = !!meta.adult;

      must(offers).forEach((o) => {
        const job = S.myJobs.find((j) => j.id === o.job_id);
        if (job) job.offersList.push({ fid: o.freelancer_id, price: o.price, msg: o.msg, at: Date.parse(o.visible_at), seen: o.seen });
        if (S.profile && o.freelancer_id === S.profile.id) S.sentOffers[o.job_id] = { price: o.price, msg: o.msg, at: Date.parse(o.created_at) };
      });

      const orderRows = must(orders), msgRows = must(msgs);
      const customerIds = [...new Set(orderRows.filter((o) => o.customer_id !== C.uid).map((o) => o.customer_id).concat(msgRows.filter((m) => m.customer_id !== C.uid).map((m) => m.customer_id)))];
      const names = {};
      const photos = {};
      if (customerIds.length) must(await sb.from('profiles').select('id,name,avatar_url').in('id', customerIds)).forEach((r) => { names[r.id] = r.name; photos[r.id] = r.avatar_url; });

      S.orders = orderRows.map((r) => Object.assign({}, r.data, {
        id: r.id, fid: r.freelancer_id, jobId: r.job_id, status: r.status, title: r.title, price: r.price, reviewed: r.reviewed, created: Date.parse(r.created_at),
        role: r.customer_id === C.uid ? 'customer' : 'freelancer', customerId: r.customer_id, customerName: names[r.customer_id] || 'Slettet bruker'
      }));

      msgRows.forEach((m) => {
        const mine = m.customer_id === C.uid;
        const key = mine ? m.freelancer_id : 'c:' + m.customer_id;
        if (!mine) S.partners[key] = { name: names[m.customer_id] || 'Slettet bruker', photo: photos[m.customer_id] || null, gone: !names[m.customer_id] };
        const who = m.sender === 'system' ? 'sys' : (mine ? (m.sender === 'customer' ? 'me' : 'them') : (m.sender === 'freelancer' ? 'me' : 'them'));
        (S.threads[key] = S.threads[key] || []).push(Object.assign({ who, text: m.text, at: Date.parse(m.created_at) }, Array.isArray(m.files) && m.files.length ? { files: m.files } : {}));
      });
      orderRows.forEach((r) => { if (r.customer_id !== C.uid) S.partners['c:' + r.customer_id] = { name: names[r.customer_id] || 'Slettet bruker', photo: photos[r.customer_id] || null, gone: !names[r.customer_id] }; });

      S.saved = must(saved).map((r) => r.freelancer_id);

      // Mapper. Mangler tabellen, lagres mappene bare i nettleseren til database/mapper.sql er kjørt.
      C.foldersReady = !fo.error;
      const local = (S.folders || []).filter((m) => !m.owner || m.owner === C.uid);
      if (fo.error) S.folders = local;
      else {
        const remote = fo.data.map((r) => ({ id: r.id, name: r.name, items: Array.isArray(r.items) ? r.items : [], at: Date.parse(r.created_at), owner: C.uid }));
        // Mapper som ble laget før du logget inn, tas med og lagres på kontoen
        adopted = local.filter((m) => !m.owner && !remote.some((x) => x.id === m.id));
        S.folders = remote.concat(adopted);
      }
    } else {
      S.folders = (S.folders || []).filter((m) => !m.owner);
    }
    const exists = (id) => !!H.byId(id);
    S.cmp = (S.cmp || []).filter(exists);
    snap = takeSnap();
    // Mappene fra før innlogging finnes ikke i databasen ennå, så de sendes med første lagring
    adopted.forEach((m) => delete snap.folders[m.id]);
    if (adopted.length) C.dirty = true;
    H.saveLocal();
    // Antall fullførte oppdrag lagres på profilen, så alle besøkende ser riktig tall
    if (S.profile) {
      const done = Math.max((S.extraReviews[S.profile.id] || []).length, S.orders.filter((o) => o.fid === S.profile.id && o.status === 'approved').length);
      if (done > (S.profile.jobs || 0)) { S.profile.jobs = done; if (C.ready) H.save(); else C.dirty = true; }
    }
  };

  /* ---------- send endringer (push) ---------- */
  function takeSnap() {
    const offers = {};
    S.myJobs.forEach((j) => (j.offersList || []).forEach((o) => (offers[j.id + '|' + o.fid] = { seen: !!o.seen })));
    const threads = {}; Object.keys(S.threads).forEach((k) => (threads[k] = S.threads[k].length));
    const reviews = []; Object.values(S.extraReviews || {}).forEach((l) => l.forEach((r) => r[5] && reviews.push(r[5])));
    const folders = {};
    if (C.foldersReady && C.uid) (S.folders || []).forEach((m) => (folders[m.id] = JSON.stringify({ name: m.name, items: m.items })));
    return {
      folders,
      user: !!S.user, photo: (S.user && S.user.photo) || null, profile: S.profile ? JSON.stringify(freelancerRow(S.profile)) : null,
      jobs: Object.fromEntries(S.myJobs.map((j) => [j.id, JSON.stringify(jobRow(j))])), offers,
      sent: Object.keys(S.sentOffers || {}),
      orders: Object.fromEntries(S.orders.map((o) => [o.id, JSON.stringify(orderRow(o))])),
      threads, reviews, saved: (S.saved || []).slice()
    };
  }

  async function push() {
    if (!snap) return;
    if (snap.user && !S.user) { await sb.auth.signOut(); snap = takeSnap(); return; }
    if (!C.uid) { snap = takeSnap(); return; }
    const next = takeSnap();

    if (S.user && next.photo !== snap.photo) must(await sb.from('profiles').update({ avatar_url: next.photo }).eq('id', C.uid));
    if (S.profile && next.profile !== snap.profile) must(await sb.from('freelancers').upsert(freelancerRow(S.profile)));

    for (const j of S.myJobs) {
      const row = jobRow(j);
      if (!snap.jobs[j.id]) must(await sb.from('jobs').insert(row));
      else if (snap.jobs[j.id] !== next.jobs[j.id]) must(await sb.from('jobs').update({ status: row.status, data: row.data }).eq('id', j.id));
    }
    // Referansebildene slettes når oppdraget er borte
    for (const id of Object.keys(snap.jobs)) if (!next.jobs[id]) { must(await sb.from('jobs').delete().eq('id', id)); await H.dropJobImages({ id, images: JSON.parse(snap.jobs[id]).data.images }); }

    for (const j of S.myJobs) for (const o of j.offersList || []) {
      const k = j.id + '|' + o.fid;
      if (!snap.offers[k]) must(await sb.from('offers').insert({ job_id: j.id, freelancer_id: o.fid, price: Math.round(o.price), msg: o.msg || '', visible_at: new Date(o.at || Date.now()).toISOString(), seen: !!o.seen }));
      else if (snap.offers[k].seen !== !!o.seen) must(await sb.from('offers').update({ seen: !!o.seen }).eq('job_id', j.id).eq('freelancer_id', o.fid));
    }

    if (S.profile) {
      for (const jid of next.sent) if (!snap.sent.includes(jid)) { const o = S.sentOffers[jid]; must(await sb.from('offers').insert({ job_id: jid, freelancer_id: S.profile.id, price: Math.round(o.price), msg: o.msg || '' })); }
      for (const jid of snap.sent) if (!next.sent.includes(jid)) must(await sb.from('offers').delete().eq('job_id', jid).eq('freelancer_id', S.profile.id));
    }

    for (const o of S.orders) {
      const row = orderRow(o);
      if (!snap.orders[o.id]) must(await sb.from('orders').insert(row));
      else if (snap.orders[o.id] !== next.orders[o.id]) must(await sb.from('orders').update({ status: row.status, reviewed: row.reviewed, price: row.price, data: row.data }).eq('id', o.id));
    }

    const rows = [];
    for (const key of Object.keys(S.threads)) {
      const list = S.threads[key], from = snap.threads[key] || 0;
      list.slice(from).forEach((m) => {
        if (key.startsWith('c:')) {
          if (!S.profile) return;
          rows.push(Object.assign({ customer_id: key.slice(2), freelancer_id: S.profile.id, sender: m.who === 'sys' ? 'system' : 'freelancer', text: m.text }, m.files ? { files: m.files } : {}));
        } else rows.push(Object.assign({ customer_id: C.uid, freelancer_id: key, sender: m.who === 'me' ? 'customer' : m.who === 'sys' ? 'system' : 'freelancer', text: m.text }, m.files ? { files: m.files } : {}));
      });
    }
    if (rows.length) must(await sb.from('messages').insert(rows));

    for (const [fid, list] of Object.entries(S.extraReviews || {})) for (const r of list) {
      if (r[4] && r[5] && !snap.reviews.includes(r[5])) must(await sb.from('reviews').insert({ order_id: r[5], author_id: C.uid, freelancer_id: fid, author_name: r[0], stars: r[1], job_label: r[2], text: r[3] }));
    }

    for (const id of next.saved) if (!snap.saved.includes(id)) must(await sb.from('saved').insert({ user_id: C.uid, freelancer_id: id }));
    for (const id of snap.saved) if (!next.saved.includes(id)) must(await sb.from('saved').delete().eq('user_id', C.uid).eq('freelancer_id', id));

    if (C.foldersReady) {
      for (const m of S.folders || []) {
        if (!next.folders[m.id]) continue;
        const body = { name: m.name, items: m.items };
        if (!snap.folders[m.id]) { must(await sb.from('saved_folders').insert(Object.assign({ id: m.id, user_id: C.uid }, body))); m.owner = C.uid; }
        else if (snap.folders[m.id] !== next.folders[m.id]) must(await sb.from('saved_folders').update(body).eq('id', m.id));
      }
      for (const id of Object.keys(snap.folders)) if (!next.folders[id]) must(await sb.from('saved_folders').delete().eq('id', id));
    }

    snap = next;
  }

  let chain = Promise.resolve();
  // Gjør om feil fra databasen til en melding brukeren forstår. Rå feiltekst (tabellnavn, regler, kolonner,
  // interne adresser) vises aldri på siden. Den skrives til konsollen, så «Meld feil» får den med.
  const errText = (e) => {
    const m = (e && (e.message || e.error_description)) || String(e);
    const code = (e && e.code) || '';
    if (/row-level security/i.test(m)) return 'Du har ikke tilgang til å gjøre dette.';
    if (/check constraint|value too long/i.test(m)) return 'Teksten er for lang, eller noe i den er ikke tillatt.';
    if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Fikk ikke kontakt med serveren. Sjekk nettet og prøv igjen.';
    if (/duplicate key|already exists/i.test(m)) return 'Dette finnes allerede.';
    // Våre egne feilmeldinger fra databasen (raise exception i SQL-filene) er skrevet for brukerne
    // og det samme gjelder feilmeldinger på norsk fra nettsiden selv (new Error('…')).
    const norsk = /[æøåÆØÅ]|\b(ikke|du|deg|og|må|Logg|Prøv|Vent)\b/.test(m) && !/relation|column|schema|syntax|violates|constraint|undefined|TypeError|_/i.test(m);
    if ((!code || code === 'P0001' || code === '42501') && norsk) return m;
    console.error('Feil fra serveren:', e);
    return 'Noe gikk galt. Prøv igjen om litt, eller trykk «Meld feil» hvis det fortsetter.';
  };
  H.errText = errText;
  H.save = () => {
    H.saveLocal();
    if (!C.ready) return;
    chain = chain.then(push).catch((e) => { console.error(e); H.toast('Kunne ikke lagre: ' + errText(e)); snap = takeSnap(); });
  };
  H.flush = () => chain;
  H.isAdmin = () => !!C.admin;
  // Admin-funksjonene i databasen sjekker selv at du er admin (database/moderering.sql)
  H.adminDo = async (fn, args) => {
    const r = await sb.rpc(fn, args || {});
    if (r.error) throw new Error(/function|schema cache/i.test(r.error.message) ? 'Admin-funksjonene er ikke lagt inn ennå (database/moderering.sql).' : errText(r.error));
    return r.data;
  };
  H.bugsNew = () => C.bugsNew || 0;
  // Fjerner en annonse som admin. Databasen sjekker selv at du er admin, og logger det.
  H.adminDeleteJob = async (id, reason) => {
    const r = await sb.rpc('admin_delete_job', { p_id: id, p_reason: reason || '' });
    if (r.error) throw new Error(errText(r.error));
    await H.dropJobImages(D.JOBS.find((j) => j.id === id));
    D.JOBS = D.JOBS.filter((j) => j.id !== id);
  };
  /* ---------- sak hos Freelio (database/juridisk.sql) ---------- */
  // Bare admin. Databasen sjekker det selv, logger hva som leses, og viser begrunnelsen til begge parter.
  const caseErr = (e) => (/does not exist|schema cache|PGRST202|42883/i.test((e && (e.message || e.code)) || '') ? 'Saker er ikke slått på ennå. Kjør database/juridisk.sql i Supabase.' : errText(e));
  H.adminCases = async () => { const r = await sb.rpc('admin_cases'); if (r.error) throw new Error(caseErr(r.error)); return r.data || []; };
  H.adminCaseMessages = async (id) => { const r = await sb.rpc('admin_case_messages', { p_id: id }); if (r.error) throw new Error(caseErr(r.error)); return r.data || []; };
  H.adminResolveCase = async (id, refund, note) => { const r = await sb.rpc('admin_resolve_case', { p_id: id, p_refund: Math.round(refund), p_note: note }); if (r.error) throw new Error(caseErr(r.error)); };
  /* ---------- meld feil (database/feil.sql) ---------- */
  // Alle kan sende inn. Bare admin kan lese og endre status. Mangler tabellen, sier vi hva som må kjøres.
  const bugTable = (e) => (/does not exist|schema cache|PGRST205|42P01/i.test((e && (e.message || e.code)) || '') ? 'Meld feil er ikke slått på ennå. Kjør database/feil.sql i Supabase.' : errText(e));
  H.reportBug = async (r) => {
    const send = (kind, info) => sb.from('bug_reports').insert({ kind, what: r.what, expected: r.expected || '', page: r.page || '', email: r.email || '', info });
    let res = await send(r.kind, r.info || {});
    // Kjøres en eldre SQL-fil på nytt, godtar ikke databasen typen «kontakt» lenger (database/opprydding.sql, punkt 5).
    // Meldingen skal fram likevel, merket i info så lista på meld-feil#admin viser den som Kontakt.
    if (res.error && r.kind === 'kontakt' && /bug_reports_kind_check/.test(res.error.message || '')) res = await send('virker-ikke', { ...r.info, skjema: 'kontakt' });
    if (res.error) throw new Error(bugTable(res.error));
  };
  H.bugReports = async () => {
    const res = await sb.from('bug_reports').select('id,kind,what,expected,page,email,info,status,created_at').order('created_at', { ascending: false }).limit(200);
    if (res.error) throw new Error(bugTable(res.error));
    return res.data.map((r) => (r.info && r.info.skjema === 'kontakt' ? { ...r, kind: 'kontakt' } : r));
  };
  H.setBugStatus = async (id, status) => {
    const res = await sb.from('bug_reports').update({ status }).eq('id', id);
    if (res.error) throw new Error(bugTable(res.error));
    C.bugsNew = await countBugs();
  };
  // Henter nye tilbud på dine åpne oppdrag, til varslene. Nye tilbud legges også i øyeblikksbildet,
  // så de ikke blir forsøkt lagret på nytt. Gir true hvis det kom noe nytt.
  H.refreshOffers = async () => {
    if (!C.ready || !C.uid || !snap) return false;
    const open = S.myJobs.filter((j) => (j.status || 'open') === 'open');
    if (!open.length) return false;
    const r = await sb.from('offers').select('job_id,freelancer_id,price,msg,visible_at,seen').in('job_id', open.map((j) => j.id));
    if (r.error) return false;
    let changed = false;
    r.data.forEach((o) => {
      const j = open.find((x) => x.id === o.job_id); if (!j) return;
      j.offersList = j.offersList || [];
      if (j.offersList.some((x) => x.fid === o.freelancer_id)) return;
      j.offersList.push({ fid: o.freelancer_id, price: o.price, msg: o.msg, at: Date.parse(o.visible_at), seen: o.seen });
      snap.offers[j.id + '|' + o.freelancer_id] = { seen: !!o.seen };
      changed = true;
    });
    if (changed) H.saveLocal();
    return changed;
  };
  H.go = async (url) => { await H.flush(); location.href = url; };
  H.refresh = async () => { await H.flush(); await C.pull(); };

  /* ---------- bilder ---------- */
  // Hvor lenge nettleseren husker et bilde, i sekunder: sju dager. Hvert bilde får sitt eget filnavn, så et nytt bilde vises med en gang.
  // Lengre tid gir raskere besøk, men et slettet bilde kan bli liggende like lenge hos dem som har sett det.
  const IMG_CACHE = String(7 * 24 * 3600);
  H.storeImage = async (kind, blob) => {
    if (!C.uid) throw new Error('Du må være logget inn for å laste opp bilder.');
    const ext = { 'image/webp': 'webp', 'image/png': 'png', 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }[blob.type] || 'jpg';
    const path = `${C.uid}/${kind}-${Date.now()}-${H.uid().slice(0, 13)}.${ext}`;
    const r = await sb.storage.from('profiles').upload(path, blob, { contentType: blob.type, upsert: false, cacheControl: IMG_CACHE });
    if (r.error) throw new Error(/bucket not found/i.test(r.error.message) ? 'Bildelagringen er ikke satt opp. Kjør database/bilder.sql i Supabase.'
      : /mime|size|exceeded|too large/i.test(r.error.message) && /^video/.test(blob.type) ? 'Videolagring er ikke slått på ennå. Kjør database/video.sql i Supabase.' : errText(r.error));
    return sb.storage.from('profiles').getPublicUrl(path).data.publicUrl;
  };
  // Originalen og utsnittet av profilbildet lagres på kontoen, så bildet kan justeres senere
  H.savePhotoMeta = async (src, crop) => { try { await sb.auth.updateUser({ data: { avatar_src: src, avatar_crop: crop } }); } catch (e) { console.error(e); } };
  H.addPost = async (p) => {
    if (!C.postsReady) throw new Error('Innlegg er ikke slått på ennå. Kjør database/innlegg.sql i Supabase.');
    const { id, fid, at, ...data } = p;
    const r = await sb.from('posts').insert({ freelancer_id: S.profile.id, data }).select('id,created_at').single();
    if (r.error) throw new Error(errText(r.error));
    S.posts.unshift(Object.assign({}, p, { id: r.data.id, fid: S.profile.id, at: Date.parse(r.data.created_at) })); H.saveLocal();
  };
  H.removePost = async (id) => {
    const p = S.posts.find((x) => x.id === id); if (!p) return;
    const own = S.profile && p.fid === S.profile.id;
    // Andres innlegg fjernes som admin (sjekkes og logges i databasen)
    if (!own && C.admin) { await H.adminDo('admin_delete_post', { p_id: id, p_reason: '' }); S.posts = S.posts.filter((x) => x.id !== id); H.saveLocal(); return; }
    const r = await sb.from('posts').delete().eq('id', id);
    if (r.error) throw new Error(errText(r.error));
    S.posts = S.posts.filter((x) => x.id !== id); H.saveLocal();
    H.dropImage(p.url); H.dropImage(p.thumb);
  };
  /* ---------- liker og kommentarer på innlegg ---------- */
  // Mangler tabellene (database/kommentarer.sql er ikke kjørt), lagres liker i nettleseren og kommentarer er av.
  const localSocial = H.social;
  const noTable = (e) => /does not exist|schema cache|PGRST205|42P01/i.test((e && (e.message || e.code)) || '');
  const myPost = (pid) => { const p = (S.posts || []).find((x) => x.id === pid); return !!(p && S.profile && p.fid === S.profile.id); };
  H.social = {
    ready: null,
    stats: async (ids) => {
      const out = Object.fromEntries(ids.map((id) => [id, { likes: 0, liked: false, comments: 0 }]));
      for (let i = 0; i < ids.length; i += 100) {
        const part = ids.slice(i, i + 100);
        const [l, c] = await Promise.all([allRows(() => sb.from('post_likes').select('post_id,user_id').in('post_id', part).order('post_id').order('user_id')), allRows(() => sb.from('post_comments').select('post_id').in('post_id', part).order('id'))]);
        if (l.error || c.error) { H.social.ready = false; return localSocial.stats(ids); }
        l.data.forEach((r) => { const o = out[r.post_id]; if (o) { o.likes++; if (r.user_id === C.uid) o.liked = true; } });
        c.data.forEach((r) => { const o = out[r.post_id]; if (o) o.comments++; });
      }
      H.social.ready = true;
      return out;
    },
    like: async (id, on) => {
      if (H.social.ready === false) return localSocial.like(id, on);
      if (!C.uid) throw new Error('login');
      const r = on ? await sb.from('post_likes').insert({ post_id: id, user_id: C.uid }) : await sb.from('post_likes').delete().eq('post_id', id).eq('user_id', C.uid);
      if (r.error && !/duplicate/i.test(r.error.message)) throw new Error(errText(r.error));
    },
    comments: async (id) => {
      const r = await sb.from('post_comments').select('id,user_id,author_name,text,created_at').eq('post_id', id).order('created_at');
      if (r.error) { if (noTable(r.error)) H.social.ready = false; return []; }
      const own = myPost(id);
      return r.data.map((x) => ({ id: x.id, name: x.author_name || 'Bruker', text: x.text, at: Date.parse(x.created_at), mine: x.user_id === C.uid, canDel: x.user_id === C.uid || own }));
    },
    comment: async (id, text) => {
      if (H.social.ready === false) throw new Error('Kommentarer er ikke slått på ennå. Kjør database/kommentarer.sql i Supabase.');
      if (!C.uid) throw new Error('login');
      const name = (S.user && S.user.name) || '';
      const r = await sb.from('post_comments').insert({ post_id: id, user_id: C.uid, author_name: name, text }).select('id,created_at').single();
      if (r.error) throw new Error(noTable(r.error) ? 'Kommentarer er ikke slått på ennå. Kjør database/kommentarer.sql i Supabase.' : errText(r.error));
      return { id: r.data.id, name: name || 'Deg', text, at: Date.parse(r.data.created_at), mine: true, canDel: true };
    },
    uncomment: async (id, cid) => {
      const r = await sb.from('post_comments').delete().eq('id', cid).select('id');
      if (r.error) throw new Error(errText(r.error));
      // Ingenting slettet: kommentaren er en annens. Admin kan fjerne den likevel.
      if (!(r.data || []).length && C.admin) await H.adminDo('admin_delete_comment', { p_id: cid, p_reason: '' });
    }
  };
  H.dropImage = async (url) => {
    const m = String(url || '').match(/\/object\/public\/profiles\/(.+)$/);
    if (m && C.uid) await sb.storage.from('profiles').remove([decodeURIComponent(m[1])]);
  };

  /* ---------- referansebilder på oppdrag ---------- */
  // Privat mappe med stien <oppdrag-id>/<bilde-id>. Reglene i databasen lar bare innloggede se bildene, og bare så lenge
  // oppdraget finnes (supabase/migrations/20261224123033_oppdragsbilder.sql).
  const jobImagePaths = (j) => (j ? H.jobImages(j).map((n) => `${j.id}/${n}`) : []);
  // Lagrer ett bilde og gir tilbake navnet som skal stå i oppdraget. Navnet er det samme når kunden prøver igjen,
  // så et bilde som kom frem før nettet falt ut, ikke lagres to ganger.
  H.storeJobImage = async (jid, blob, name) => {
    const r = await sb.storage.from('oppdrag').upload(`${jid}/${name}`, blob, { contentType: blob.type, upsert: false });
    if (r.error && !/already exists/i.test(r.error.message)) throw new Error(/bucket not found/i.test(r.error.message) ? 'Referansebilder er ikke slått på ennå.' : errText(r.error));
    return name;
  };
  // Adresser som virker i en time, i samme rekkefølge som i oppdraget. Bilder som mangler, hoppes over.
  H.jobImageUrls = async (j) => {
    const paths = jobImagePaths(j);
    if (!paths.length || !C.uid) return [];
    const r = await sb.storage.from('oppdrag').createSignedUrls(paths, 3600);
    if (r.error) throw new Error(errText(r.error));
    return r.data.filter((x) => !x.error && x.signedUrl).map((x) => x.signedUrl);
  };
  // Sletter bildene til et oppdrag. Går det ikke, er de likevel stengt for andre når oppdraget er borte.
  H.dropJobImages = async (j) => {
    const paths = jobImagePaths(j);
    if (!paths.length || !C.uid) return;
    try { const r = await sb.storage.from('oppdrag').remove(paths); if (r.error) console.error(r.error); } catch (e) { console.error(e); }
  };

  /* ---------- innlogging ---------- */
  C.signUp = async (name, email, password) => {
    const back = location.href.replace(/[^/]*$/, '') + 'logg-inn';
    const r = await sb.auth.signUp({ email, password, options: { data: { name, adult: true, vilkar: C.TERMS }, emailRedirectTo: back } });
    if (r.error) throw r.error;
    return !!r.data.session;
  };
  C.signIn = async (email, password) => { const r = await sb.auth.signInWithPassword({ email, password }); if (r.error) throw r.error; };
  // Sender e-post med lenke for å lage nytt passord. Lenken går tilbake til logg-inn.
  C.resetPassword = async (email) => {
    const back = location.href.replace(/[^/]*$/, '') + 'logg-inn?nytt-passord=1';
    const r = await sb.auth.resetPasswordForEmail(email, { redirectTo: back });
    if (r.error) throw r.error;
  };
  C.setPassword = async (password) => { const r = await sb.auth.updateUser({ password }); if (r.error) throw r.error; C.recovery = false; };
  // Bytt passord når du er logget inn. Det nåværende passordet sjekkes først. Det gir også en fersk innlogging,
  // som Supabase krever («Secure password change»). Andre enheter logges ut av Supabase når passordet endres.
  C.changePassword = async (current, password) => {
    const r = await sb.auth.signInWithPassword({ email: S.user.email, password: current });
    if (r.error) throw /Invalid login credentials/i.test(r.error.message) ? new Error('Det nåværende passordet er ikke riktig.') : r.error;
    await C.setPassword(password);
  };
  // Google: sender brukeren til Google og tilbake til logg-inn
  C.signInGoogle = async (next) => {
    const back = location.href.replace(/[^/]*$/, '') + 'logg-inn?fra=google' + (next ? '&neste=' + encodeURIComponent(next) : '');
    // Sjekk først at Google er slått på i Supabase. Ellers sender Supabase brukeren til en side med en rå feilmelding.
    const st = await fetch(cfg.supabaseUrl + '/auth/v1/settings', { headers: { apikey: cfg.supabaseKey } }).then((x) => x.json()).catch(() => null);
    if (st && st.external && !st.external.google) throw new Error('Unsupported provider: provider is not enabled');
    if (cfg.googleClientId && location.origin === cfg.googleHome) {
      const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
      const rnd = () => hex(crypto.getRandomValues(new Uint8Array(24)));
      const nonce = rnd(), state = 'freelio.' + rnd();
      // Google får bare avtrykket av nonce. Supabase får selve verdien og sjekker at de hører sammen.
      const seal = hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(nonce)));
      localStorage.setItem(G_KEY, JSON.stringify({ state, nonce, next: next || '', at: Date.now() }));
      location.assign('https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: cfg.googleClientId, redirect_uri: cfg.googleHome + '/logg-inn', response_type: 'id_token', scope: 'openid email profile', nonce: seal, state }));
      return;
    }
    const r = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: back, skipBrowserRedirect: true } });
    if (r.error) throw r.error;
    location.assign(r.data.url);
  };
  // Kom tilbake fra Google: bytt beviset i en vanlig innlogging før dataene hentes
  const finishGoogle = async () => {
    if (!googleBack || googleBack.cancelled) return;
    try {
      const r = googleBack.token ? await sb.auth.signInWithIdToken({ provider: 'google', token: googleBack.token, nonce: googleBack.nonce }) : { error: new Error('Google: mangler gyldig svar') };
      if (r.error) throw r.error;
    } catch (e) { console.warn(e); C.googleError = 'Innloggingen med Google ble ikke fullført. Prøv igjen.'; }
  };
  // Telefon: engangskode på SMS
  C.sendSms = async (phone) => { const r = await sb.auth.signInWithOtp({ phone }); if (r.error) throw r.error; };
  C.verifySms = async (phone, token) => { const r = await sb.auth.verifyOtp({ phone, token, type: 'sms' }); if (r.error) throw r.error; };
  // Navn for brukere som logget inn med telefon
  C.setName = async (name) => {
    must(await sb.from('profiles').update({ name }).eq('id', C.uid));
    try { await sb.auth.updateUser({ data: { name } }); } catch (e) {}
    S.user.name = name; H.saveLocal();
  };
  C.needsName = () => !!(S.user && (!S.user.name || S.user.name === 'Ny bruker'));
  // Versjonen av brukervilkårene brukeren har godtatt. Øk den når vilkårene endres vesentlig.
  C.TERMS = '2026-11';
  // Alle må bekrefte at de er over 18 år og godta vilkårene én gang, også de som logger inn med Google eller telefon
  C.needsTerms = () => !!(S.user && !S.user.adult);
  C.acceptTerms = async () => {
    const r = await sb.auth.updateUser({ data: { adult: true, vilkar: C.TERMS, vilkarAt: new Date().toISOString() } });
    if (r.error) throw r.error;
    S.user.adult = true; H.saveLocal();
  };
  C.signOut = async () => { await H.flush(); await sb.auth.signOut(); };
  C.deleteAccount = async () => { await H.flush(); const jobs = S.myJobs.slice(), r = await sb.rpc('delete_my_account'); if (r.error) throw r.error; await Promise.all(jobs.map(H.dropJobImages)); await sb.auth.signOut(); };
  C.authError = (e) => {
    const m = (e && e.message) || '';
    if (/Invalid login credentials/i.test(m)) return 'Feil e-post eller passord.';
    if (/provider is not enabled|Unsupported provider/i.test(m)) return 'Denne innloggingen er ikke slått på ennå. (Supabase: slå på leverandøren under Authentication, Sign In / Providers.)';
    if (/phone provider|sms provider|Unsupported phone|twilio|messagebird|vonage|textlocal/i.test(m)) return 'Innlogging med telefon er ikke satt opp ennå. (Supabase: legg inn en SMS-leverandør under Authentication, Sign In / Providers, Phone.)';
    if (/token has expired|invalid otp|otp_expired|Token has expired or is invalid/i.test(m)) return 'Feil kode, eller koden er utløpt. Be om en ny kode.';
    if (/invalid phone|phone number/i.test(m)) return 'Skriv inn et gyldig telefonnummer.';
    if (/already registered|already been registered/i.test(m)) return 'Det finnes allerede en konto med denne e-posten. Logg inn i stedet.';
    if (/Email not confirmed/i.test(m)) return 'Du må bekrefte e-posten din først. Sjekk innboksen.';
    if (/sending (confirmation|magic link|recovery)? ?e-?mail|error sending/i.test(m)) return 'Vi fikk ikke sendt bekreftelses-e-posten. Prøv igjen om litt, eller meld fra til oss.';
    if (/different from the old|same as the old|same_password/i.test(m)) return 'Det nye passordet må være forskjellig fra det gamle.';
    if (/requires? (recent login|reauthentication)|reauthentication/i.test(m)) return 'Logg ut og inn igjen, og prøv på nytt.';
    if (/at least \d+|Password should/i.test(m)) return 'Passordet må ha minst 8 tegn.';
    if (/session missing|not authenticated|Auth session/i.test(m)) return 'Lenken er ugyldig eller utløpt. Be om en ny lenke.';
    if (/valid email|invalid format/i.test(m)) return 'Skriv inn en gyldig e-postadresse.';
    if (/rate limit|too many/i.test(m)) return 'For mange forsøk. Vent litt og prøv igjen.';
    if (/signups? (are|is) disabled|signups not allowed/i.test(m)) return 'Det er ikke mulig å opprette nye kontoer akkurat nå. (Supabase: e-postinnlogging eller nye registreringer er slått av.)';
    return errText(e);
  };

  /* ---------- oppstart ---------- */
  H.mountHeader(); H.mountFooter();
  document.querySelectorAll('[data-skel]').forEach((n) => { n.setAttribute('aria-busy', 'true'); n.innerHTML = H.skel(n.dataset.skel); });
  // Sider med bare tekst, og skjemaer som selv sier fra når noe ikke ble sendt. De virker også når databasen er nede.
  const TEXT_PAGES = ['vilkar', 'frilansvilkar', 'personvern', 'cookies', 'om', 'hjelp', 'meld-feil', 'avmeld', 'slik-fungerer-det', '404'];
  const OPEN_PAGES = ['logg-inn', ...TEXT_PAGES];
  finishGoogle().then(() => C.pull())
    .then(() => {
      C.ready = true; if (C.dirty) { C.dirty = false; H.save(); }
      if (C.needsTerms() && !OPEN_PAGES.includes(document.body.dataset.page)) {
        const here = (location.pathname.split('/').pop() || './') + location.search;
        location.replace('logg-inn?neste=' + encodeURIComponent(here));
      }
    })
    .catch((e) => {
      console.error(e);
      const missing = /does not exist|schema cache|PGRST205|42P01/i.test((e && (e.message || e.code)) || '');
      C.on = false;
      H.save = H.saveLocal; H.go = (url) => { location.href = url; }; H.flush = () => Promise.resolve(); H.social = localSocial;
      Object.assign(S, H.load(true));
      H.prune();
      if (missing) { H.flashNow = 'Databasen er ikke satt opp ennå. Siden kjører i demo-modus.'; return; }
      // Nede: sider der du kan booke, skrive eller lagre, åpnes ikke, så ingen tror at noe ble lagret
      C.down = true; H.mountHeader();
      const page = document.body.dataset.page;
      if (['index', 'fagfelt'].includes(page) || TEXT_PAGES.includes(page)) { H.flashNow = 'Fikk ikke kontakt med Freelio. Prøv igjen om litt.'; return; }
      const main = document.querySelector('main');
      main.innerHTML = `<div class="wrap section"><div class="empty" role="alert"><h1 style="font-size:22px">Vi får ikke kontakt med Freelio</h1><span>Det kan være nettet ditt, eller en feil hos oss. Det du har lagret før, er trygt. Prøv igjen om litt.</span><button class="btn primary sm" type="button" data-a="reload">Prøv igjen</button></div></div>`;
      H.actions.reload = () => location.reload();
      return true;
    })
    .then((stopped) => { if (stopped !== true) runPageScripts(); });
})();
