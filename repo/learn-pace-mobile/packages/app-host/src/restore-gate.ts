export class RestoreGateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestoreGateError";
  }
}

export class RestoreGate {
  private pendingRestore?: Promise<void>;
  private activeWrites = 0;
  private restoreVersion = 0;
  private readonly pathWrites = new Map<string, number>();
  private readonly pathReaders = new Map<string, number>();

  get revision(): number { return this.restoreVersion; }

  private assertWritable(): void {
    if (this.pendingRestore) throw new RestoreGateError("正在恢复备份，请等待恢复完成。");
  }

  async write<T>(work: () => Promise<T>): Promise<T> {
    this.assertWritable();
    this.activeWrites++;
    try {
      return await work();
    } finally {
      this.activeWrites--;
    }
  }

  async writeAtRevision<T>(revision: number, work: () => Promise<T>): Promise<T> {
    if (this.restoreVersion !== revision) throw new RestoreGateError("备份已恢复，请重新打开记忆工作台。");
    return this.write(work);
  }

  async restore<T>(work: () => Promise<T>, afterCommit?: () => void): Promise<T> {
    this.assertWritable();
    if (this.activeWrites) throw new RestoreGateError("请等待进行中的会话或保存操作结束，再恢复备份。");
    let release!: () => void;
    this.pendingRestore = new Promise<void>((resolve) => { release = resolve; });
    try {
      const result = await work();
      this.restoreVersion++;
      afterCommit?.();
      return result;
    } finally {
      this.pendingRestore = undefined;
      release();
    }
  }

  async writeAfterRestore<T>(work: () => Promise<T>): Promise<T> {
    while (this.pendingRestore) await this.pendingRestore;
    return this.write(work);
  }

  async writeLearningPath<T>(pathId: string, work: () => Promise<T>): Promise<T> {
    if (this.pathReaders.has(pathId)) throw new RestoreGateError("正在发送此主题的学习引用，请稍后再修改。");
    this.pathWrites.set(pathId, (this.pathWrites.get(pathId) ?? 0) + 1);
    try {
      return await work();
    } finally {
      this.releasePath(this.pathWrites, pathId);
    }
  }

  protectLearningSource(pathId: string): () => void {
    if (this.pathWrites.has(pathId)) throw new RestoreGateError("原学习记录正在更新，请稍后重试。");
    this.pathReaders.set(pathId, (this.pathReaders.get(pathId) ?? 0) + 1);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.releasePath(this.pathReaders, pathId);
    };
  }

  private releasePath(counts: Map<string, number>, pathId: string) {
    const remaining = (counts.get(pathId) ?? 1) - 1;
    if (remaining) counts.set(pathId, remaining);
    else counts.delete(pathId);
  }
}

const gates = new WeakMap<object, RestoreGate>();

export function restoreGateFor(store: object): RestoreGate {
  const existing = gates.get(store);
  if (existing) return existing;
  const gate = new RestoreGate();
  gates.set(store, gate);
  return gate;
}
