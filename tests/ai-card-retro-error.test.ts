/**
 * 复盘卡 / 战前速览：模型接口报错不把状态码后面的原始体（英文 JSON）摆到界面。
 * 底层 llm.ts 自己填 Key 的那条路抛「接口返回 500：{"error":…}」，开头带中文，原来的「有没有中文」过滤放行了它。
 */
import { describe, it, expect } from "vitest";
import { 友好错误话, 默认失败话 } from "@/lib/ai-card-entry";
import { 网络断了话 } from "@/lib/action-error";

const 不该露 = /[{}]|"error"|message|server_error|rate_limit|invalid_api_key|接口返回\s*\d{3}/i;

describe("复盘卡 / 战前速览 失败话不露英文原始体", () => {
  const 例: [string, string, string][] = [
    ["500 + 英文体", '接口返回 500：{"error":{"message":"The server had an error while processing your request","type":"server_error"}}', 默认失败话],
    ["429", '接口返回 429：{"error":{"message":"Rate limit reached for requests","type":"rate_limit_error"}}', 默认失败话],
    ["401", '接口返回 401：{"error":{"message":"Incorrect API key provided","code":"invalid_api_key"}}', 默认失败话],
    ["断连", "fetch failed", 网络断了话],
  ];
  for (const [名, 原, 期望] of 例) {
    it(`${名}：换成中文句`, () => {
      const 话 = 友好错误话(原);
      expect(话).toBe(期望);
      expect(话).not.toMatch(不该露);
      expect(话).toMatch(/[一-鿿]/);
    });
  }
  it("中文原句、网关说人话那几句照用", () => {
    for (const 句 of ["AI 次数用完了", "问得太快了，稍等一会儿再试", "AI 服务暂时不可用，稍后再试"]) expect(友好错误话(句)).toBe(句);
  });
});
