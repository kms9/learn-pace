import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaView } from "react-native-safe-area-context";
import { WorkspaceHeader } from "../src/components/WorkspaceHeader";
import { AppProvider } from "../src/context/AppContext";
import { WorkspaceDrawerProvider } from "../src/context/WorkspaceDrawer";
import { colors } from "../src/theme";

export default function RootLayout() {
  return (
    <AppProvider>
      <WorkspaceDrawerProvider>
      <StatusBar style="dark" />
      <Stack screenOptions={{
        header: ({ back, navigation, options, route }) => (
          <SafeAreaView edges={["top", "left", "right"]} style={{ backgroundColor: colors.surface }}>
            <WorkspaceHeader title={options.title ?? route.name} back={back ? () => navigation.goBack() : undefined}>
              {options.headerRight?.({ tintColor: colors.text, canGoBack: Boolean(back) })}
            </WorkspaceHeader>
          </SafeAreaView>
        ),
        contentStyle: { backgroundColor: colors.background },
      }}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="mastery/new" options={{ title: "新建精通之路" }} />
        <Stack.Screen name="mastery/[pathId]/index" options={{ title: "精通之路" }} />
        <Stack.Screen name="mastery/[pathId]/session/[sessionId]" options={{ title: "精通会话" }} />
        <Stack.Screen name="chat/thread/[threadId]" options={{ title: "助教追问" }} />
        <Stack.Screen name="learning/mistakes" options={{ title: "错题回看" }} />
        <Stack.Screen name="learning/cards" options={{ title: "知识卡" }} />
        <Stack.Screen name="memory/index" options={{ title: "记忆" }} />
        <Stack.Screen name="memory/l1" options={{ title: "工作区镜像" }} />
        <Stack.Screen name="memory/l2/[surface]" options={{ title: "分模块摘要" }} />
        <Stack.Screen name="memory/l3/[slot]" options={{ title: "长期记忆" }} />
        <Stack.Screen name="memory/graph" options={{ title: "记忆图谱" }} />
        <Stack.Screen name="settings/model" options={{ title: "模型服务" }} />
        <Stack.Screen name="settings/assistant-name" options={{ title: "助手名称" }} />
        <Stack.Screen name="settings/reminders" options={{ title: "复习提醒" }} />
        <Stack.Screen name="settings/preferences" options={{ title: "学习偏好" }} />
        <Stack.Screen name="settings/memory" options={{ title: "记忆设置" }} />
        <Stack.Screen name="settings/backup" options={{ title: "数据备份与恢复" }} />
        <Stack.Screen name="settings/skills/index" options={{ title: "技能管理" }} />
        <Stack.Screen name="settings/skills/import" options={{ title: "导入技能" }} />
        <Stack.Screen name="settings/skills/market" options={{ title: "技能市场" }} />
        <Stack.Screen name="settings/skills/[skillId]" options={{ title: "技能详情" }} />
        <Stack.Screen name="settings/knowledge/index" options={{ title: "知识库" }} />
        <Stack.Screen name="settings/knowledge/ima" options={{ title: "ima 连接" }} />
        <Stack.Screen name="settings/knowledge/[bindingId]" options={{ title: "知识库目录" }} />
        <Stack.Screen name="review-reminder" options={{ headerShown: false }} />
        <Stack.Protected guard={__DEV__}>
          <Stack.Screen name="dev/m1-workbench" options={{ title: "M1 验证工作台" }} />
          <Stack.Screen name="dev/s7-tutor-loop" options={{ title: "S7 导师循环验证" }} />
        </Stack.Protected>
      </Stack>
      </WorkspaceDrawerProvider>
    </AppProvider>
  );
}
