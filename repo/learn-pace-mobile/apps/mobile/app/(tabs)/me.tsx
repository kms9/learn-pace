import { useRouter } from "expo-router";
import { StyleSheet, View } from "react-native";
import { FeatureRow, PageIntro, SectionTitle } from "../../src/components/FeaturePage";
import { Page } from "../../src/components/Shell";
import { useApp } from "../../src/context/AppContext";
import { colors, radius, spacing } from "../../src/theme";

export default function Settings() {
  const { snapshot } = useApp();
  const router = useRouter();
  return <Page title="我的">
    <PageIntro title="设置" description="管理这台设备上的模型、学习偏好与数据。" />
    <View style={styles.group}>
      <SectionTitle title="模型与服务" />
      <View style={styles.rows}>
        <FeatureRow title="模型服务" description={snapshot.model.configured ? "DeepSeek Flash · 已配置" : "DeepSeek Flash · 尚未配置"}
          onPress={() => router.push("/settings/model")} />
      </View>
    </View>
    <View style={styles.group}>
      <SectionTitle title="学习与对话" />
      <View style={styles.rows}>
        <FeatureRow title="助手名称" description={snapshot.assistantName} onPress={() => router.push("/settings/assistant-name")} />
        <FeatureRow title="复习提醒" description="提醒时间与系统通知权限" onPress={() => router.push("/settings/reminders")} />
      </View>
    </View>
    <View style={styles.group}>
      <SectionTitle title="功能与集成" />
      <View style={styles.rows}>
        <FeatureRow title="学习偏好" description="讲解语言、详略和示例" onPress={() => router.push("/settings/preferences")} />
        <FeatureRow title="记忆设置" description="整理预算、分块与引用规则" onPress={() => router.push("/settings/memory")} />
        <FeatureRow title="技能管理" description="安装、启用与场景绑定" onPress={() => router.push("/settings/skills")} />
        <FeatureRow title="知识库" description="浏览已授权的 ima 知识库和连接" onPress={() => router.push("/settings/knowledge")} />
      </View>
    </View>
    <View style={styles.group}>
      <SectionTitle title="本机数据" />
      <View style={styles.rows}>
        <FeatureRow title="数据备份与恢复" description="导出本地数据或预览备份文件" onPress={() => router.push("/settings/backup")} />
      </View>
    </View>
  </Page>;
}

const styles = StyleSheet.create({
  group: { gap: spacing.sm },
  rows: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, overflow: "hidden" },
});
