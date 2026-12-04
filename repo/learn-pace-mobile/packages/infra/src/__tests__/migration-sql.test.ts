import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { createLearningProgress, createPendingQuestion } from "@learn-pace/domain";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryAppStore } from "../index.js";
import { ExpoLearningStore } from "../expo.js";
import { migrateLearningDatabase } from "../migrations.js";
import { testTransactionalStore } from "./store-transactions.js";

let db: DatabaseSync;
let dir: string;

vi.mock("expo-secure-store", () => ({}));
function sqliteConnection(connection: DatabaseSync) {
  return {
    execAsync: async (sql: string) => connection.exec(sql),
    getFirstAsync: async <T>(sql: string, ...params: SQLInputValue[]) => (connection.prepare(sql).get(...params) ?? null) as T | null,
    getAllAsync: async <T>(sql: string, ...params: SQLInputValue[]) => connection.prepare(sql).all(...params) as T[],
    runAsync: async (sql: string, ...params: SQLInputValue[]) => connection.prepare(sql).run(...params),
  };
}

vi.mock("expo-sqlite", () => ({
  openDatabaseAsync: async () => ({
    ...sqliteConnection(db),
    withExclusiveTransactionAsync: async (work: (tx: ReturnType<typeof sqliteConnection>) => Promise<void>) => {
      const txn = new DatabaseSync(join(dir, "learn-pace.db"));
      try {
        txn.exec("BEGIN EXCLUSIVE");
        try {
          await work(sqliteConnection(txn));
          txn.exec("COMMIT");
        } catch (error) {
          txn.exec("ROLLBACK");
          throw error;
        }
      } finally {
        txn.close();
      }
    },
    closeAsync: async () => {},
  }),
}));

function removeMemoryTables(): void {
  db.exec("ALTER TABLE sessions DROP COLUMN compressed_summary; ALTER TABLE sessions DROP COLUMN summary_up_to_msg_id;");
  db.exec(`DROP TABLE memory_docs; DROP TABLE memory_meta; DROP TABLE memory_snapshots;
    DROP TABLE memory_snapshot_changes; DROP TABLE memory_traces;`);
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "learn-pace-migration-"));
  db = new DatabaseSync(join(dir, "learn-pace.db"));
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

testTransactionalStore(() => ExpoLearningStore.open());

it("keeps the SQL version column synchronized with the stored progress JSON", async () => {
  const store = await ExpoLearningStore.open();
  const progress = createLearningProgress({ book_id: "p" });
  await store.saveWithCas(progress, null);
  await store.saveWithCas({ ...progress, version: 1 }, 0);
  expect(db.prepare("SELECT version, json_extract(progress, '$.version') AS json_version FROM learning_progress").get())
    .toEqual({ version: 1, json_version: 1 });
  await store.save({ ...progress, version: 7 });
  expect(db.prepare("SELECT version, json_extract(progress, '$.version') AS json_version FROM learning_progress").get())
    .toEqual({ version: 7, json_version: 7 });
});

