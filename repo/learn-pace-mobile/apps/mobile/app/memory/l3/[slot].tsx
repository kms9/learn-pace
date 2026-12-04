import { isMemoryL3Slot } from "@learn-pace/domain";
import { useLocalSearchParams } from "expo-router";
import { Text } from "react-native";
import { MemoryDocWorkbench } from "../../../src/components/memory/MemoryDocWorkbench";
import { Page, styles } from "../../../src/components/Shell";

export default function L3Memory() {
  const { slot, focus } = useLocalSearchParams<{ slot: string; focus?: string }>();
  return isMemoryL3Slot(slot)
    ? <MemoryDocWorkbench key={slot} layer="L3" keyName={slot} focus={focus} />
    : <Page title="长期记忆" secondary><Text style={styles.body}>找不到该长期记忆槽位。</Text></Page>;
}
