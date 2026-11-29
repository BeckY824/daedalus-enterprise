/**
 * P-03：扫库指纹子密钥可以用独立环境变量 SCAN_FP_SECRET；没设时必须和旧算法（只派生自会话密钥 AUTH_SECRET）逐字节相同。
 */
import { afterEach, describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { 键指纹, 指纹密钥环境变量 } from "@/lib/enterprise/scan-query";
import { readSecret } from "@/lib/secret";

const 旧算法 = (类型: string, 键: string) =>
  createHmac("sha256", createHash("sha256").update(`scan4-key:${readSecret()}`).digest()).update(`${类型}|${键}`, "utf8").digest("hex");
const 原 = process.env[指纹密钥环境变量];
afterEach(() => { if (原 === undefined) delete process.env[指纹密钥环境变量]; else process.env[指纹密钥环境变量] = 原; });

describe("扫库指纹密钥", () => {
  it("没设 SCAN_FP_SECRET（含空串、全空白）：指纹 = 旧算法结果，逐字节相同", () => {
    for (const v of [undefined, "", "   "]) {
      if (v === undefined) delete process.env[指纹密钥环境变量]; else process.env[指纹密钥环境变量] = v;
      expect(键指纹("号码", "手机号|13800138000")).toBe(旧算法("号码", "手机号|13800138000"));
      expect(键指纹("名字", "某某公司")).toBe(旧算法("名字", "某某公司"));
    }
  });
  it("设了就用它：和旧结果不同、同值稳定、换值又变；不再随 AUTH_SECRET 变", () => {
    process.env[指纹密钥环境变量] = "scan-fp-secret-aaaaaaaaaaaaaaaaaaaaaaaa";
    const a = 键指纹("号码", "手机号|13800138000");
    expect(a).not.toBe(旧算法("号码", "手机号|13800138000"));
    expect(键指纹("号码", "手机号|13800138000")).toBe(a);
    const 原钥 = process.env.AUTH_SECRET;
    process.env.AUTH_SECRET = "another-auth-secret-bbbbbbbbbbbbbbbbbbbbbbbb";
    try { expect(键指纹("号码", "手机号|13800138000")).toBe(a); } finally { if (原钥 === undefined) delete process.env.AUTH_SECRET; else process.env.AUTH_SECRET = 原钥; }
    process.env[指纹密钥环境变量] = "scan-fp-secret-cccccccccccccccccccccccc";
    expect(键指纹("号码", "手机号|13800138000")).not.toBe(a);
  });
});
