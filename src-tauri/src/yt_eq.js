// The equalizer for YouTube. The player is a page from another site, so the app cannot reach
// its sound from outside: this is added to every frame and acts only inside that player.
// The app's side is src/lib/youtubeEq.ts.
(() => {
  if (window === window.top) return;
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname) || !location.pathname.startsWith('/embed')) return;

  const BANDS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
  const APP = /^(tauri:\/\/localhost|https?:\/\/tauri\.localhost|http:\/\/(localhost|127\.0\.0\.1):\d+)$/;

  let wanted = { on: false, gains: [] };
  let context = null;
  let filters = [];
  let analyser = null;
  const connected = new WeakSet();

  const apply = () => filters.forEach((filter, i) => { filter.gain.value = wanted.on ? Number(wanted.gains[i]) || 0 : 0; });

  // The same chain as the one for the app's own audio (src/lib/audioFx.ts).
  function build() {
    context = new AudioContext();
    analyser = context.createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0.75;
    analyser.connect(context.destination);
    filters = BANDS.map((frequency, i) => {
      const filter = context.createBiquadFilter();
      filter.type = i === 0 ? 'lowshelf' : i === BANDS.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = 1.2;
      return filter;
    });
    filters.forEach((filter, i) => filter.connect(filters[i + 1] || analyser));
  }

  async function connect(video) {
    // Only media the player assembles itself: a file from another server would turn silent.
    if (!wanted.on || connected.has(video) || !video.currentSrc.startsWith('blob:')) return;
    if (!context) build();
    if (context.state !== 'running') await context.resume().catch(() => {});
    // Tied to a sleeping context the song would be silent, so it is left alone until it wakes.
    if (context.state !== 'running' || connected.has(video)) return;
    try {
      context.createMediaElementSource(video).connect(filters[0]);
      connected.add(video);
      apply();
    } catch {
      // Without the equalizer the song still plays.
    }
  }

  const connectAll = () => document.querySelectorAll('video').forEach((video) => void connect(video));

  document.addEventListener('playing', (event) => {
    if (!(event.target instanceof HTMLVideoElement)) return;
    if (context && context.state !== 'running') void context.resume();
    void connect(event.target);
  }, true);

  window.addEventListener('message', (event) => {
    if (event.source !== window.parent || !APP.test(event.origin) || !event.data) return;
    if (event.data.larpifyEq) {
      wanted = event.data.larpifyEq;
      apply();
      connectAll();
    } else if (event.data.larpifyEqPull && analyser) {
      const bins = new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(bins);
      window.parent.postMessage({ larpifyEqSpectrum: bins, sampleRate: context.sampleRate }, event.origin);
    }
  });

  // Nothing secret in it, and the app's address differs between systems.
  window.parent.postMessage({ larpifyEqHello: true }, '*');
})();
