import { isMemorySurface } from "@learn-pace/domain";
import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { MemoryDocWorkbench } from "../../../src/components/memory/MemoryDocWorkbench";
import { Page, styles } from "../../../src/components/Shell";

export default function L2Memory() {
  const { surface, focus } = useLocalSearchParams<{ surface: string; focus?: string }>();
  return isMemorySurface(surface)
    ? <MemoryDocWorkbench key={surface} layer="L2" keyName={surface} focus={focus} />
    : <Page title="分模块摘要" secondary><Text style={styles.body}>找不到该摘要模块。</Text></Page>;
}