it("opens a new WAL database and round-trips the v12 repositories", async () => {
  const store = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  expect(await store.inspect()).toMatchObject({ journalMode: "wal", paths: 0 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all()
    .map((row) => row.name)).toEqual([
    "domain_events", "interactions", "knowledge_cards", "learning_progress", "memory_docs", "memory_meta",
    "memory_snapshot_changes", "memory_snapshots", "memory_traces", "messages", "personas", "provider_connections",
    "session_threads", "sessions", "settings", "skill_bindings", "skill_revisions", "skills", "source_bindings",
  ]);
  const session = {
    session_id: "s", kind: "chat", path_id: null, mode: null, title: "Ratios",
    model_id: null, persona_id: null, compressed_summary: null, summary_up_to_msg_id: null, created_at: 1, updated_at: 1,
  };
  await store.saveSession(session);
  await store.saveSession({ ...session, session_id: "child", kind: "thread", updated_at: 3 });
  const message = {
    message_id: "message", session_id: "s", role: "user", content: "Ratios", status: "completed",
    metadata: { quote: null }, turn_id: null, created_at: 2,
  };
  await store.saveMessage({ ...message, message_id: "z", metadata: null });
  await store.saveMessage(message);
  await store.saveMessage({ ...message, message_id: "child-message", session_id: "child" });
  const thread = {
    thread_id: "child", parent_session_id: "s", source_message_id: "message", selected_text: "Ratios",
    title: "Follow-up", created_at: 3, updated_at: 3,
    selection_start: 0, selection_end: 6, detached_at: null,
  };
  await store.saveThread(thread);

  const reopened = await ExpoLearningStore.open();
  expect(await reopened.getSession("s")).toEqual(session);
  expect((await reopened.listSessions()).map((item) => item.session_id)).toEqual(["child", "s"]);
  expect(await reopened.getMessage("message")).toEqual(message);
  expect(await reopened.listMessages("s")).toEqual([message, { ...message, message_id: "z", metadata: null }]);
  expect(await reopened.getThread("child")).toEqual(thread);
  expect(await reopened.listThreads("s")).toEqual([thread]);
  const detached = { ...thread, detached_at: 4, updated_at: 4 };
  await reopened.updateThread(detached);
  await reopened.deleteMessages(["message", "missing"]);
  expect(await reopened.getThread("child")).toEqual(detached);
  expect(await reopened.listMessages("s")).toHaveLength(1);
  await reopened.deleteThread("child");
  await reopened.updateThread(detached);
  expect(await reopened.listThreads("s")).toEqual([]);
  expect(await reopened.listMessages("child")).toEqual([]);
  expect(await reopened.getSession("child")).toBeNull();
  expect(await reopened.getSession("s")).toEqual(session);
});

it.each([0, 1])("migrates populated v%s data and resumes a partial migration", async (version) => {
  db.exec(`
    PRAGMA user_version = ${version};
    CREATE TABLE learning_progress (path_id TEXT PRIMARY KEY NOT NULL, progress TEXT NOT NULL);
    CREATE TABLE interactions (interaction_id TEXT PRIMARY KEY NOT NULL, path_id TEXT NOT NULL,
      session_id TEXT NOT NULL, turn_id TEXT NOT NULL, status TEXT NOT NULL, question TEXT NOT NULL,
      raw_answer TEXT, submission_id TEXT, updated_at REAL NOT NULL);
    CREATE TABLE settings (name TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
    INSERT INTO settings VALUES ('legacy', 'setting');
  `);
  if (version === 1) db.exec("ALTER TABLE learning_progress ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  const progress = createLearningProgress({ book_id: "old", name: "Saved ratio", updated_at: 123.5 });
  db.prepare("INSERT INTO learning_progress (path_id, progress) VALUES (?, ?)").run("old", JSON.stringify(progress));
  const question = createPendingQuestion({ question_id: "q", knowledge_point_id: "kp", expected_answer: "A" });
  db.prepare("INSERT INTO interactions VALUES ('i', 'old', 's', 't', 'answered', ?, 'B', 'original', 124)")
    .run(JSON.stringify(question));

  const store = await ExpoLearningStore.open();
  expect(await store.get("old")).toEqual(progress);
  expect(await store.readSetting("legacy")).toBe("setting");
  expect(await store.getLatestOpenInteraction()).toMatchObject({
    status: "answered", raw_answer: "B", submission_id: "original", question,
  });
  expect(await store.listPathSummaries()).toEqual([
    { path_id: "old", name: "Saved ratio", status: "active", updated_at: 123.5 },
  ]);
  await store.save(progress, "draft");
  await store.save({ ...progress, name: "Renamed", updated_at: 200 });
  const reopened = await ExpoLearningStore.open();
  expect(await reopened.listPathSummaries()).toEqual([
    { path_id: "old", name: "Renamed", status: "draft", updated_at: 200 },
  ]);
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
});

it.each([false, true])("preserves v2 threads during upgrade to v12 (partial=%s)", async (partial) => {
  db.exec(`
    PRAGMA user_version = 2;
    CREATE TABLE sessions (session_id TEXT NOT NULL PRIMARY KEY);
    CREATE TABLE learning_progress (path_id TEXT PRIMARY KEY NOT NULL, progress TEXT NOT NULL);
    CREATE TABLE session_threads (
      thread_id TEXT PRIMARY KEY NOT NULL, parent_session_id TEXT NOT NULL, source_message_id TEXT NOT NULL,
      selected_text TEXT NOT NULL, title TEXT NOT NULL, created_at REAL NOT NULL, updated_at REAL NOT NULL
    );
    INSERT INTO session_threads VALUES ('child', 'parent', 'message', 'old selection', 'Follow-up', 1, 2);
  `);
  if (partial) db.exec(`
    ALTER TABLE session_threads ADD COLUMN selection_start INTEGER;
    UPDATE session_threads SET selection_start = 3;
  `);
  const store = await ExpoLearningStore.open();
  expect(await store.getThread("child")).toEqual({
    thread_id: "child", parent_session_id: "parent", source_message_id: "message",
    selected_text: "old selection", title: "Follow-up", created_at: 1, updated_at: 2,
    selection_start: partial ? 3 : null, selection_end: null, detached_at: null,
  });
  expect(await (await ExpoLearningStore.open()).getThread("child")).toEqual(await store.getThread("child"));
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
});

it("migrates a populated v3 interaction table to v10", async () => {
  db.exec(`
    PRAGMA user_version = 3;
    CREATE TABLE sessions (session_id TEXT NOT NULL PRIMARY KEY);
    CREATE TABLE learning_progress (path_id TEXT PRIMARY KEY NOT NULL, progress TEXT NOT NULL);
    CREATE TABLE interactions (interaction_id TEXT PRIMARY KEY NOT NULL, path_id TEXT NOT NULL,
      session_id TEXT NOT NULL, turn_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('awaiting_input', 'answered', 'graded')), question TEXT NOT NULL,
      raw_answer TEXT, submission_id TEXT, updated_at REAL NOT NULL);
    CREATE INDEX interactions_by_path ON interactions(path_id, updated_at);
  `);
  const question = createPendingQuestion({ question_id: "q", knowledge_point_id: "kp" });
  for (const status of ["awaiting_input", "answered", "graded"]) {
    db.prepare("INSERT INTO interactions VALUES (?, 'p', 's', 't', ?, ?, 'raw', ?, 12)")
      .run(status, status, JSON.stringify(question), `sub-${status}`);
  }
  const store = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  for (const status of ["awaiting_input", "answered", "graded"]) {
    expect(await (await ExpoLearningStore.open()).getInteraction(status)).toMatchObject({
      status, question, raw_answer: "raw", submission_id: `sub-${status}`,
    });
    await store.abandonInteraction(status, 13);
  }
  expect(await store.getOpenInteraction("p")).toBeNull();
  expect(await store.getInteraction("answered")).toMatchObject({ status: "abandoned", raw_answer: "raw" });
  expect(await store.getInteraction("graded")).toMatchObject({ status: "graded" });
  await store.deleteInteractionsByPath("p");
  expect(await store.getInteraction("graded")).toBeNull();
});

it("upgrades v4 in place, preserves old messages and keeps the latest duplicate submission", async () => {
  db.exec(`
    PRAGMA user_version = 4;
    CREATE TABLE sessions (session_id TEXT NOT NULL PRIMARY KEY);
    CREATE TABLE learning_progress (
      path_id TEXT PRIMARY KEY NOT NULL, progress TEXT NOT NULL, name TEXT, status TEXT, updated_at REAL
    );
    CREATE TABLE interactions (interaction_id TEXT PRIMARY KEY NOT NULL, path_id TEXT NOT NULL,
      session_id TEXT NOT NULL, turn_id TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('awaiting_input', 'answered', 'graded', 'abandoned')),
      question TEXT NOT NULL, raw_answer TEXT, submission_id TEXT, updated_at REAL NOT NULL);
    CREATE TABLE messages (message_id TEXT PRIMARY KEY, metadata TEXT);
    INSERT INTO messages VALUES ('original', '{"mastery_answer":{"submission_id":"duplicate"}}');
  `);
  const progress = { ...createLearningProgress({ book_id: "p", name: "Ratios" }), version: 7 };
  db.prepare("INSERT INTO learning_progress VALUES ('p', ?, 'Ratios', 'active', 8)").run(JSON.stringify(progress));
  db.exec("INSERT INTO learning_progress VALUES ('legacy', '{}', '', 'active', 0)");
  const question = createPendingQuestion({ question_id: "q", knowledge_point_id: "kp" });
  const insert = db.prepare("INSERT INTO interactions VALUES (?, 'p', 's', 't', 'answered', ?, 'raw', 'duplicate', ?)");
  for (const [id, time] of [["z-older", 1], ["a-tie", 2], ["b-keep", 2]] as const) {
    insert.run(id, JSON.stringify(question), time);
  }
  db.exec(`CREATE TRIGGER fail_dedup BEFORE UPDATE OF submission_id ON interactions
    BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END`);
  await expect(ExpoLearningStore.open()).rejects.toThrow("injected migration failure");
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 4 });
  expect(db.prepare("SELECT name FROM pragma_table_info('learning_progress') WHERE name = 'version'").get()).toBeUndefined();
  expect(db.prepare("SELECT COUNT(*) AS count FROM interactions WHERE submission_id = 'duplicate'").get())
    .toMatchObject({ count: 3 });
  db.exec("DROP TRIGGER fail_dedup");
  await ExpoLearningStore.open();
  const reopened = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  expect(await reopened.get("p")).toEqual(progress);
  expect(db.prepare("SELECT path_id, version FROM learning_progress ORDER BY path_id").all()).toEqual([
    { path_id: "legacy", version: 0 }, { path_id: "p", version: 7 },
  ]);
  expect((await reopened.listInteractionsBySession("s")).map(({ interaction_id, submission_id, raw_answer }) =>
    [interaction_id, submission_id, raw_answer])).toEqual([
    ["z-older", null, "raw"], ["a-tie", null, "raw"], ["b-keep", "duplicate", "raw"],
  ]);
  expect(() => insert.run("new", JSON.stringify(question), 3)).toThrow(/UNIQUE constraint/);
  expect(db.prepare("SELECT metadata FROM messages").get()).toMatchObject({
    metadata: '{"mastery_answer":{"submission_id":"duplicate"}}',
  });
  expect(db.prepare("SELECT COUNT(*) AS count FROM domain_events").get()).toMatchObject({ count: 0 });
});

