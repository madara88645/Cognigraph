import { I18N_TRD_PLAIN_NAMES, I18N_TRD_REGION_NAMES, I18N_TRD_REGIONS } from '../src/lib/i18n-tr-regions.js';
import { CORTICAL_IDS } from '../src/brain/parcellation.js';
import { createTourView } from './viewer.js';
import { tourRegions, tourStops, tourDescriptions, tourLayer, tourSearch } from './regions.js';

function initAtlasTour() {
  const byId = id => document.getElementById(id);
  const qs = s => document.querySelector(s);
  const region = id => tourRegions.find(r => r[0] === id);
  const controls = {
    surface: ['İnsan beyni', 'Nöroanatomi', '', 83, 13],
    cut: ['Sol yarımküre', 'İç yüz', 'Sağ yarımküreyi kaldırdık. Sol yarımkürenin iç yüzünü ve iki tarafı birbirine bağlayan yapıları inceleyebilirsin.', -90, 3],
    deep: ['İç yapılar', 'Derin bölgeler', 'Dış katman saydamlaştı. Ortadaki yapılardan birini seçerek bellek, hareket ve duygu ağlarını keşfet.', 67, 14],
  };
  const angles = [
    ['Sol yan', 90, 0], ['Sağ yan', -90, 0], ['Önden', 0, 0],
    ['Arkadan', 180, 0], ['Üstten', 0, 89], ['Alttan', 0, -89],
  ];
  const about = byId('about'), catalogue = byId('catalogue');
  const run = byId('run'), stops = qs('.stops');
  const canvas = byId('brain'), subject = byId('subject');
  const title = byId('name'), query = byId('query'), views = byId('views');
  const hover = byId('hover'), reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const stopTime = 6300;
  let selection = null, layer = 'surface', view = null, preset = null;
  let playing = false, elapsed = 0, since = 0, nextFrame = 0, resumable = false;
  let activeStop = 0;
  let list = [];

  function alignLabel() {
    const width = qs('.copy').clientWidth;
    title.style.fontSize = '';
    let px = parseFloat(getComputedStyle(title).fontSize);
    const mobile = window.matchMedia('(max-width:820px), (max-aspect-ratio: 4/5)').matches;
    while ((title.scrollWidth > width + 1 || title.offsetHeight > px * (mobile ? 1.43 : 2.45)) && px > 20) {
      px -= 1;
      title.style.fontSize = px + 'px';
    }
  }

  function draw({ yaw, pitch, zoom }) {
    byId('loading').hidden = true;
    byId('scale').textContent = '%' + Math.round(zoom * 100);
    byId('out').disabled = zoom <= .621;
    byId('in').disabled = zoom >= 2.799;
    const dir = Math.abs(pitch) > 53 ? (pitch > 0 ? 4 : 5) : [2, 0, 3, 1][((Math.round(yaw / 90) % 4) + 4) % 4];
    qs('#angle span').textContent = angles[dir][0];
  }

  function spin(on) {
    const button = byId('spin');
    button.setAttribute('aria-pressed', String(on));
    button.title = on ? 'Dönüşü durdur (D)' : 'Otomatik döndür (D)';
    button.setAttribute('aria-label', button.title);
    if (on) pause();
    view?.setOrbit(on);
  }

  function tooltip(id, x, y) {
    hover.hidden = !id || id === selection;
    if (hover.hidden) return;
    hover.textContent = region(id)[1];
    hover.style.left = Math.min(window.innerWidth - hover.offsetWidth - 8, x + 16) + 'px';
    hover.style.top = Math.min(window.innerHeight - hover.offsetHeight - 8, y + 16) + 'px';
  }

  function show(id, options = {}) {
    tooltip(null);
    spin(false);
    if (!options.tour) pause(true);
    const prev = selection;
    selection = id;
    layer = options.layer || tourLayer(id, CORTICAL_IDS);
    const [name, category, description, azimuth, elevation] = id ? [
      region(id)[1], region(id)[2], tourDescriptions[id] || I18N_TRD_REGIONS[id].plain,
      region(id)[3], region(id)[4],
    ] : controls[layer];
    document.body.classList.toggle('selected', Boolean(id));
    document.body.classList.toggle('overview', !id && layer === 'surface');
    if (id) title.textContent = name;
    else {
      const [first, ...rest] = name.split(' ');
      const em = document.createElement('em');
      em.textContent = rest.join(' ');
      title.replaceChildren(document.createTextNode(first + ' '), em);
    }
    title.title = id ? I18N_TRD_REGION_NAMES[id] : name;
    subject.textContent = category;
    byId('description').textContent = description;
    byId('number').textContent = id ? String(tourRegions.indexOf(region(id)) + 1).padStart(2, '0') : '–';
    byId('deselect').hidden = !id;
    document.querySelectorAll('[data-layer]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.layer === layer)));
    stops.querySelectorAll('button').forEach(b => b.setAttribute('aria-current', String(b.dataset.stop === id)));
    preset = [azimuth, elevation];
    if (!options.snap && !reducedMotion.matches && prev !== id) {
      qs('.copy').animate([{ opacity: .18, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
        { duration: 310, easing: 'ease-out' });
    }
    view?.setTarget(id, layer, options.keep ? view.angles() : preset,
      { snap: options.snap, tour: options.tour, keep: options.keep, duration: options.tour ? 1550 : options.keep ? 450 : 1070 });
    alignLabel();
  }

  function paintPlay() {
    const label = playing ? 'Duraklat' : resumable ? 'Devam et' : 'Turu başlat';
    byId('runName').textContent = label;
    run.setAttribute('aria-label', label);
    run.title = label + ' (Boşluk)';
    document.body.classList.toggle('touring', playing || resumable);
    run.querySelector('use').setAttribute('href', playing ? '#pause' : '#play');
  }

  function pause(reset = false) {
    if (playing) {
      elapsed = Math.min(stopTime, performance.now() - since);
      cancelAnimationFrame(nextFrame); playing = false; resumable = true;
    }
    if (reset) {
      elapsed = 0; resumable = false;
      stops.style.removeProperty('--elapsed');
    }
    paintPlay();
  }

  function progress(now) {
    if (!playing) return;
    elapsed = Math.max(0, now - since);
    if (elapsed >= stopTime) {
      if (++activeStop >= tourStops.length) { pause(true); return; }
      show(tourStops[activeStop], { tour: true });
      since = now; elapsed = 0;
    }
    view?.follow(elapsed, stopTime);
    stops.style.setProperty('--elapsed', String(elapsed / stopTime));
    nextFrame = requestAnimationFrame(progress);
  }

  function play() {
    if (playing) { pause(); return; }
    spin(false);
    if (!resumable) {
      activeStop = 0; elapsed = 0;
      show(tourStops[0], { tour: true });
    }
    playing = true; since = performance.now() - elapsed;
    paintPlay(); progress(performance.now());
  }

  function step(delta) {
    const n = tourRegions.length;
    const index = selection ? tourRegions.indexOf(region(selection)) : (delta > 0 ? -1 : 0);
    show(tourRegions[(index + delta + n) % n][0]);
  }

  function catalogueList() {
    const term = tourSearch(query.value);
    const entries = tourRegions.filter(([id, name, category]) => {
      const data = I18N_TRD_REGIONS[id];
      const text = [id, name, category, I18N_TRD_PLAIN_NAMES[id], I18N_TRD_REGION_NAMES[id],
        data.plain, data.keywords, tourDescriptions[id] || ''].join(' ');
      return tourSearch(text).includes(term);
    });
    list = entries;
    byId('result').textContent = entries.length ? entries.length + ' bölge' : 'Eşleşme yok. Bir bölge adı veya işlev dene.';
    const el = byId('regionList');
    el.replaceChildren();
    entries.forEach(([id, name, category]) => {
      const b = document.createElement('button');
      b.innerHTML = '<strong></strong><small></small><svg aria-hidden="true"><use href="#right"/></svg>';
      b.querySelector('strong').textContent = name;
      b.querySelector('small').textContent = category;
      b.setAttribute('aria-current', String(id === selection));
      b.title = I18N_TRD_REGION_NAMES[id];
      b.addEventListener('click', () => { catalogue.close(); show(id); });
      el.append(b);
    });
    el.scrollTop = 0;
  }
  function openList() {
    pause(); spin(false); query.value = ''; catalogueList(); catalogue.showModal(); query.focus();
  }
  function openInfo(sources) {
    pause(); spin(false); about.showModal();
    const info = qs('.info');
    info.scrollTop = sources ? qs('.info h3').offsetTop - info.offsetTop : 0;
  }
  function menu(open) {
    views.hidden = !open;
    byId('angle').setAttribute('aria-expanded', String(open));
  }
  function changeAngle(to) {
    pause(); spin(false); menu(false);
    view?.setTarget(selection, layer, to, { duration: 880 });
  }

  const icons = ['hand', 'voice', 'eye', 'memory', 'balance'];
  tourStops.forEach((id, index) => {
    const b = document.createElement('button');
    b.dataset.stop = id;
    b.innerHTML = '<svg aria-hidden="true"><use href="#' + icons[index] + '"/></svg>' + region(id)[2];
    b.title = region(id)[1];
    b.addEventListener('click', () => show(id));
    stops.append(b);
  });
  angles.forEach(([text, az, el]) => {
    const b = document.createElement('button');
    b.textContent = text;
    b.addEventListener('click', () => { changeAngle([az, el]); byId('angle').focus(); });
    views.append(b);
  });
  document.querySelectorAll('[data-layer]').forEach(b => {
    b.addEventListener('click', () => show(null, { layer: b.dataset.layer }));
  });
  document.addEventListener('pointerdown', e => { if (!e.target.closest('.angle')) menu(false); });
  byId('angle').onclick = () => menu(views.hidden);
  byId('previous').onclick = () => step(-1);
  byId('next').onclick = () => step(1);
  byId('in').onclick = () => view?.changeZoom(1.19);
  byId('out').onclick = () => view?.changeZoom(1 / 1.19);
  byId('spin').onclick = () => spin(byId('spin').getAttribute('aria-pressed') !== 'true');
  byId('resetView').onclick = () => changeAngle(preset);
  byId('deselect').onclick = () => show(null, { layer, keep: true });
  byId('browse').onclick = openList;
  byId('how').onclick = () => openInfo(false);
  byId('sources').onclick = () => openInfo(true);
  run.onclick = play;
  query.addEventListener('input', catalogueList);
  query.addEventListener('keydown', e => {
    if (e.key === 'Enter' && list.length) { catalogue.close(); show(list[0][0]); }
    if (e.key === 'ArrowDown' && list.length) { e.preventDefault(); qs('#regionList button').focus(); }
  });
  [catalogue, about].forEach(dialog => {
    dialog.querySelector('.dismiss').onclick = () => dialog.close();
    dialog.addEventListener('click', e => {
      if (e.target !== dialog) return;
      const r = dialog.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
    });
  });
  const expand = byId('expand');
  expand.hidden = !document.fullscreenEnabled;
  expand.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch { expand.hidden = true; }
  };
  document.addEventListener('fullscreenchange', () => {
    const full = Boolean(document.fullscreenElement);
    expand.querySelector('use').setAttribute('href', full ? '#unfit' : '#fit');
    expand.title = full ? 'Tam ekrandan çık' : 'Tam ekran';
    expand.setAttribute('aria-label', expand.title);
  });
  document.addEventListener('keydown', e => {
    if (e.metaKey || e.altKey || e.ctrlKey || about.open || catalogue.open) return;
    const key = e.key.toLowerCase();
    if (key === 'escape') {
      if (!views.hidden) { menu(false); byId('angle').focus(); }
      else if (playing) pause();
      else show(null, { layer, keep: true });
    }
    if (key === 'arrowleft' || key === 'arrowright') { e.preventDefault(); step(key === 'arrowleft' ? -1 : 1); }
    if (key === 'b' || key === '/') { e.preventDefault(); openList(); }
    if (key === 'd') byId('spin').click();
    if (key === 'r') changeAngle(preset);
    if (key === 'f' && !expand.hidden) expand.click();
    if (key === '+' || key === '=') byId('in').click();
    if (key === '-') byId('out').click();
    if (key === ' ' && !e.target.closest('button,a')) { e.preventDefault(); play(); }
  });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pause(); spin(false); } });
  const updateStatus = ok => {
    byId('loading').hidden = ok;
    if (!ok) {
      pause(); byId('loading').textContent = '3B görünüm durakladı. Grafik bağlantısı bekleniyor…';
    }
  };
  try {
    view = createTourView(canvas, {
      draw, hover: tooltip, context: updateStatus,
      pick: id => show(id === selection ? null : id, { layer, keep: true }), interrupt: () => { pause(); spin(false); },
    });
  } catch (error) {
    console.warn('Beyin modeli yüklenemedi.', error);
    byId('loading').textContent = '3B görünüm açılamadı. WebGL 2 destekli bir tarayıcı kullan. Bölge kartlarını yine de okuyabilirsin.';
    qs('.tools').hidden = true;
  }
  show(null, { snap: true });
  document.fonts.ready.then(alignLabel);
  window.addEventListener('resize', alignLabel);
}

initAtlasTour();
