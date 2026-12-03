/**
 * Streaming a post from its own web page instead of a copy on our server.
 *
 * One in-app web page per post, with a small script that hands its video to our player:
 * - Instagram, Facebook and other sites: the post's page loads as the page itself and GENERIC_DRIVER
 *   finds its <video> element (Android can't add scripts to frames inside a page, so never wrap it).
 * - YouTube and TikTok: our own page holds their official player and drives it with their documented
 *   commands, because their rules require that.
 * Every driver answers the same commands and sends the same messages, so the app sees one player.
 */

export type StreamClip = { start: number; end: number };

export type StreamSource =
  | { platform: 'instagram'; driver: 'generic'; id: string; url: string }
  | { platform: 'tiktok'; driver: 'tiktok'; id: string }
  | { platform: 'youtube'; driver: 'youtube'; id: string }
  | { platform: 'web'; driver: 'generic'; url: string };

export type StreamCommand =
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'seek'; t: number }
  | { type: 'clip'; clip: StreamClip | null; loop: boolean }
  | { type: 'mute'; on: boolean }
  | { type: 'rate'; r: number }
  | { type: 'still' }
  | { type: 'fill'; on: boolean };

export type StreamMessage =
  /** `src`: how the page plays it ('url' = a plain address our own player could also stream, 'blob', 'official'). */
  | { type: 'ready'; d: number; src: 'url' | 'blob' | 'none' | 'official'; url?: string | null; w?: number; h?: number }
  | { type: 'time'; t: number; d: number; paused: boolean }
  | { type: 'event'; name: string; t?: number; d?: number }
  | { type: 'still'; t: number; data: string }
  | { type: 'error'; message: string }
  | { type: 'log'; message: string };

/** Origin our own wrapper pages claim; YouTube's player refuses to load without a referrer. */
export const WRAPPER_ORIGIN = 'https://localhost';

/** The first link in shared text ("Check this out https://…"). */
export function firstLink(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.;!?]+$/, '') : null;
}

/** Which page and driver plays a link. Null when the text holds no link. */
export function streamSource(text: string): StreamSource | null {
  const link = firstLink(text.trim());
  if (!link) return null;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const parts = url.pathname.split('/').filter(Boolean);

  if (host === 'instagram.com' || host.endsWith('.instagram.com')) {
    const at = parts.findIndex((p) => ['p', 'reel', 'reels', 'tv'].includes(p));
    const code = at >= 0 ? parts[at + 1] : undefined;
    if (code && /^[\w-]+$/.test(code)) {
      const kind = parts[at] === 'p' || parts[at] === 'tv' ? 'p' : 'reel';
      return { platform: 'instagram', driver: 'generic', id: code, url: `https://www.instagram.com/${kind}/${code}/embed/` };
    }
  }

  if (host === 'tiktok.com' || host.endsWith('.tiktok.com')) {
    const at = parts.indexOf('video');
    const id = at >= 0 ? parts[at + 1] : parts[0] === 'player' ? parts[2] : undefined;
    if (id && /^\d{8,25}$/.test(id)) return { platform: 'tiktok', driver: 'tiktok', id };
  }

  if (host === 'youtu.be' || host === 'youtube.com' || host === 'music.youtube.com') {
    const id = host === 'youtu.be' ? parts[0] : url.searchParams.get('v') ?? (['shorts', 'embed', 'live', 'v'].includes(parts[0] ?? '') ? parts[1] : undefined);
    if (id && /^[\w-]{11}$/.test(id)) return { platform: 'youtube', driver: 'youtube', id };
  }

  // Anything else (Facebook, short links, other sites): its own page, driven through its <video>.
  return { platform: 'web', driver: 'generic', url: url.toString() };
}

/**
 * Injected into the post's own page (main frame). Finds the page's <video>, keeps it muted and inline,
 * loops the clip, reports the time and takes stills. Plain ES5 on purpose: it runs inside other sites.
 */
