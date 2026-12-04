import { ReviewReminderCard } from "../../src/components/ReviewReminderCard";
import { Page } from "../../src/components/Shell";

export default function ReminderSettings() {
  return <Page title="复习提醒" secondary hidePageTitle keyboard><ReviewReminderCard /></Page>;
}
