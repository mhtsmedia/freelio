/* Bilder og video som brukerne laster opp: krymping, utsnitt, profilbilde og komprimering av video.
   Brukes på bli-frilanser.html, min-side.html, utforsk.html, bestilling.html og ny-annonse.html. Lastes etter app.js, så de andre sidene slipper det.
   H.storeImage og H.dropImage (lagring) ligger i app.js og cloud.js. */
(function () {
  const H = window.H, S = H.S;

  // Krymper et bilde før det tegnes i endelig størrelse. Tegnes et stort bilde rett ned i et lite, hopper nettleseren
  // over de fleste pikslene, og da ser bildet mye mer kornete ut enn originalen. Her halveres det i stedet til det er
  // under dobbelt så stort som målet, så hver piksel blir et snitt av de den erstatter. Virker likt i alle nettlesere.
  // w og h er størrelsen på src, k er hvor mye det skal krympes. Tegn resultatet med bredde og høyde, og med g.imageSmoothingQuality = 'high'.
  H.shrink = (src, w, h, k) => {
    let last = null;
    while (k <= 0.5) {
      // Safari på iPhone klarer ikke lerret på over 16 millioner piksler, så veldig store bilder tar et lengre første steg
      let n = 2; while ((w / n) * (h / n) > 16e6) n *= 2;
      if (k * n > 1) break;
      const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(w / n)); cv.height = Math.max(1, Math.round(h / n));
      const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(src, 0, 0, cv.width, cv.height);
      if (last) last.width = last.height = 0; // frigjør minnet med en gang
      src = last = cv; w = cv.width; h = cv.height; k *= n;
    }
    return src;
  };
  H.resizeImage = async (file, max, square = false, q = 0.82) => {
    if (!file || !/^image\//.test(file.type)) throw new Error('Velg en bildefil (JPG, PNG eller WebP).');
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Kunne ikke lese bildet. Prøv JPG eller PNG.')); i.src = URL.createObjectURL(file); }); }
    const w = bmp.width || bmp.naturalWidth, h = bmp.height || bmp.naturalHeight;
    let sx = 0, sy = 0, sw = w, sh = h;
    if (square) { const m = Math.min(w, h); sx = (w - m) / 2; sy = (h - m) / 2; sw = sh = m; }
    const k = Math.min(1, max / Math.max(sw, sh)), cw = Math.round(sw * k), ch = Math.round(sh * k);
    const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
    const g = cv.getContext('2d'), kx = cw / sw, ky = ch / sh; g.imageSmoothingQuality = 'high';
    g.drawImage(H.shrink(bmp, w, h, k), -sx * kx, -sy * ky, w * kx, h * ky);
    const blob = await new Promise((r) => cv.toBlob((b) => (b && b.type === 'image/webp' ? r(b) : cv.toBlob(r, 'image/jpeg', q)), 'image/webp', q));
    return { blob, w: cw, h: ch };
  };
  // Lager et stillbilde fra videoen som brukes i rutenettet
  H.videoPoster = (file) => {
    return new Promise((res, rej) => {
      const v = document.createElement('video'), u = URL.createObjectURL(file);
      const stop = setTimeout(() => { URL.revokeObjectURL(u); rej(new Error('Nettleseren kan ikke lese denne videoen. Prøv MP4.')); }, 15000);
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = u;
      v.onerror = () => { clearTimeout(stop); URL.revokeObjectURL(u); rej(new Error('Nettleseren kan ikke lese denne videoen. Prøv MP4.')); };
      v.onloadedmetadata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 3); };
      v.onseeked = () => {
        const k = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas');
        c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
        const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
        g.drawImage(H.shrink(v, v.videoWidth, v.videoHeight, k), 0, 0, c.width, c.height);
        c.toBlob((b) => { clearTimeout(stop); URL.revokeObjectURL(u); b ? res({ blob: b, w: v.videoWidth, h: v.videoHeight, dur: Math.round(v.duration) }) : rej(new Error('Kunne ikke lage forhåndsvisning.')); }, 'image/jpeg', 0.82);
      };
    });
  };
  H.VID_MB = () => (window.Cloud && Cloud.on ? 50 : 3);
  // Komprimerer en video i nettleseren til den er under grensen. Bruker Mediabunny (WebCodecs).
  // Lastes bare inn når noen faktisk laster opp en video som er for stor.
  // o.max er grensen i byte (standard er grensen for porteføljen), o.minBr er laveste bitrate vi godtar.
  // o.overlay(w, h) gir et lag (canvas) som tegnes oppå hvert bilde i videoen, for eksempel et vannmerke.
  // Med overlay lages videoen alltid på nytt, også når den er liten nok. o.long og o.maxBr begrenser størrelse og kvalitet.
  H.fitVideo = async (file, onProgress, o = {}) => {
    const max = o.max || H.VID_MB() * 1048576, mbTxt = Math.round(max / 1048576), minBr = o.minBr || 350000;
    if (file.size <= max && !o.overlay) return file;
    if (!window.VideoEncoder) throw new Error(o.overlay ? 'Denne nettleseren kan ikke legge vannmerke på video.' : 'Videoen er over ' + mbTxt + ' MB, og denne nettleseren kan ikke gjøre den mindre. Prøv Chrome, Edge eller Safari, eller korte ned videoen.');
    const MB = await import(new URL('js/vendor/mediabunny-1.61.4.min.mjs', document.baseURI).href);
    const input = new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) });
    const vt = await input.getPrimaryVideoTrack();
    if (!vt) throw new Error('Fant ingen video i filen.');
    const dur = await input.computeDuration();
    const audioBr = 96000, dw = vt.displayWidth, dh = vt.displayHeight;
    // Sikter på 88 % av grensen. Blir filen likevel for stor, prøver den igjen med lavere kvalitet.
    let vbr = Math.min(o.maxBr || 6e6, Math.floor((max * 0.88 * 8) / Math.max(1, dur) - audioBr));
    if (vbr < minBr) throw new Error(`Videoen er for lang til å bli under ${mbTxt} MB i god kvalitet. Korte den ned til under ${Math.floor((max * 0.88 * 8) / (minBr + 100000) / 60)} minutter.`);
    for (let round = 0; round < 3; round++) {
      const long = Math.min(o.long || 1920, vbr > 3.5e6 ? 1920 : vbr > 1.6e6 ? 1280 : vbr > 800000 ? 960 : 640);
      const k = Math.min(1, long / Math.max(dw, dh));
      const width = Math.round((dw * k) / 2) * 2, height = Math.round((dh * k) / 2) * 2;
      const src = round ? new MB.Input({ formats: MB.ALL_FORMATS, source: new MB.BlobSource(file) }) : input;
      const output = new MB.Output({ format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new MB.BufferTarget() });
      const video = { width, height, fit: 'fill', bitrate: vbr };
      if (o.overlay) {
        // Tegner hvert bilde på et lerret og legger laget oppå. Laget lages bare én gang.
        const lay = o.overlay(width, height), cv = document.createElement('canvas'); cv.width = width; cv.height = height;
        const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
        Object.assign(video, { forceTranscode: true, processedWidth: width, processedHeight: height, process: (s) => { s.drawWithFit(g, { fit: 'fill' }); g.drawImage(lay, 0, 0); return cv; } });
      }
      const conv = await MB.Conversion.init({ input: src, output, video, audio: { bitrate: audioBr }, showWarnings: false });
      if (!conv.isValid) throw new Error('Nettleseren kan ikke komprimere denne videoen. Prøv å eksportere den som MP4 og last opp igjen.');
      if (onProgress) conv.onProgress = (p) => onProgress(Math.min(99, Math.round((round * 100 + p * 100) / (round + 1))));
      await conv.execute();
      const out = new Blob([output.target.buffer], { type: 'video/mp4' });
      if (out.size <= max) { if (onProgress) onProgress(100); return out; }
      vbr = Math.floor(vbr * ((max * 0.8) / out.size));
      if (vbr < minBr * 0.7) break;
    }
    throw new Error(`Klarte ikke å få videoen under ${mbTxt} MB. Korte den ned og prøv igjen.`);
  };
  // Redigering av profilbilde: dra for å flytte, zoom med glidebryter, hjul eller to fingre, roter 90 grader.
  // Gir tilbake et kvadratisk bilde (512 x 512) eller null hvis brukeren avbryter.
  // Beskjær et bilde. o.aspect er bredde/høyde (1 = kvadrat), o.round viser sirkel (profilbilde).
  H.cropImage = (file, o = {}) => new Promise((resolve) => {
    const A = o.aspect || 1, ROUND = o.round !== false && A === 1 && !o.aspect;
    const OUTW = o.outW || 512, OUTH = Math.round(OUTW / A);
    const TITLE = o.title || 'Juster profilbildet';
    const finish = (val) => { dlg.close(200); resolve(val); };
    const dlg = H.dialog({ label: TITLE, onEsc: () => finish(null) }), wrap = dlg.el;
    wrap.innerHTML = `<div class="crop-box"${A > 1 ? ' style="width:min(680px,100%)"' : ''}>
        <div class="row" style="justify-content:space-between"><b style="font-size:17px">${H.esc(TITLE)}</b><button type="button" class="ibtn" data-c="cancel" aria-label="Avbryt">${H.icon('close', 18, 2)}</button></div>
        <p class="hint">${H.esc(o.hint || 'Dra bildet for å flytte det. Zoom slik at ansiktet ditt fyller sirkelen.')}</p>
        <div class="crop-view${ROUND ? ' round' : ''}" style="aspect-ratio:${A}" tabindex="0" aria-label="Bildeutsnitt. Bruk piltastene for å flytte og pluss eller minus for å zoome."><img alt="" draggable="false"></div>
        <div class="row" style="gap:12px;flex-wrap:nowrap"><span aria-hidden="true">${H.icon('search', 16)}</span><label class="sr" for="cropZoom">Zoom</label><input type="range" id="cropZoom" min="1" max="4" step="0.01" value="1" class="crop-range"><button type="button" class="ibtn" data-c="rotate" aria-label="Roter 90 grader" title="Roter">${H.icon('rotate', 18)}</button></div>
        <div class="row" style="justify-content:flex-end"><button type="button" class="btn soft" data-c="cancel">Avbryt</button><button type="button" class="btn primary" data-c="save">Bruk bildet</button></div>
      </div>`;
    dlg.show();
    const view = wrap.querySelector('.crop-view'), img = view.querySelector('img'), zoomEl = wrap.querySelector('#cropZoom');
    let src = null, iw = 0, ih = 0, V = 0, VH = 0, base = 1, zoom = 1, x = 0, y = 0;
    const clamp = () => {
      const s = base * zoom, mx = Math.max(0, (iw * s - V) / 2), my = Math.max(0, (ih * s - VH) / 2);
      x = Math.min(mx, Math.max(-mx, x)); y = Math.min(my, Math.max(-my, y));
    };
    const draw = () => {
      clamp(); const s = base * zoom;
      img.style.width = iw + 'px'; img.style.height = ih + 'px';
      img.style.transform = `translate(${x - (iw * s) / 2}px, ${y - (ih * s) / 2}px) scale(${s})`;
      zoomEl.value = zoom;
    };
    const setSource = (canvasOrImg) => {
      src = canvasOrImg; iw = src.width || src.naturalWidth; ih = src.height || src.naturalHeight;
      V = view.clientWidth; VH = view.clientHeight; base = Math.max(V / iw, VH / ih); zoom = 1; x = 0; y = 0;
      img.src = src.toDataURL ? src.toDataURL('image/jpeg', 0.92) : src.src;
      draw();
    };
    const load = new Image();
    let rot = 0;
    const rotate = () => {
      const cv = document.createElement('canvas'); cv.width = ih; cv.height = iw;
      const g = cv.getContext('2d'); g.translate(ih, 0); g.rotate(Math.PI / 2); g.drawImage(src, 0, 0); setSource(cv); rot = (rot + 1) % 4;
    };
    // o.state gjenoppretter et tidligere utsnitt, så du kan justere bildet uten å laste det opp på nytt
    load.onload = () => {
      setSource(load);
      const st = o.state;
      if (st) { for (let i = 0; i < (st.rot || 0); i++) rotate(); zoom = Math.min(4, Math.max(1, st.zoom || 1)); x = (st.rx || 0) * V; y = (st.ry || 0) * VH; draw(); }
    };
    load.onerror = () => { H.toast('Kunne ikke lese bildet. Prøv JPG eller PNG.'); finish(null); };
    load.src = URL.createObjectURL(file);
    const setZoom = (z, cx = 0, cy = 0) => {
      const nz = Math.min(4, Math.max(1, z)), k = nz / zoom;
      x = cx + (x - cx) * k; y = cy + (y - cy) * k; zoom = nz; draw();
    };
    // Dra og klyp
    const pts = new Map(); let pinch = 0;
    view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } });
    view.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId)) return;
      const prev = pts.get(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) setZoom(zoom * (d / pinch)); pinch = d; return; }
      x += e.clientX - prev[0]; y += e.clientY - prev[1]; draw();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    view.addEventListener('wheel', (e) => { e.preventDefault(); const r = view.getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY * 0.0015), e.clientX - r.left - V / 2, e.clientY - r.top - VH / 2); }, { passive: false });
    view.addEventListener('keydown', (e) => {
      const m = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[e.key];
      if (m) { e.preventDefault(); x += m[0]; y += m[1]; draw(); }
      if (e.key === '+' || e.key === '=') setZoom(zoom + 0.1);
      if (e.key === '-') setZoom(zoom - 0.1);
    });
    zoomEl.addEventListener('input', () => setZoom(+zoomEl.value));
    wrap.addEventListener('click', (e) => {
      const c = e.target.closest('[data-c]'); if (!c) { if (e.target === wrap) finish(null); return; }
      if (c.dataset.c === 'cancel') finish(null);
      if (c.dataset.c === 'rotate' && src) rotate();
      if (c.dataset.c === 'save' && src) {
        const cv = document.createElement('canvas'); cv.width = OUTW; cv.height = OUTH;
        const g = cv.getContext('2d'), k = OUTW / V, s = base * zoom * k;
        g.fillStyle = '#fff'; g.fillRect(0, 0, OUTW, OUTH);
        g.translate(OUTW / 2 + x * k, OUTH / 2 + y * k); g.scale(s, s);
        g.imageSmoothingQuality = 'high'; g.drawImage(H.shrink(src, iw, ih, s), -iw / 2, -ih / 2, iw, ih);
        const state = { zoom, rx: x / V, ry: y / VH, rot };
        const done = (b) => { if (b) b.cropState = state; finish(b); };
        cv.toBlob((b) => (b && b.type === 'image/webp' ? done(b) : cv.toBlob(done, 'image/jpeg', 0.88)), 'image/webp', 0.88);
      }
    });
    setTimeout(() => view.focus(), 50);
  });
  H.photoNote = 'Profilbildet skal være et tydelig bilde av deg selv, der ansiktet ditt synes. Ikke bruk logo, tegning, kjæledyr eller bilder av arbeid du har gjort. Da vet kundene hvem de møter.';
  H.photoPicker = (who) => `<div class="photo-pick">
      ${H.avatar(who, 88)}
      <div class="stack grow" style="gap:8px">
        <b style="font-size:15px">Profilbilde</b>
        <p class="hint">${H.photoNote}</p>
        <label class="check"><input type="checkbox" id="photoOk"> <span>Bildet er av meg</span></label>
        <div class="row"><label class="btn soft sm" for="photoFile" id="photoBtn">${who.photo ? 'Bytt bilde' : 'Last opp bilde'}</label><input type="file" id="photoFile" accept="image/jpeg,image/png,image/webp" class="sr">${who.photo && who.photoSrc ? '<button type="button" class="btn soft sm" data-a="photoEdit">Juster bildet</button>' : ''}${who.photo ? '<button type="button" class="btn link small" data-a="photoRemove">Fjern bildet</button>' : ''}</div>
        <span class="err-text" id="photoErr" role="alert"></span>
      </div>
    </div>`;
  // Lagrer et nytt utsnitt av profilbildet. src er originalen (ny ved opplasting, samme ved justering).
  H.setPhoto = async (blob, src) => {
    const url = await H.storeImage('avatar', blob);
    const old = S.user && S.user.photo, oldSrc = S.user && S.user.photoSrc;
    if (S.user) Object.assign(S.user, { photo: url, photoSrc: src, photoCrop: blob.cropState || null });
    if (S.profile) S.profile.photo = url;
    H.save(); H.dropImage(old); if (oldSrc && oldSrc !== src) H.dropImage(oldSrc); H.mountHeader();
    if (H.savePhotoMeta) H.savePhotoMeta(src, blob.cropState || null);
  };
  H.photoEditDone = null;
  H.bindPhotoPicker = (done) => {
    H.photoEditDone = done;
    const inp = document.getElementById('photoFile'); if (!inp) return;
    const err = (t) => { document.getElementById('photoErr').textContent = t; };
    inp.addEventListener('click', (e) => { if (!document.getElementById('photoOk').checked) { e.preventDefault(); err('Kryss av for at bildet er av deg før du laster opp.'); } });
    inp.addEventListener('change', async () => {
      const file = inp.files[0]; inp.value = ''; if (!file) return;
      if (!document.getElementById('photoOk').checked) { err('Kryss av for at bildet er av deg før du laster opp.'); return; }
      const btn = document.getElementById('photoBtn');
      try {
        if (!/^image\//.test(file.type)) throw new Error('Velg en bildefil (JPG, PNG eller WebP).');
        btn.textContent = 'Juster bildet …';
        const blob = await H.cropImage(file);
        if (!blob) { btn.textContent = S.user && S.user.photo ? 'Bytt bilde' : 'Last opp bilde'; return; }
        btn.textContent = 'Laster opp …';
        // Originalen lagres også, så bildet kan justeres senere uten ny opplasting
        const orig = await H.resizeImage(file, 1600);
        await H.setPhoto(blob, await H.storeImage('avatar-src', orig.blob));
        H.toast('Profilbildet er oppdatert'); done && done();
      } catch (e) { err(e.message || 'Kunne ikke laste opp bildet.'); btn.textContent = 'Last opp bilde'; }
    });
  };

  Object.assign(H.actions, {
    photoEdit: async () => {
      const src = S.user && S.user.photoSrc; if (!src) return;
      try {
        const file = await (await fetch(src)).blob();
        const blob = await H.cropImage(file, { state: S.user.photoCrop });
        if (!blob) return;
        await H.setPhoto(blob, src);
        H.toast('Profilbildet er oppdatert'); if (H.photoEditDone) H.photoEditDone();
      } catch (e) { H.toast(e.message || 'Kunne ikke åpne bildet'); }
    },
    photoRemove: () => { const old = S.user && S.user.photo; H.dropImage(S.user && S.user.photoSrc); if (S.user) { S.user.photoSrc = null; S.user.photoCrop = null; } if (H.savePhotoMeta) H.savePhotoMeta(null, null); if (S.user) S.user.photo = null; if (S.profile) S.profile.photo = null; H.save(); H.dropImage(old); H.mountHeader(); H.toast('Profilbildet er fjernet'); H.rerender(); }
  });
})();