export const GENERIC_DRIVER = `(function () {
  if (window.__sf) { return true; }
  var send = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };
  var video = null, clip = null, loop = false, muted = true, fill = false, lastSent = 0, started = Date.now(), warned = false;
  var kindOf = function (v) { var s = v.currentSrc || v.src || ''; return s.indexOf('blob:') === 0 ? 'blob' : (/^https?:/.test(s) ? 'url' : 'none'); };
  var ready = function () {
    if (!video) { return; }
    var k = kindOf(video);
    send({ type: 'ready', d: video.duration || 0, src: k, url: k === 'url' ? (video.currentSrc || video.src) : null, w: video.videoWidth, h: video.videoHeight });
  };
  var styleFill = function () {
    var s = document.getElementById('__sf_fill');
    if (!fill) { if (s) { s.parentNode.removeChild(s); } return; }
    if (!s) { s = document.createElement('style'); s.id = '__sf_fill'; (document.head || document.documentElement).appendChild(s); }
    s.textContent = 'html,body{background:#000!important;overflow:hidden!important}' +
      'video{position:fixed!important;left:0!important;top:0!important;width:100vw!important;height:100vh!important;' +
      'object-fit:cover!important;z-index:2147483647!important;background:#000!important}';
  };
  var attach = function (v) {
    video = v;
    v.muted = muted;
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.setAttribute('webkit-playsinline', '');
    ['loadedmetadata', 'playing', 'pause', 'waiting', 'seeked', 'ended', 'error'].forEach(function (name) {
      v.addEventListener(name, function () {
        send({ type: 'event', name: name, t: v.currentTime, d: v.duration || 0 });
        if (name === 'loadedmetadata') { ready(); }
      });
    });
    send({ type: 'log', message: 'Found the video (' + kindOf(v) + ')' });
    ready();
  };
  var still = function () {
    try {
      var w = video.videoWidth, h = video.videoHeight;
      if (!w || !h) { throw new Error('the video has no picture yet, press play first'); }
      var k = Math.min(1, 360 / w), c = document.createElement('canvas');
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      send({ type: 'still', t: video.currentTime, data: c.toDataURL('image/jpeg', 0.7) });
    } catch (e) {
      send({ type: 'error', message: 'Still from the page failed: ' + ((e && (e.name + ': ' + e.message)) || e) });
      if (e && e.name === 'SecurityError' && kindOf(video) === 'url') { probe(video.currentSrc || video.src); }
    }
  };
  // Whether the video's server lets a page read it across sites (then a crossorigin video could give stills).
  var probe = function (src) {
    try {
      fetch(src, { method: 'HEAD', mode: 'cors', credentials: 'omit' })
        .then(function () { send({ type: 'log', message: 'The video server allows reading across sites: stills can work with a small change' }); })
        .catch(function () { send({ type: 'log', message: 'The video server blocks reading across sites: stills have to come from our own player' }); });
    } catch (e) {}
  };
  window.__sf = {
    cmd: function (c) {
      if (c.type === 'fill') { fill = !!c.on; styleFill(); return; }
      if (c.type === 'mute') { muted = !!c.on; if (video) { video.muted = muted; } return; }
      if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (video && clip) { video.currentTime = clip.start; } return; }
      if (!video) { send({ type: 'error', message: 'No video on the page yet. Tap the video in the page once.' }); return; }
      if (c.type === 'play') {
        var p = video.play();
        if (p && p.catch) { p.catch(function (e) { send({ type: 'error', message: 'The page refused to play: ' + ((e && e.message) || e) }); }); }
      } else if (c.type === 'pause') { video.pause(); }
      else if (c.type === 'seek') { video.currentTime = Math.max(0, c.t); }
      else if (c.type === 'rate') { video.playbackRate = c.r; }
      else if (c.type === 'still') { still(); }
    }
  };
  setInterval(function () {
    var v = document.querySelector('video');
    if (v && v !== video) { attach(v); }
    if (!video) {
      if (!warned && Date.now() - started > 8000) { warned = true; send({ type: 'log', message: 'No video element on the page after 8 s. Tap the video in the page once.' }); }
      return;
    }
    var t = video.currentTime;
    if (clip && loop && !video.paused && (t >= clip.end - 0.03 || t < clip.start - 0.5)) { video.currentTime = clip.start; }
    var now = Date.now();
    if (now - lastSent > 200) { lastSent = now; send({ type: 'time', t: t, d: video.duration || 0, paused: video.paused }); }
  }, 50);
  send({ type: 'log', message: 'Driver running on ' + location.host + location.pathname });
  return true;
})();`;