it.each(["expo", "memory"])("round-trips staged group answers and grades with %s storage", async (backend) => {
  const store = backend === "expo" ? await ExpoLearningStore.open() : new MemoryAppStore();
  const question = createPendingQuestion({ question_id: "group", knowledge_point_id: "point", question_type: "group",
    questions: [createPendingQuestion({ question_id: "leaf", knowledge_point_id: "point", expected_answer: "secret" })] });
  const first = { path_id: "path", interaction_id: "i", session_id: "session", turn_id: "turn",
    status: "answered" as const, raw_answer: JSON.stringify({ leaf: "原答案" }), submission_id: "submission", updated_at: 2, question };
  await store.insertInteraction(first);
  await store.insertInteraction({ ...first, interaction_id: "another", session_id: "foreign", submission_id: null });
  const reopened = backend === "expo" ? await ExpoLearningStore.open() : store;
  expect(await reopened.listInteractionsBySession("session")).toEqual([first]);

  const next = { ...first, updated_at: 3, status: "awaiting_input" as const, grade: { questions: {
    leaf: { final: false, result: "ungraded" as const, feedback: "请补充", confidence: 0.6 },
  } } };
  await reopened.updateInteraction(next);
  expect(await reopened.getOpenInteraction("path")).toEqual(next);
  expect((await reopened.getInteraction("i"))?.question).not.toHaveProperty("_grade");
  await reopened.updateInteraction({ ...next, status: "graded", question: { ...question, questions: [
    { ...question.questions[0]!, expected_answer: "新答案" },
  ] } });
  expect((await reopened.listInteractionsBySession("session"))[0]).toMatchObject({
    status: "graded", question: { questions: [{ expected_answer: "新答案" }] }, raw_answer: first.raw_answer, grade: next.grade,
  });
});

