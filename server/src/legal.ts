import type { Hono } from 'hono';

/**
 * The privacy policy and support page the App Store listing links to (App Store Connect asks for a
 * privacy policy URL and a support URL). Served by this server so they exist before a website does.
 *
 * Keep this text true to what the app and server actually do. When a data flow changes (a new
 * service, a new kind of data, a longer retention), change this page in the same pull request.
 * SUPPORT_EMAIL (a Fly secret or env) is the contact address shown on both pages.
 */

const APP = 'wodstash';
const UPDATED = '18 December 2026';
const email = () => process.env.SUPPORT_EMAIL?.trim() || '';

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

function contact(): string {
  const e = email();
  return e ? `<a href="mailto:${esc(e)}">${esc(e)}</a>` : 'the support address on our App Store page';
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · ${APP}</title>
<style>
  :root { color-scheme: light dark; --fg: #121316; --muted: #5d6068; --bg: #f6f6f8; --accent: #6f8f00; }
  @media (prefers-color-scheme: dark) { :root { --fg: #f1f2f4; --muted: #a3a6ad; --bg: #0e0f12; --accent: #d4fb22; } }
  body { margin: 0; background: var(--bg); color: var(--fg); font: 17px/1.55 -apple-system, BlinkMacSystemFont, "Inter", system-ui, sans-serif; }
  main { max-width: 680px; margin: 0 auto; padding: 48px 24px 80px; }
  h1 { font-size: 32px; line-height: 1.15; margin: 0 0 8px; }
  h2 { font-size: 20px; margin: 36px 0 8px; }
  p, li { color: var(--fg); }
  .muted { color: var(--muted); font-size: 15px; }
  a { color: var(--accent); }
  ul { padding-left: 20px; }
</style></head>
<body><main>${body}</main></body></html>`;
}

function privacy(): string {
  return page(
    'Privacy policy',
    `<h1>Privacy policy</h1>
<p class="muted">Last updated ${UPDATED}</p>
<p>${APP} turns workout videos into workouts you can follow. This page says what the app sends to our server, what we keep, who else sees it, and how to delete it. We don't sell your data, we don't show ads, and we don't track you across other apps or websites.</p>

<h2>Your account</h2>
<p>When you first open ${APP}, it makes an anonymous account for you: a random id and a sign-in code kept on your phone. It holds your plan, how many workouts you've saved this period and any extra workouts you've bought. It doesn't hold your name or contact details.</p>
<p>If you choose <b>Sign in with Apple</b>, we also keep the id Apple gives us for ${APP}, and the email address and name Apple shares (you can tell Apple to hide your email). This lets your plan follow you to a new phone, and turns on sync (below).</p>

<h2>Saving a workout from a post</h2>
<p>Before your first import the app asks you to agree to our <a href="/terms">terms of use</a>, which explain how AI reads your workouts, and sends nothing to our server or to an AI model until you do.</p>
<p>When you save a workout from Instagram, TikTok, YouTube or Facebook, your phone plays the post and sends our server the post's link, its caption, title, author handle and length, still pictures taken from it, and any notes you add. Our server sends the caption, notes and pictures to an AI model (Anthropic's Claude${process.env.VIDEO_MODEL ? ', or OpenAI\'s GPT through OpenRouter' : ''}) to write the workout, then deletes the pictures. We keep the link, your notes and the finished workout so you can try again if something fails. Our server never downloads the post's video.</p>

<h2>Saving a workout from your own video</h2>
<p>When you film a workout or pick a video from your library, it's uploaded to our server and kept there so the workout can play it back. Our server turns what's said in it into text with a speech model that runs on our own server, and sends that text and still pictures from the video to Anthropic's Claude AI to write the workout. Your video is never shared with anyone and is deleted when you delete your account.</p>

<h2>Help improve imports (off unless you turn it on)</h2>
<p>If you turn on <b>Help improve imports</b> in Settings, we keep an anonymous copy of posts you save (the cleaned-up link, caption, still pictures and the workout written for it) and of changes you make to those workouts, to train our own smaller AI model. These copies have no account, device or IP address attached, only the day they were made, and never include your own videos or your notes. Turn it off at any time; copies already made can't be traced back to you, so we can't single them out.</p>

<h2>What stays on your phone, and sync</h2>
<p>Without signing in, your library, workout history, favourites, calendar and settings are stored on your phone only, not on our server.</p>
<p>When you sign in with Apple, your library (your workouts with your edits and favourites, the cover and still pictures your phone kept for them), your calendar and your workout history are also stored with your account on our server, so they show on every phone and iPad you sign in on. Only your account can read them; they are never shared and never used to train our model. Your settings stay on each device. Signing out stops syncing and leaves the workouts on that phone; deleting your account deletes the synced copy from our server.</p>
<p>If you turn on <b>Save to Apple Health</b>, finished workouts (type, start time and length) are written to Apple Health on your phone; ${APP} reads nothing from Health and never sends Health data anywhere. Voice commands use Apple's speech recognition, which works on your phone where possible; Apple may process speech under its own privacy policy.</p>

<h2>Purchases</h2>
<p>Subscriptions and workout packs are paid through Apple (or Google Play on Android); we never see your card. We use RevenueCat to confirm purchases: it receives your anonymous account id and your purchase history in ${APP}, and tells our server which plan you have.</p>

<h2>Who processes your data</h2>
<ul>
  <li><b>Fly.io</b> hosts our server in Frankfurt, Germany.</li>
  <li><b>Anthropic</b> (Claude) reads posts and videos to write workouts. Under Anthropic's commercial terms, what we send isn't used to train their models.</li>
${process.env.VIDEO_MODEL ? `  <li><b>OpenAI</b>, through <b>OpenRouter</b>, also reads the caption, notes and still pictures of saved posts to write workouts (never your own videos, which only go to Claude). Neither uses what we send to train their models.</li>\n` : ''}  <li><b>RevenueCat</b> confirms purchases.</li>
  <li><b>Apple</b> provides Sign in with Apple, payments and, if you use them, Apple Health and speech recognition.</li>
</ul>
<p>Our server keeps short logs (errors and the cost of each import) for a limited time to keep the service running. Network addresses are used for rate limits in memory and aren't stored with your data.</p>

<h2>Deleting your data</h2>
<p>Open <b>Settings → Profile → Delete account</b>. This deletes your account, your saved imports, your synced library and any videos you uploaded from our server, right away. Deleting the app alone doesn't delete your account. Deleting your account doesn't cancel a subscription: cancel it in your App Store or Google Play subscriptions.</p>
<p>You can also ask us to see, correct or delete your data by writing to ${contact()}. If you're in the EU or UK, you can complain to your data protection authority.</p>

<h2>Children</h2>
<p>${APP} isn't meant for children under 13 (16 in some countries), and we don't knowingly collect their data.</p>

<h2>Changes</h2>
<p>If we change how we use your data, we'll update this page and the date at the top, and tell you in the app when the change matters.</p>`,
  );
}

function terms(): string {
  return page(
    'Terms of use',
    `<h1>Terms of use</h1>
<p class="muted">Last updated ${UPDATED}</p>
<p>These terms apply when you use ${APP}. By saving a workout you agree to them.</p>

<h2>How ${APP} uses AI</h2>
<p>${APP} uses AI to turn the posts and videos you save into workouts. To do that, the app sends our server the post's link, caption, title, author handle, still pictures from it and any notes you add. Your own videos are uploaded and kept so the workout can play them back.</p>
<p>Our server sends this to an AI model that writes the workout: Anthropic's Claude${process.env.VIDEO_MODEL ? ", or OpenAI's GPT through OpenRouter. Your own videos only ever go to Claude" : ''}. These providers don't use what we send to train their models. The <a href="/privacy">privacy policy</a> says what we keep and how to delete it.</p>

<h2>AI can make mistakes</h2>
<p>Workouts written by AI can get exercise names, reps, sets, rounds or timings wrong. Check a workout before you follow it and change anything that looks off. ${APP} isn't medical advice: train within your limits and talk to a professional if you're unsure whether an exercise is right for you.</p>

<h2>Your own use</h2>
<p>${APP} is a personal tool for building workouts you follow yourself. The original post, its author and a link back to it are always shown. You can't share, download or redistribute other people's videos through ${APP}. Only save posts you're allowed to view, and respect their authors' rights.</p>

<h2>Plans and purchases</h2>
<p>Subscriptions and workout packs are sold through the App Store (or Google Play) and are also covered by <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Apple's standard licence agreement</a>. Subscriptions renew automatically until you cancel them in your store settings. A failed import never uses up one of your workouts.</p>

<h2>Changes and contact</h2>
<p>If these terms change in a way that matters, we'll update this page and tell you in the app. Questions: ${contact()}.</p>`,
  );
}

function support(): string {
  return page(
    'Support',
    `<h1>${APP} support</h1>
<p>Questions, a workout that didn't come out right, or a purchase problem: write to ${contact()} and we'll get back to you.</p>
<h2>Common questions</h2>
<p><b>A post didn't turn into a workout.</b> Check the post is public and is a workout, then tap Try again on its card. A failed import never uses up one of your workouts.</p>
<p><b>Restoring a purchase.</b> Open Settings → Plan and tap Restore purchases, signed in with the same Apple ID you bought with.</p>
<p><b>Cancelling a subscription.</b> Open your iPhone's Settings → your name → Subscriptions → ${APP}.</p>
<p><b>Deleting your account.</b> Settings → Profile → Delete account. See the <a href="/privacy">privacy policy</a> for what it deletes.</p>`,
  );
}

export function mountLegalPages(app: Hono) {
  const html = (body: string) => new Response(body, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
  app.get('/privacy', () => html(privacy()));
  app.get('/support', () => html(support()));
  app.get('/terms', () => html(terms()));
}
