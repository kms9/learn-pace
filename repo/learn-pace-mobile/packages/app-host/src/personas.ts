import { systemClock, type AppStore, type Clock, type StoredMessage, type StoredPersona } from "@learn-pace/infra";
import { restoreGateFor } from "./restore-gate.js";

export type PersonaFields = Pick<StoredPersona, "name" | "summary" | "instructions">;
export type ResponsePersona = PersonaFields & { persona_id: string; builtin: boolean };

const bundled: readonly ResponsePersona[] = [
  { persona_id: "builtin:teacher", builtin: true, name: "导师", summary: "有针对性地提问，分步引导并检查理解。",
    instructions: "先了解学习者已有基础，用少量有针对性的问题和分步说明引导推理，并适时检查理解。" },
  { persona_id: "builtin:peer", builtin: true, name: "同伴", summary: "共同推理，讨论不同思路。",
    instructions: "像学习同伴一样并肩思考，解释你们正在检验的思路，提出有帮助的异议或另一个可行方案。" },
  { persona_id: "builtin:research-assistant", builtin: true, name: "研究助理", summary: "关注证据、可核实引用和方法局限。",
    instructions: "把结论和证据区分开，说明方法与局限。仅引用实际可核实的来源；缺少可核实来源时明说，切勿编造引用。" },
];

export class PersonaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PersonaError";
  }
}

export function validPersonaFields({ name, summary, instructions }: Record<string, unknown>): boolean {
  return typeof name === "string" && !!name.trim() && [...name].length <= 40 &&
    typeof summary === "string" && [...summary].length <= 120 &&
    typeof instructions === "string" && !!instructions.trim() && [...instructions].length <= 4_000;
}

export function isCustomPersonaId(id: unknown): id is string {
  return typeof id === "string" && /^custom:[a-zA-Z0-9_-]{1,80}$/u.test(id);
}

export async function resolvePersona(store: AppStore, id: string | null | undefined) {
  if (!id) return { persona: null, missingOriginal: false };
  const preset = bundled.find(({ persona_id }) => persona_id === id);
  if (preset) return { persona: { ...preset }, missingOriginal: false };
  const stored = isCustomPersonaId(id) ? await store.getPersona(id) : null;
  return { persona: stored ? { ...stored, builtin: false } : null, missingOriginal: !stored };
}

export async function resolveTurnPersona(store: AppStore, user: StoredMessage) {
  const id = user.metadata?.persona_id;
  return resolvePersona(store, typeof id === "string" ? id : null);
}

export async function requirePersona(store: AppStore, id: string | null | undefined): Promise<string | null> {
  const { persona, missingOriginal } = await resolvePersona(store, id);
  if (missingOriginal) throw new PersonaError("原回答风格已不可用，请重新选择。");
  return persona?.persona_id ?? null;
}

export class PersonaService {
  constructor(private readonly store: AppStore, private readonly makeId: () => string,
    private readonly clock: Clock = systemClock) {}

  async list(): Promise<ResponsePersona[]> {
    const custom = await this.store.listPersonas();
    return [...bundled.map((persona) => ({ ...persona })), ...custom.map((row) => ({ ...row, builtin: false }))];
  }

  async save(fields: PersonaFields, id?: string): Promise<StoredPersona> {
    if (!validPersonaFields(fields)) throw new PersonaError("名称须为 1–40 字，简述最多 120 字，正文须为 1–4,000 字。");
    return restoreGateFor(this.store).write(() => this.store.runInTransaction(async (tx) => {
      const existing = id !== undefined && isCustomPersonaId(id) ? await tx.getPersona(id) : null;
      if (id !== undefined && !existing) throw new PersonaError("只能编辑库中已有的自定义风格。");
      const now = this.clock.nowSeconds();
      const saved = { persona_id: existing?.persona_id ?? `custom:${this.makeId()}`, name: fields.name.trim(),
        summary: fields.summary.trim(), instructions: fields.instructions.trim(),
        created_at: existing?.created_at ?? now, updated_at: now };
      if (!isCustomPersonaId(saved.persona_id)) throw new PersonaError("无法创建风格标识，请重试。");
      await tx.savePersona(saved);
      return saved;
    }));
  }

  async delete(id: string): Promise<void> {
    if (!isCustomPersonaId(id)) throw new PersonaError("内置风格可以查看和使用。");
    await restoreGateFor(this.store).write(() => this.store.deletePersona(id));
  }

  async sessionStyle(sessionId: string) {
    const session = await this.store.getSession(sessionId);
    return resolvePersona(this.store, session && (session.kind === "lf01" || session.kind === "mastery") ? session.persona_id : null);
  }

  async select(sessionId: string, id: string | null): Promise<void> {
    await restoreGateFor(this.store).write(() => this.store.runInTransaction(async (tx) => {
      const session = await tx.getSession(sessionId);
      if (!session || (session.kind !== "lf01" && session.kind !== "mastery")) {
        throw new PersonaError("找不到可以更改回答风格的会话。");
      }
      await tx.setSessionPersona(sessionId, await requirePersona(tx, id));
    }));
  }
}