it("atomically upgrades v5 to v6 and rolls back table, index and version on failure", async () => {
  const preexisting = await ExpoLearningStore.open();
  await preexisting.writeSetting("v5", "旧数据");
  removeMemoryTables();
  db.exec(`DROP TABLE skill_bindings; DROP TABLE skill_revisions; DROP TABLE skills;
    DROP TABLE knowledge_cards; DROP TABLE personas; ALTER TABLE sessions DROP COLUMN persona_id; PRAGMA user_version = 5;`);
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    await connection.execAsync(sql);
    if (sql.includes("CREATE TABLE IF NOT EXISTS knowledge_cards")) throw new Error("injected v6 migration failure");
  } })).rejects.toThrow("injected v6 migration failure");
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 5 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'knowledge_cards%'").all()).toEqual([]);
  expect(await preexisting.readSetting("v5")).toBe("旧数据");
  const migrated = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  expect(await migrated.listKnowledgeCards()).toEqual([]);
  expect(await migrated.readSetting("v5")).toBe("旧数据");
});

it("atomically upgrades v6 to v7 and preserves existing data after a partial migration failure", async () => {
  await ExpoLearningStore.open();
  removeMemoryTables();
  db.exec(`DROP TABLE skill_bindings; DROP TABLE skill_revisions; DROP TABLE skills;
    INSERT INTO knowledge_cards (card_id, source_kind, title, content, created_at, updated_at)
      VALUES ('card', 'chat', '比例', '旧资料', 1, 1);
    DROP TABLE personas; ALTER TABLE sessions DROP COLUMN persona_id; PRAGMA user_version = 6;`);
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    if (!sql.includes("CREATE TABLE IF NOT EXISTS skill_revisions")) return connection.execAsync(sql);
    await connection.execAsync(sql.slice(0, sql.indexOf("CREATE TABLE IF NOT EXISTS skill_revisions")));
    throw new Error("injected v7 migration failure");
  } })).rejects.toThrow("injected v7 migration failure");

  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 6 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name LIKE 'skill%'").all()).toEqual([]);
  expect(db.prepare("SELECT content FROM knowledge_cards WHERE card_id = 'card'").get())
    .toMatchObject({ content: "旧资料" });

  const store = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'index' AND name LIKE 'skill%' ORDER BY name").all())
    .toEqual([{ name: "skill_bindings_by_scope" }, { name: "skill_revisions_by_skill" }, { name: "skills_origin_unique" }]);
  expect(await store.listKnowledgeCards()).toMatchObject([{ card_id: "card", content: "旧资料" }]);
});

