/**
 * 「测试连接」不会把服务端的 Key 送到任意地址，以及设置页几条容易被改坏的约定。
 *
 * 文件名沿用网页共享工作区那时的叫法：原来这里还钉着「共享工作区不给过 requireAdmin」，
 * 企业版没有共享区，那几条随 lib/shared-ws/current.ts 一起去掉了。
 * Key 只肯发给环境里配的那个地址这一道与共享区无关，照旧留着。
 */
import { describe, it, expect, afterEach } from "vitest";

const 原始 = { ...process.env };
afterEach(() => {
  process.env.LLM_API_KEY = 原始.LLM_API_KEY;
  process.env.LLM_BASE_URL = 原始.LLM_BASE_URL;
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_BASE_URL;
});

describe("「测试连接」不把环境里的 Key 送到别处", () => {
  it("地址和环境里配的不一样时，当作没有 Key", async () => {
    const { resolveLlmConfigForTest } = await import("@/lib/llm");
    process.env.LLM_API_KEY = "平台共用的那把";
    process.env.LLM_BASE_URL = "https://relay.example.com/v1";

    const 别处 = await resolveLlmConfigForTest({ baseUrl: "https://evil.example.net/v1", model: "x" });
    expect(别处, "环境里那把 Key 不该发到调用方自己填的地址").toBeNull();

    const 本处 = await resolveLlmConfigForTest({ baseUrl: "https://relay.example.com/v1", model: "x" });
    expect(本处?.apiKey).toBe("平台共用的那把");
  });

  it("末尾的斜杠不算另一个地址", async () => {
    const { resolveLlmConfigForTest } = await import("@/lib/llm");
    process.env.LLM_API_KEY = "k";
    process.env.LLM_BASE_URL = "https://relay.example.com/v1";
    expect((await resolveLlmConfigForTest({ baseUrl: "https://relay.example.com/v1/", model: "x" }))?.apiKey).toBe("k");
  });

  it("自己填了 Key 的，想发哪儿发哪儿——那是他自己的 Key", async () => {
    const { resolveLlmConfigForTest } = await import("@/lib/llm");
    process.env.LLM_API_KEY = "平台共用的那把";
    process.env.LLM_BASE_URL = "https://relay.example.com/v1";
    const cfg = await resolveLlmConfigForTest({ baseUrl: "https://my-own.example.net/v1", model: "x", apiKey: "我自己的" });
    expect(cfg?.apiKey).toBe("我自己的");
  });
});

describe("两条容易被下一个人改坏的约定", () => {
  it("AI 配置的操作日志不带 detail", async () => {
    /**
     * 操作日志那一栏**不在 isAdmin 判断之内**——普通销售也看得到。
     * 而 recordAudit 的 detail 是个自由字段：哪天有人照着「业务配置」那条
     * （它传了完整的 before/after）给 AI 配置也加一个 detail，
     * 明文 Key 就会落进一张全员可读的表里。这条把现状钉住。
     */
    const fs = await import("node:fs");
    const path = await import("node:path");
    const src = fs.readFileSync(path.resolve(__dirname, "../src/actions/member-admin-actions.ts"), "utf8");
    for (const 名 of ["saveLlmSettings", "clearLlmSettings"]) {
      const i = src.indexOf(`export async function ${名}`);
      expect(i, `找不到 ${名}`).toBeGreaterThan(0);
      const 段 = src.slice(i, src.indexOf("\n}", i));
      expect(段.includes("recordAudit"), `${名} 应当记一条日志`).toBe(true);
      expect(段.includes("detail:"), `${名} 的日志不能带 detail——那张表全员可读`).toBe(false);
    }
  });
});
