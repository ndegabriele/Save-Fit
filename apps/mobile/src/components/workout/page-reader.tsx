import { useRef, type ComponentType } from 'react';
import { View } from 'react-native';
import { WebView as RNWebView, type WebViewProps } from 'react-native-webview';
import { POST_READER, type StreamMessage } from '@/lib/stream';

// The library types its class as WebView<P = undefined>, and props & undefined is never under strict TS.
const WebView = RNWebView as unknown as ComponentType<WebViewProps>;

/**
 * Loads a post's page in the background only to read what it says about the post (POST_READER in
 * lib/stream): its caption, its coach's picture, a photo post's pictures. Nothing in it plays, it takes
 * no taps, and links inside it never take it anywhere else.
 */
export function PageReader({ url, onMessage }: { url: string; onMessage: (m: StreamMessage) => void }) {
  const loaded = useRef(false);
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: 360, height: 640, opacity: 0.01 }}>
      <WebView
        source={{ uri: url }}
        style={{ flex: 1 }}
        javaScriptEnabled
        domStorageEnabled
        mediaPlaybackRequiresUserAction
        allowsInlineMediaPlayback
        allowsLinkPreview={false}
        setSupportMultipleWindows={false}
        injectedJavaScript={POST_READER}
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
        // Redirects while it first loads, and frames inside it, are fine; nothing else.
        onShouldStartLoadWithRequest={(req) => !loaded.current || req.isTopFrame === false || req.url.startsWith('about:')}
        onError={(e) => onMessage({ type: 'error', message: `The page didn't load: ${e.nativeEvent.description}` })}
        onHttpError={(e) => onMessage({ type: 'error', message: `The page answered ${e.nativeEvent.statusCode}` })}
      />
    </View>
  );
}