it("rolls back v8 DDL and preserves v7 data after an interrupted upgrade", async () => {
  const old = await ExpoLearningStore.open();
  await old.writeSetting("v7", "旧数据");
  removeMemoryTables();
  db.exec("DROP TABLE source_bindings; DROP TABLE provider_connections; DROP TABLE personas; ALTER TABLE sessions DROP COLUMN persona_id; PRAGMA user_version = 7;");
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    const secondTable = sql.indexOf("CREATE TABLE IF NOT EXISTS source_bindings");
    if (secondTable < 0) return connection.execAsync(sql);
    await connection.execAsync(sql.slice(0, secondTable));
    throw new Error("injected v8 migration failure");
  } })).rejects.toThrow("injected v8 migration failure");
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 7 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name = 'provider_connections'").get()).toBeUndefined();
  const restored = await ExpoLearningStore.open();
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 12 });
  expect(await restored.readSetting("v7")).toBe("旧数据");
  expect(await restored.listProviderConnections()).toEqual([]);
  expect(await restored.listSourceBindings()).toEqual([]);
});

it("upgrades a v8 skills table atomically and retains its existing sources, revisions and bindings", async () => {
  const old = await ExpoLearningStore.open();
  const layout = db.prepare("SELECT sql FROM sqlite_schema WHERE name = 'skills'").get()!.sql as string;
  db.exec(`
    DROP TABLE skills;
    ${layout.replace(", 'registry'", "")};
    CREATE UNIQUE INDEX skills_origin_unique ON skills (origin_kind, origin_locator);
    PRAGMA user_version = 8;
  `);
  const skill = { skill_id: "old", name: "old", description: "Legacy package", origin_kind: "local_file" as const,
    origin_locator: "local:old", source_url: null, pinned_ref: null, active_revision: "revision", enabled: 1 as const,
    user_invocable: 1 as const, disable_model_invocation: 0 as const, compatibility_json: "{}", metadata_json: "{}",
    created_at: 1, updated_at: 1 };
  await old.saveSkill(skill);
  await old.saveSkillRevision({ skill_id: "old", revision: "revision", manifest_json: "[]", files_json_base64: "{}",
    raw_bytes: 2, instructions_chars: 0, created_at: 1 });
  await old.saveSkillBinding({ skill_id: "old", scope: "lf01", enabled: 1, updated_at: 1 });
  const before = await old.exportSnapshot();
  removeMemoryTables();
  db.exec("DROP TABLE personas; ALTER TABLE sessions DROP COLUMN persona_id;");

  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    await connection.execAsync(sql);
    if (sql.includes("ALTER TABLE skills_v9")) throw new Error("injected v9 migration failure");
  } })).rejects.toThrow("injected v9 migration failure");
  expect(db.prepare("PRAGMA user_version").get()).toMatchObject({ user_version: 8 });
  expect(await old.listSkills()).toEqual(before.skills);
  expect(await old.getSkillRevision(skill.skill_id, "revision")).toEqual(before.skill_revisions[0]);

  const store = await ExpoLearningStore.open();
  expect(await store.exportSnapshot()).toEqual(before);
  await store.saveSkill({ ...skill, skill_id: "market", name: "market", origin_kind: "registry",
    origin_locator: "eduhub:teacher/market", source_url: "https://eduhub.deeptutor.info/skills/market", pinned_ref: "1.0.0" });
  expect(await store.getSkill("market")).toMatchObject({ origin_kind: "registry", pinned_ref: "1.0.0" });
});

