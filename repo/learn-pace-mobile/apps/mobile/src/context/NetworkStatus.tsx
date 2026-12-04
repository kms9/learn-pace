import { WebView } from "@expo/dom-webview";
import { useState } from "react";
import { View } from "react-native";

// Expo 已内置的本地 WebView 转发系统网络事件，无需轮询网关。
const source = { uri: "data:text/html;charset=utf-8,%3C!doctype%20html%3E" };
const subscribe = `(() => {
  const report = () => window.ReactNativeWebView.postMessage(navigator.onLine ? "online" : "offline");
  window.addEventListener("online", report);
  window.addEventListener("offline", report);
  window.addEventListener("pageshow", report);
  report();
})(); true;`;
export function NetworkStatus({ change }: { change: (online: boolean) => void }) {
  const [revision, setRevision] = useState(0);
  const restart = () => { change(false); setRevision(value => value + 1); };
  return <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden
    style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}>
    <WebView key={revision} source={source} injectedJavaScript={subscribe} onRenderProcessGone={restart}
      onContentProcessDidTerminate={restart} onMessage={event => change(event.nativeEvent.data === "online")} />
  </View>;
}
