import { learnerProfileTextFields, normalizeAccountProfile, parseAccountProfile, type AccountProfileDraft } from "@learn-pace/domain";
import { systemClock, type AppStore, type Clock } from "@learn-pace/infra";
import { restoreGateFor } from "./restore-gate.js";

export const accountProfileKey = "learner_account_profile";
export const accountDraftKey = "learner_account_profile_draft";
const formFields = ["age", ...learnerProfileTextFields] as const;
export class LearnerAccountProfileService {
  constructor(private readonly store: AppStore, private readonly clock: Clock = systemClock) {}

  async read() { return parseAccountProfile(await this.store.readSetting(accountProfileKey)); }

  async form(): Promise<AccountProfileDraft> {
    const raw = await this.store.readSetting(accountDraftKey);
    if (raw) {
      try {
        const draft = JSON.parse(raw);
        if (draft && typeof draft === "object" && !Array.isArray(draft) &&
            Object.keys(draft).every(key => formFields.some(field => field === key) && typeof draft[key] === "string")) return draft;
      } catch { /* 旧草稿不可读时使用生效档案 */ }
    }
    const active = await this.read();
    return Object.fromEntries(formFields.flatMap(key => active?.[key] === undefined ? [] : [[key, String(active[key])]]));
  }

  saveDraft(values: AccountProfileDraft) {
    const draft = Object.fromEntries(formFields.flatMap(key => typeof values[key] === "string" ? [[key, values[key]]] : []));
    return restoreGateFor(this.store).write(() => this.store.writeSetting(accountDraftKey, JSON.stringify(draft)));
  }
  cancelDraft() { return restoreGateFor(this.store).write(() => this.store.deleteSetting(accountDraftKey)); }

  async apply({ age, ...text }: AccountProfileDraft) {
    const value = age?.trim();
    if (value && !/^\d+$/.test(value)) throw new Error("年龄须为 3–120 的整数。");
    const profile = normalizeAccountProfile({ ...text, age: value ? Number(value) : undefined }, this.clock.nowSeconds());
    await restoreGateFor(this.store).write(() => this.store.runInTransaction(async tx => {
      if (profile) await tx.writeSetting(accountProfileKey, JSON.stringify(profile));
      else await tx.deleteSetting(accountProfileKey);
      await tx.deleteSetting(accountDraftKey);
    }));
    return profile;
  }
}
