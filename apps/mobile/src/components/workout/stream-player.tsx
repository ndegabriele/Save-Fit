import { useEffect, useImperativeHandle, useMemo, useRef, type ComponentType, type Ref } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { WebView as RNWebView, type WebViewProps } from 'react-native-webview';
import { commandScript, GENERIC_DRIVER, tiktokPage, WRAPPER_ORIGIN, youtubePage, type StreamCommand, type StreamMessage, type StreamSource } from '@/lib/stream';

export type StreamPlayerHandle = { send: (c: StreamCommand) => void };

type WebViewRef = { injectJavaScript: (script: string) => void };
// The library types its class as WebView<P = undefined>, and props & undefined is never under strict TS.
const WebView = RNWebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewRef> }>;

/**
 * Plays a post from its own web page on the phone: nothing is downloaded or kept. The page's video
 * answers our commands (play, pause, seek, loop a clip, mute, still) and reports its time, whichever
 * site it comes from (see lib/stream). Links inside the page never take the player away from the post.
 */
export function StreamPlayer({ ref, source, onMessage, style }: { ref?: Ref<StreamPlayerHandle>; source: StreamSource; onMessage: (m: StreamMessage) => void; style?: StyleProp<ViewStyle> }) {
  const web = useRef<WebViewRef>(null);
  const loaded = useRef(false);

  useImperativeHandle(ref, () => ({ send: (c) => web.current?.injectJavaScript(commandScript(c)) }), []);

  const page = useMemo(() => {
    if (source.driver === 'youtube') return { html: youtubePage(source.id), baseUrl: WRAPPER_ORIGIN };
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
      javaScriptEnabled
      domStorageEnabled
      allowsInlineMediaPlayback
      mediaPlaybackRequiresUserAction={false}
      allowsFullscreenVideo={false}
      allowsLinkPreview={false}
      setSupportMultipleWindows={false}
      injectedJavaScript={source.driver === 'generic' ? GENERIC_DRIVER : undefined}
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
        onMessage({ type: 'log', message: `Kept the player on the post (blocked ${req.url.slice(0, 80)})` });
        return false;
      }}
      onOpenWindow={(e) => onMessage({ type: 'log', message: `Blocked a new window (${e.nativeEvent.targetUrl.slice(0, 80)})` })}
      onError={(e) => onMessage({ type: 'error', message: `The page didn't load: ${e.nativeEvent.description}` })}
      onHttpError={(e) => onMessage({ type: 'error', message: `The page answered ${e.nativeEvent.statusCode}` })}
    />
  );
}
