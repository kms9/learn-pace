import { Tabs } from "expo-router";

export const unstable_settings = { initialRouteName: "chat" };

export default function WorkspaceLayout() {
  return (
    <Tabs backBehavior="initialRoute" tabBar={() => null} screenOptions={{ headerShown: false }}>
      <Tabs.Screen name="index" options={{ title: "学习" }} />
      <Tabs.Screen name="chat" options={{ title: "问答" }} />
      <Tabs.Screen name="paths" options={{ title: "精通之路" }} />
      <Tabs.Screen name="me" options={{ title: "我的" }} />
    </Tabs>
  );
}
