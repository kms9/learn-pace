import { BackupCard } from "../../src/components/BackupCard";
import { Page } from "../../src/components/Shell";

export default function BackupSettings() {
  return <Page title="数据备份与恢复" secondary hidePageTitle><BackupCard /></Page>;
}
