(() => {
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const make = (tag, props) => Object.assign(document.createElement(tag), props);
  const REPO = 'LarpClient/larpify';
  const SOURCE = 'https://larpclient.github.io/larpify/altstore.json';
  const store = {
    get: (k) => { try { return localStorage.getItem(k); } catch { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  };
  let lang = store.get('lp.lang') || (navigator.language.startsWith('pl') ? 'pl' : 'en');
  const t = (pl, en) => (lang === 'pl' ? pl : en);

  function toast(text) {
    const el = $('#toast');
    el.textContent = text;
    el.classList.add('show');
    clearTimeout(toast.id);
    toast.id = setTimeout(() => el.classList.remove('show'), 2400);
  }

  /* Downloads: /latest/download/<name> always points at the newest release. */
  $$('[data-file]').forEach((a) => (a.href = `https://github.com/${REPO}/releases/latest/download/${a.dataset.file}`));
  // A release may come without an iPhone build, so .ipa points at the newest one that has it.
  const ipaLink = $('[data-file="Larpify.ipa"]');
  ipaLink.href = `https://github.com/${REPO}/releases/download/v1.17.2/Larpify.ipa`;
  const ua = navigator.userAgent;
  const os = /iPhone|iPad/.test(ua) || (/Mac/.test(ua) && navigator.maxTouchPoints > 1) ? 'ios'
    : /Android/.test(ua) ? 'android' : /Windows/.test(ua) ? 'windows' : /Linux/.test(ua) ? 'linux' : null;
  if (os) {
    const card = $(`[data-os="${os}"]`);
    card.classList.add('mine');
    // iPhone installs through AltStore, so its button goes to the instructions.
    if (os !== 'ios') $('#heroDownload').href = card.querySelector('[data-file]').href;
  }
  const osName = { windows: 'Windows', android: 'Android', ios: 'iPhone', linux: 'Linux' }[os];

  let releases = [];
  function renderReleases() {
    if (osName) $('#heroDownload').textContent = t(`Pobierz na ${osName}`, `Download for ${osName}`);
    if (!releases.length) return;
    const latest = releases[0];
    const date = new Date(latest.published_at).toLocaleDateString(lang);
    $('#version').textContent = t(`Najnowsza wersja: ${latest.tag_name} z ${date}`, `Latest version: ${latest.tag_name}, ${date}`);
    $('#heroMeta').textContent = `${latest.tag_name} · Windows · Android · iPhone · Linux`;
    $('#log').replaceChildren(...releases.slice(0, 5).map((r) => {
      const li = make('li');
      const lines = (r.body || '').split('\n')
        .map((l) => l.replace(/[*`#]/g, '').replace(/^\s*-\s*/, '').trim())
        .filter((l) => l.length > 30 && !l.startsWith('http'));
      li.append(
        make('a', { href: r.html_url, textContent: r.tag_name, target: '_blank', rel: 'noopener' }),
        make('span', { textContent: lines[0] || r.name, lang: 'en' }),
      );
      return li;
    }));
  }
  fetch(`https://api.github.com/repos/${REPO}/releases?per_page=8`)
    .then((r) => (r.ok ? r.json() : []))
    .then((list) => {
      releases = list.filter((r) => !r.draft && !r.prerelease);
      const ipa = releases.flatMap((r) => r.assets || []).find((x) => x.name === 'Larpify.ipa');
      if (ipa) ipaLink.href = ipa.browser_download_url;
      renderReleases();
    })
    .catch(() => {});

  $('#copySource').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(SOURCE); toast(t('Skopiowano adres źródła', 'Source address copied')); }
    catch { toast(SOURCE); }
  });

  /* Queue demo, with made-up songs. */
  const songs = {
    Spotify: ['Nocny tramwaj', 'Szklane miasto'], YouTube: ['Koncert na dachu', 'Lo-fi do nauki'],
    SoundCloud: ['Północ (VIP edit)', 'Demo z piwnicy'], Bandcamp: ['Puste taśmy', 'Mgła, strona B'],
    FLAC: ['Winyl taty', 'Próba zespołu'],
  };
  let queue = [['Nocny tramwaj', 'Spotify'], ['Demo z piwnicy', 'SoundCloud']];
  const color = (src) => $(`[data-src="${src}"]`).style.getPropertyValue('--c');
  function renderQueue() {
    const items = queue.map(([title, src], i) => {
      const li = make('li');
      li.style.setProperty('--c', color(src));
      li.append(make('span', { textContent: `${i + 1}. ${title}` }), make('i', { textContent: src === 'FLAC' ? t('Plik FLAC', 'FLAC file') : src }));
      return li;
    });
    if (!items.length) items.push(make('li', { className: 'empty', textContent: t('Kolejka jest pusta. Kliknij źródło.', 'The queue is empty. Click a source.') }));
    $('#queue').replaceChildren(...items);
  }
  $$('[data-src]').forEach((btn) => btn.addEventListener('click', () => {
    const src = btn.dataset.src;
    queue.push([songs[src][queue.filter((q) => q[1] === src).length % songs[src].length], src]);
    if (queue.length > 6) queue.shift();
    renderQueue();
  }));
  $('#clearQueue').addEventListener('click', () => { queue = []; renderQueue(); });

  /* Screens. */
  const video = $('#video');
  const shot = $('#shot');
  $$('#tabs button').forEach((tab) => tab.addEventListener('click', () => {
    $$('#tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b === tab)));
    const isVideo = tab.dataset.img === 'video';
    video.hidden = !isVideo;
    shot.hidden = isVideo;
    if (!isVideo) { video.pause(); shot.src = `media/${tab.dataset.img}.jpg`; shot.alt = tab.textContent; }
  }));

  /* The 23 app themes: name, accent, background, surface, text. */
  const themes = [
    ['Larpify', '#b5ff65', '#07080a', '#14171b', '#f3f5f0'], ['OLED Black', '#b5ff65', '#000000', '#0c0c0c', '#ffffff'],
    ['Liquid Glass', '#b39dff', '#0b0c12', '#181922', '#ffffff'], ['Cosmos', '#a98bff', '#04030c', '#0f0d21', '#eeeaff'],
    ['Velvet', '#f0628a', '#16151f', '#1e1c2a', '#efeaf6'], ['Nord', '#88c0d0', '#242933', '#2e3440', '#eceff4'],
    ['Comfy', '#7aa2ff', '#0f1422', '#151c2e', '#e8edfb'], ['Emerald', '#2ee37a', '#050706', '#0f1311', '#f1f7f3'],
    ['Bloom', '#d7b4ff', '#121016', '#1a171f', '#f4eefb'], ['Crimson OLED', '#ff3355', '#000000', '#0c0c0f', '#f7f3f4'],
    ['Amber Sunset', '#ff9e43', '#110c09', '#19120d', '#fbf3ec'], ['Cyberpunk', '#00f0ff', '#050712', '#0d142a', '#ebfaff'],
    ['Sakura', '#ff8fb8', '#130f12', '#1b1519', '#fcf2f6'], ['Fluent', '#00befd', '#202020', '#272727', '#ffffff'],
    ['Bloom Neon', '#00ffa1', '#121316', '#16161d', '#ffffff'], ['Lucid', '#8ab4f8', '#08090c', '#14161d', '#f3f4f8'],
    ['Midnight Dark', '#35afea', '#000000', '#121212', '#ffffff'], ['Neko', '#b693ce', '#120f16', '#1a1620', '#f3eef8'],
    ['Dracula', '#bd93f9', '#21222c', '#282a36', '#f8f8f2'], ['Blossom', '#8da0c4', '#1a1d21', '#1e2226', '#ffffff'],
    ['Catppuccin', '#89b4fa', '#11111b', '#1e1e2e', '#cdd6f4'], ['Rosé Pine', '#ebbcba', '#191724', '#1f1d2e', '#e0def4'],
    ['Everforest', '#a7c080', '#232a2e', '#272e33', '#d3c6aa'],
  ];
  function applyTheme(name) {
    const theme = themes.find((x) => x[0] === name) || themes[0];
    const root = document.documentElement.style;
    ['--accent', '--bg', '--surface', '--fg'].forEach((v, i) => root.setProperty(v, theme[i + 1]));
    $('meta[name="theme-color"]').content = theme[2];
    $$('#swatches button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.theme === theme[0])));
    window.larpifyAccent = theme[1];
    dispatchEvent(new CustomEvent('larpify:accent', { detail: theme[1] }));
    store.set('lp.theme', theme[0]);
  }
  $('#swatches').replaceChildren(...themes.map(([name, accent, bg]) => {
    const b = make('button', { type: 'button' });
    b.dataset.theme = name;
    b.style.setProperty('--sa', accent);
    b.style.setProperty('--sb', bg);
    b.append(make('i'), name);
    b.addEventListener('click', () => applyTheme(name));
    return b;
  }));

  /* Ctrl+K. */
  const palette = $('#palette');
  const input = $('#paletteInput');
  const list = $('#paletteList');
  let hits = [];
  let sel = 0;
  const go = (id) => () => $(id).scrollIntoView();
  const commands = () => [
    [t('Pobierz aplikację', 'Download the app'), go('#download')], [t('Zobacz demo', 'Watch the demo'), go('#demo')],
    [t('Źródła muzyki', 'Music sources'), go('#sources')], [t('Funkcje', 'Features'), go('#features')],
    [t('Nowości', 'Changelog'), go('#new')], [t('Puść / zatrzymaj beat', 'Play / stop the beat'), () => $('#beat').click()],
    [t('Zmień język', 'Switch language'), () => $('#lang').click()],
    ...themes.map(([n]) => [`${t('Motyw', 'Theme')}: ${n}`, () => applyTheme(n)]),
  ];
  const runHit = (run) => { palette.close(); run(); };
  function renderPalette() {
    const q = input.value.trim().toLowerCase();
    hits = commands().filter(([n]) => n.toLowerCase().includes(q));
    sel = Math.min(sel, Math.max(0, hits.length - 1));
    list.replaceChildren(...hits.map(([name, run], i) => {
      const li = make('li', { textContent: name, className: i === sel ? 'on' : '' });
      li.addEventListener('click', () => runHit(run));
      return li;
    }));
    list.children[sel]?.scrollIntoView({ block: 'nearest' });
  }
  function openPalette() {
    if (palette.open) return palette.close();
    input.value = '';
    sel = 0;
    palette.showModal();
    renderPalette();
  }
  $('#paletteBtn').addEventListener('click', openPalette);
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openPalette(); }
  });
  input.addEventListener('input', () => { sel = 0; renderPalette(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);
      renderPalette();
    }
    if (e.key === 'Enter' && hits[sel]) { e.preventDefault(); runHit(hits[sel][1]); }
  });
  palette.addEventListener('click', (e) => { if (e.target === palette) palette.close(); });

  /* A small drum machine: no audio files, everything is synthesised. */
  let ctx, analyser, master, timer;
  let step = 0;
  let next = 0;
  let playing = false;
  function tone(type, from, to, at, dur, gain) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(to, at + dur);
    g.gain.setValueAtTime(gain, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + dur);
    o.connect(g).connect(master);
    o.start(at);
    o.stop(at + dur);
  }
  function schedule() {
    const bass = [110, 110, 130.8, 98];
    const lead = [440, 523.3, 659.3, 587.3, 523.3, 392, 440, 329.6];
    while (next < ctx.currentTime + 0.12) {
      const s = step % 16;
      const bar = Math.floor(step / 16) % 4;
      if (s % 4 === 0) tone('sine', 140, 42, next, 0.22, 0.9);
      if (s % 4 === 2) tone('square', 8000, 6000, next, 0.04, 0.04);
      if (s % 2 === 0) tone('triangle', bass[bar], bass[bar], next, 0.2, 0.3);
      if ([0, 3, 6, 10, 12].includes(s)) tone('sine', lead[(bar * 2 + s) % 8], lead[(bar * 2 + s) % 8], next, 0.3, 0.14);
      step++;
      next += 60 / 104 / 4;
    }
  }
  function beatLabel() {
    $('#beat').setAttribute('aria-pressed', String(playing));
    $('#beatIcon').textContent = playing ? '❚❚' : '▶';
    $('#beatText').textContent = playing ? t('Zatrzymaj', 'Stop') : t('Puść beat', 'Play a beat');
  }
  async function toggleBeat() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return toast(t('Ta przeglądarka nie obsługuje dźwięku', 'This browser cannot play audio'));
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.4;
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.7;
      master.connect(analyser).connect(ctx.destination);
      window.larpifyAnalyser = analyser;
    }
    playing = !playing;
    clearInterval(timer);
    window.larpifyPlaying = playing;
    beatLabel();
    dispatchEvent(new Event('larpify:beat'));
    if (!playing) return ctx.suspend();
    ctx.resume();
    step = 0;
    next = ctx.currentTime + 0.05;
    timer = setInterval(schedule, 25);
  }
  $('#beat').addEventListener('click', toggleBeat);
  document.addEventListener('visibilitychange', () => { if (document.hidden && playing) toggleBeat(); });

  /* Language: Polish is in the HTML, English in data-en. */
  $$('[data-en]').forEach((el) => (el.dataset.pl = el.textContent));
  function applyLang() {
    document.documentElement.lang = lang;
    $$('[data-en]').forEach((el) => (el.textContent = el.dataset[lang]));
    $('#lang').textContent = lang === 'pl' ? 'EN' : 'PL';
    input.placeholder = t('Szukaj: pobierz, motyw, demo…', 'Search: download, theme, demo…');
    beatLabel();
    renderQueue();
    renderReleases();
  }
  $('#lang').addEventListener('click', () => { lang = lang === 'pl' ? 'en' : 'pl'; store.set('lp.lang', lang); applyLang(); });

  applyTheme(store.get('lp.theme') || 'Larpify');
  applyLang();
})();
