import { useEffect, useImperativeHandle, useMemo, useRef, type ComponentType, type Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { WebView as RNWebView, type WebViewProps } from 'react-native-webview';
import { CAPTURE_HOOK, commandScript, GENERIC_DRIVER, POST_READER, tiktokFrameScript, tiktokPage, WRAPPER_ORIGIN, youtubePage, type StreamCommand, type StreamMessage, type StreamSource } from '@/lib/stream';

/**
 * YouTube's player under a clip of ours asks as Safari on a Mac (as an iPad does by default): YouTube then
 * serves its desktop player, which honours `controls: 0` and keeps no pause button over the clip. Its phone
 * player shows that button, its title bar and logo all the while a muted clip loops.
 */
const DESKTOP_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';

/** A site's own address for the answer "only essential cookies" (Facebook: /cookie/consent/?accept_only_essential=1). */
const ESSENTIAL_ONLY = /^https:\/\/([a-z0-9-]+\.)*facebook\.com\/cookie\/consent\/?\?(.*&)?accept_only_essential=1(&|$)/i;

export type StreamPlayerHandle = { send: (c: StreamCommand) => void };

type WebViewRef = { injectJavaScript: (script: string) => void };
// The library types its class as WebView<P = undefined>, and props & undefined is never under strict TS.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewRef> }>;

/**
 * Plays a post from its own web page on the phone: nothing is downloaded or kept. The page's video
 * answers our commands (play, pause, seek, loop a clip, mute, still) and reports its time, whichever
 * site it comes from (see lib/stream). Links inside the page never take the player away from the post.
 * `read`: also send what the page knows about the post (a carousel's pictures, the coach's picture).
 * `tiktokFrame`: TikTok's player gets our helper inside it (iOS only), so it can play faster than its own
 * controls allow (for stills) and report its time straight from its video; with `read`, the helper also
 * sends the address the video plays from.
 */
export function StreamPlayer({
  ref,
  source,
  onMessage,
  style,
  read = false,
  tiktokFrame = false,
}: {
  ref?: Ref<StreamPlayerHandle>;
  source: StreamSource;
  onMessage: (m: StreamMessage) => void;
  style?: StyleProp<ViewStyle>;
  read?: boolean;
  tiktokFrame?: boolean;
}) {
  const web = useRef<WebViewRef>(null);
  // Our script then runs in TikTok's frame too, and only there does it do anything.
  const inFrames = tiktokFrame && source.driver === 'tiktok';
  const frameScript = useMemo(() => (inFrames ? tiktokFrameScript(read) : undefined), [inFrames, read]);
  const loaded = useRef(false);

  useImperativeHandle(ref, () => ({ send: (c) => web.current?.injectJavaScript(commandScript(c)) }), []);

  const page = useMemo(() => {
    if (source.driver === 'youtube') return { html: youtubePage(source.id, source.bare), baseUrl: WRAPPER_ORIGIN };
    if (source.driver === 'tiktok') return { html: tiktokPage(source.id, source.bare), baseUrl: WRAPPER_ORIGIN };
    return { uri: source.url };
  }, [source]);

  // A new post loads from scratch: its first redirects are allowed again.
  useEffect(() => {
    loaded.current = false;
  }, [page]);

  return (
    <WebView
      ref={web}
      source={page}
      style={[{ flex: 1, backgroundColor: '#000' }, style]}
      originWhitelist={['*']}
      userAgent={source.driver === 'youtube' && source.bare ? DESKTOP_SAFARI : undefined}
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo={false}
      allowsLinkPreview={false}
      setSupportMultipleWindows={false}
      // Only posts (/p/…) can be carousels: a reel's page, which plays as proven, is left exactly as it was.
      injectedJavaScriptBeforeContentLoaded={read && source.platform === 'instagram' && /instagram\.com\/p\//.test(source.url) ? CAPTURE_HOOK : undefined}
      injectedJavaScript={source.driver === 'generic' ? (read ? `${GENERIC_DRIVER}\n${POST_READER}` : GENERIC_DRIVER) : frameScript}
      injectedJavaScriptForMainFrameOnly={!inFrames}
      onMessage={(e) => {
        try {
          onMessage(JSON.parse(e.nativeEvent.data) as StreamMessage);
        } catch {
          // Not one of ours: pages post their own messages too.
        }
      }}
      onLoadEnd={() => {
        loaded.current = true;
      }}
      onShouldStartLoadWithRequest={(req) => {
        // Redirects while the post first loads, and frames inside it (the official players), are fine.
        if (!loaded.current || req.isTopFrame === false || req.url.startsWith('about:')) return true;
        // Our "only essential cookies" answer on Facebook in Europe goes through its consent address, which
        // then sends the page back to the post: let both through, as when the post first loads.
        if (ESSENTIAL_ONLY.test(req.url)) {
          loaded.current = false;
          onMessage({ type: 'log', message: 'Let the cookie answer through (only essential cookies)' });
          return true;
        }
        onMessage({ type: 'log', message: `Kept the player on the post (blocked ${req.url.slice(0, 80)})` });
        return false;
      }}
      onOpenWindow={(e) => onMessage({ type: 'log', message: `Blocked a new window (${e.nativeEvent.targetUrl.slice(0, 80)})` })}
      onError={(e) => onMessage({ type: 'error', message: `The page didn't load: ${e.nativeEvent.description}` })}
      onHttpError={(e) => onMessage({ type: 'error', message: `The page answered ${e.nativeEvent.statusCode}` })}
    />
  );
}
