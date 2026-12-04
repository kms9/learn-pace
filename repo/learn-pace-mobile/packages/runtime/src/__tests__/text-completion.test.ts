import { afterEach, expect, it, vi } from "vitest";
import { streamTextCompletion } from "../index.js";
import { completion, modelConfig, streamUntilAborted, text } from "./deepseek-fixture.js";

afterEach(() => vi.unstubAllGlobals());

const request = { config: modelConfig, instructions: "仅输出 JSON。", prompt: "整理资料", json: true };

it("流式过滤跨任意分片的思考标签，只发送单次无工具的请求", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => completion([
    text("<th"), text("ink>推理内容"), text("</thi"), text("NK>"), text('{"facts"'), text(":[]}"),
  ]));
  const parts: string[] = [];
  const result = await streamTextCompletion({ ...request, fetch }, (delta) => parts.push(delta));
  expect(result).toBe('{"facts":[]}');
  expect(parts.join("")).toBe(result);
  expect(fetch).toHaveBeenCalledOnce();
  const body = fetch.mock.calls[0]?.[1]?.body;
  if (typeof body !== "string") throw new Error("模型请求没有 JSON 请求体");
  const payload: unknown = JSON.parse(body);
  expect(payload).toMatchObject({
    messages: [{ role: "system", content: request.instructions }, { role: "user", content: request.prompt }],
    response_format: { type: "json_object" },
  });
  expect(payload).not.toHaveProperty("tools");
});

it("保留正文中的普通尖括号并丢弃未闭合的思考块", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => completion([text("a < b "), text("<think>隐藏")]));
  expect(await streamTextCompletion({ ...request, fetch }, () => {})).toBe("a < b ");
});

it("取消进行中的流，拒绝返回不完整正文", async () => {
  const onAbort = vi.fn();
  const fetch = streamUntilAborted(onAbort);
  const controller = new AbortController();
  await expect(streamTextCompletion({ ...request, fetch, signal: controller.signal }, () => controller.abort()))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(onAbort).toHaveBeenCalledOnce();
});

it("模型截断输出时报告失败", async () => {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => completion([text('{"facts":')], "length"));
  await expect(streamTextCompletion({ ...request, fetch }, () => {})).rejects.toThrow();
});
