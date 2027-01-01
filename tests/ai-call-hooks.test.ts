/** 调模型底层的登记口（T-1798）：没登记时切换视图判断不放行，余额那几个原样过 */
import { describe, expect, it, vi } from "vitest";
import { 登记AI调用口, 视图外部拦, 换断供话, 认余额不足, 记上游错, 记AI恢复 } from "@/lib/ai-call-hooks";
import { chatJSON } from "@/lib/llm";

const 账户 = { baseUrl: "https://example.invalid/v1", apiKey: "k" };

describe("没登记", () => {
  it("切换视图判断抛错，对话请求发不出去", async () => {
    登记AI调用口(null);
    const 抓 = vi.fn();
    vi.stubGlobal("fetch", 抓);
    vi.stubEnv("LLM_BASE_URL", 账户.baseUrl);
    vi.stubEnv("LLM_API_KEY", 账户.apiKey);
    vi.stubEnv("LLM_MODEL", "m");
    await expect(视图外部拦()).rejects.toThrow("没接上");
    await expect(chatJSON("s", "u")).rejects.toThrow("没接上");
    expect(抓).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("余额那几个原样回原错、不记恢复", async () => {
    登记AI调用口(null);
    const 错 = new Error("原话");
    expect(记上游错(错, 402, "insufficient balance")).toBe(错);
    expect(await 换断供话(账户, 错)).toBe(错);
    expect(await 认余额不足(账户, 402, "insufficient balance")).toBeNull();
    await expect(记AI恢复(账户, 0)).resolves.toBeUndefined();
  });
});