const PAGE_HEAD = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1">
<style>html,body{margin:0;height:100%;background:#000;overflow:hidden}#p{position:absolute;left:0;top:0;width:100%;height:100%;border:0}</style></head><body>`;

const SEND = `var send = function (m) { try { window.ReactNativeWebView.postMessage(JSON.stringify(m)); } catch (e) {} };`;

/** Our own page holding YouTube's official IFrame player, driven only through its documented API. */
export function youtubePage(id: string): string {
  return `${PAGE_HEAD}<div id="p"></div><script>
${SEND}
var player = null, clip = null, loop = false, last = 0;
window.onYouTubeIframeAPIReady = function () {
  player = new YT.Player('p', {
    videoId: ${JSON.stringify(id)}, width: '100%', height: '100%',
    playerVars: { playsinline: 1, mute: 1, controls: 1, rel: 0, origin: location.origin },
    events: {
      onReady: function () { send({ type: 'ready', d: player.getDuration(), src: 'official' }); },
      onStateChange: function (e) { send({ type: 'event', name: 'state ' + e.data, t: player.getCurrentTime(), d: player.getDuration() }); },
      onError: function (e) { send({ type: 'error', message: 'YouTube error ' + e.data }); }
    }
  });
};
window.__sf = { cmd: function (c) {
  if (!player || !player.playVideo) { send({ type: 'error', message: 'YouTube player not ready yet' }); return; }
  if (c.type === 'play') { player.playVideo(); }
  else if (c.type === 'pause') { player.pauseVideo(); }
  else if (c.type === 'seek') { player.seekTo(c.t, true); }
  else if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (clip) { player.seekTo(clip.start, true); } }
  else if (c.type === 'mute') { if (c.on) { player.mute(); } else { player.unMute(); } }
  else if (c.type === 'rate') { player.setPlaybackRate(c.r); }
  else if (c.type === 'still') { send({ type: 'error', message: 'No stills from the official YouTube player' }); }
} };
setInterval(function () {
  if (!player || !player.getCurrentTime) { return; }
  var t = player.getCurrentTime(), playing = player.getPlayerState() === 1;
  if (clip && loop && playing && (t >= clip.end - 0.05 || t < clip.start - 0.5)) { player.seekTo(clip.start, true); }
  var n = Date.now();
  if (n - last > 200) { last = n; send({ type: 'time', t: t, d: player.getDuration(), paused: !playing }); }
}, 50);
</script><script src="https://www.youtube.com/iframe_api"></script></body></html>`;
}

/** Our own page holding TikTok's official v1 embed player, driven through its postMessage commands. */
export function tiktokPage(id: string): string {
  const params = 'autoplay=1&muted=1&loop=0&controls=1&progress_bar=1&play_button=1&volume_control=1&fullscreen_button=0&timestamp=1&music_info=0&description=0&rel=0&native_context_menu=0&closed_caption=0';
  return `${PAGE_HEAD}<iframe id="p" src="https://www.tiktok.com/player/v1/${id}?${params}" allow="autoplay; encrypted-media; fullscreen"></iframe><script>
${SEND}
var frame = document.getElementById('p'), clip = null, loop = false, t = 0, d = 0, paused = true, last = 0;
var post = function (type, value) { frame.contentWindow.postMessage({ type: type, value: value, 'x-tiktok-player': true }, '*'); };
window.addEventListener('message', function (e) {
  var m = e.data;
  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (x) { return; } }
  if (!m || !m['x-tiktok-player']) { return; }
  if (m.type === 'onCurrentTime') {
    t = (m.value && m.value.currentTime) || 0;
    d = (m.value && m.value.duration) || d;
    if (clip && loop && (t >= clip.end - 0.05 || t < clip.start - 0.5)) { post('seekTo', clip.start); }
    var n = Date.now();
    if (n - last > 200) { last = n; send({ type: 'time', t: t, d: d, paused: paused }); }
    return;
  }
  if (m.type === 'onPlayerReady') { send({ type: 'ready', d: d, src: 'official' }); }
  if (m.type === 'onStateChange') { paused = m.value !== 1; }
  send({ type: 'event', name: m.type + (m.value !== undefined ? ' ' + JSON.stringify(m.value) : ''), t: t, d: d });
});
window.__sf = { cmd: function (c) {
  if (c.type === 'play') { post('play'); }
  else if (c.type === 'pause') { post('pause'); }
  else if (c.type === 'seek') { post('seekTo', c.t); }
  else if (c.type === 'clip') { clip = c.clip; loop = !!c.loop; if (clip) { post('seekTo', clip.start); } }
  else if (c.type === 'mute') { post(c.on ? 'mute' : 'unMute'); }
  else if (c.type === 'still') { send({ type: 'error', message: 'No stills from the official TikTok player' }); }
  else if (c.type === 'rate') { send({ type: 'error', message: 'The TikTok player has no speed control' }); }
} };
</script></body></html>`;
}

/** The command as a line of script for the page (`injectJavaScript` needs a trailing `true`). */
export function commandScript(c: StreamCommand): string {
  return `window.__sf && window.__sf.cmd(${JSON.stringify(c)}); true;`;
}