it("rolls back the v10 table and session column on failure, then upgrades the same v9 data", async () => {
  const store = await ExpoLearningStore.open();
  const session = { session_id: "legacy-session", kind: "lf01", path_id: null, mode: null,
    title: "问答原稿", model_id: null, created_at: 1, updated_at: 2 };
  await store.saveSession(session);
  await store.writeSetting("v9", "原设置");
  const original = await store.exportSnapshot();
  removeMemoryTables();
  db.exec("DROP TABLE personas; ALTER TABLE sessions DROP COLUMN persona_id; PRAGMA user_version = 9;");
  const version9Tables = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all();
  const before = db.prepare("SELECT * FROM sessions").get();
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    await connection.execAsync(sql);
    if (sql.includes("ALTER TABLE sessions ADD COLUMN persona_id")) throw new Error("injected v10 migration failure");
  } })).rejects.toThrow("injected v10 migration failure");
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 9 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' ORDER BY name").all()).toEqual(version9Tables);
  expect(db.prepare("SELECT * FROM sessions").get()).toEqual(before);
  expect(await (await ExpoLearningStore.open()).exportSnapshot()).toEqual(original);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 12 });
  expect((await (await ExpoLearningStore.open()).getSession(session.session_id))?.persona_id).toBeNull();
});

it("回滚 v11 的部分建表与索引，然后从同一份 v10 数据升级", async () => {
  const store = await ExpoLearningStore.open();
  const persona = { persona_id: "custom:old", name: "原风格", summary: "", instructions: "先讲例子",
    created_at: 1, updated_at: 2 };
  await store.savePersona(persona);
  await store.saveSession({ session_id: "before-v11", kind: "lf01", path_id: null, mode: null,
    title: "既有问答", model_id: null, persona_id: persona.persona_id, created_at: 1, updated_at: 2 });
  await store.save(createLearningProgress({ book_id: "learn-v10", name: "分数" }));
  const original = await store.exportSnapshot();
  removeMemoryTables();
  db.exec("PRAGMA user_version = 10");
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    const cutoff = sql.indexOf("CREATE TABLE memory_traces");
    if (cutoff < 0) return connection.execAsync(sql);
    await connection.execAsync(sql.slice(0, cutoff));
    throw new Error("v11 中途故障");
  } })).rejects.toThrow("v11 中途故障");
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 10 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name GLOB 'memory_*'").all()).toEqual([]);
  expect(await store.getPersona(persona.persona_id)).toEqual(persona);
  expect(await (await ExpoLearningStore.open()).exportSnapshot()).toEqual(original);
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 12 });
  expect(db.prepare("SELECT name FROM sqlite_schema WHERE name GLOB 'memory_*' AND type = 'index' ORDER BY name").all())
    .toEqual([{ name: "memory_changes_by_surface" }, { name: "memory_traces_by_surface" }, { name: "memory_traces_by_time" }]);
});

it("v12 中途故障保留 v11，重试后读回相同快照", async () => {
  const store = await ExpoLearningStore.open();
  await store.saveSession({ session_id: "tutor", kind: "mastery", path_id: "p", mode: "study",
    title: "历史", model_id: null, created_at: 1, updated_at: 1 });
  const original = await store.exportSnapshot();
  db.exec("ALTER TABLE sessions DROP COLUMN compressed_summary; ALTER TABLE sessions DROP COLUMN summary_up_to_msg_id; PRAGMA user_version=11;");
  const connection = sqliteConnection(db);
  await expect(migrateLearningDatabase({ ...connection, execAsync: async (sql) => {
    const second = sql.indexOf("ALTER TABLE sessions ADD COLUMN summary_up_to_msg_id");
    if (second < 0) return connection.execAsync(sql);
    await connection.execAsync(sql.slice(0, second));
    throw new Error("v12 故障");
  } })).rejects.toThrow("v12 故障");
  expect(db.prepare("PRAGMA user_version").get()).toEqual({ user_version: 11 });
  expect(db.prepare("PRAGMA table_info(sessions)").all().some(row => row.name === "compressed_summary")).toBe(false);
  expect(await (await ExpoLearningStore.open()).exportSnapshot()).toEqual(original);
  await store.setMasterySummary("tutor", "摘要", "a");
  expect((await store.exportSnapshot()).sessions[0]).toMatchObject({ compressed_summary: "摘要", summary_up_to_msg_id: "a" });
});
