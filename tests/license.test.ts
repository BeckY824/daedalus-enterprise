/**
 * 授权文件：验签、缺失、被改动、试验田；到期字段不参与判定（L1j）。钥对在测试里临时生成，不用内置私钥。
 */
import { describe, it, expect, vi, afterEach } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 读授权, 验授权文本, 签发授权, 试验田授权, 内置公钥, 授权文件路径, type 授权 } from "@/lib/license";

const 钥 = crypto.generateKeyPairSync("ed25519");
const 公 = 钥.publicKey.export({ type: "spki", format: "pem" }).toString();
const 私 = 钥.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const 一天 = 86_400_000;
/** 固定注入的基准时钟（用例里的到期 / 签发时间都从它推，不写死日历日期） */
const 现在 = Date.now();
const 距现在 = (天: number) => new Date(现在 + 天 * 一天).toISOString();
const 基: 授权 = { 版本: 1, 客户: "测试", 席位: 20, 到期: 距现在(150), 点数月额: 1000, 点数只记账: false, 启用功能: ["ai", "report"], 签发时间: 距现在(-30) };
afterEach(() => {
  vi.useRealTimers();
});

describe("验授权文本", () => {
  it("签名对、没到期 → 有效", () => {
    const r = 验授权文本(签发授权(基, 私), 公);
    expect(r.状态).toBe("有效");
    if (r.状态 === "有效") expect(r.授权.席位).toBe(20);
  });
  it("到期时刻已过 → 仍是有效（到期只显示，不参与判定）", () => {
    const r = 验授权文本(签发授权({ ...基, 到期: 距现在(-1) }, 私), 公);
    expect(r.状态).toBe("有效");
    if (r.状态 === "有效") expect(r.授权.到期).toBe(距现在(-1));
  });
  it("拨钟 +400 天：授权状态仍是有效", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const 文本 = 签发授权(基, 私);
    vi.setSystemTime(现在);
    expect(验授权文本(文本, 公).状态).toBe("有效");
    vi.setSystemTime(现在 + 400 * 一天);
    expect(验授权文本(文本, 公).状态).toBe("有效");
    expect(验授权文本(签发授权({ ...基, 到期: 距现在(-1) }, 私), 公).状态).toBe("有效");
  });
  it("授权内容被改一个字 → 签名不对", () => {
    const 文件 = JSON.parse(签发授权(基, 私));
    文件.授权 = 文件.授权.replace('"席位":20', '"席位":99');
    expect(验授权文本(JSON.stringify(文件), 公).状态).toBe("签名不对");
  });
  it("别的私钥签的 → 签名不对", () => {
    const 他 = crypto.generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(验授权文本(签发授权(基, 他), 公).状态).toBe("签名不对");
  });
  it("内置公钥验不过测试钥对签的文件", () => {
    expect(验授权文本(签发授权(基, 私), 内置公钥).状态).toBe("签名不对");
  });
  it("签名不是 base64 / 空 → 签名不对，不抛错", () => {
    const 文件 = JSON.parse(签发授权(基, 私));
    expect(验授权文本(JSON.stringify({ ...文件, 签名: "" }), 公).状态).toBe("签名不对");
    expect(验授权文本(JSON.stringify({ ...文件, 签名: "!!!" }), 公).状态).toBe("签名不对");
  });
  it("不是 JSON / 缺字段 / 内容字段不全 → 格式错误", () => {
    expect(验授权文本("不是json", 公).状态).toBe("格式错误");
    expect(验授权文本("{}", 公).状态).toBe("格式错误");
    expect(验授权文本(签发授权({ ...基, 席位: "x" } as unknown as 授权, 私), 公).状态).toBe("格式错误");
    expect(验授权文本(签发授权({ ...基, 启用功能: "ai" } as unknown as 授权, 私), 公).状态).toBe("格式错误");
  });
  it("签名 63 / 65 字节 → 签名不对", () => {
    const 文件 = JSON.parse(签发授权(基, 私));
    const 原 = Buffer.from(文件.签名, "base64");
    expect(原.length).toBe(64);
    expect(验授权文本(JSON.stringify({ ...文件, 签名: 原.subarray(0, 63).toString("base64") }), 公).状态).toBe("签名不对");
    expect(验授权文本(JSON.stringify({ ...文件, 签名: Buffer.concat([原, Buffer.from([0])]).toString("base64") }), 公).状态).toBe("签名不对");
  });
  it("外层 JSON 重复键：取最后一个，验签验的也是它", () => {
    const 好 = JSON.parse(签发授权(基, 私));
    const 坏授权 = JSON.stringify({ ...基, 席位: 999 });
    // 好的在前、被改的在后 → 以后者为准，签名对不上
    const 后坏 = `{"授权":${JSON.stringify(好.授权)},"授权":${JSON.stringify(坏授权)},"签名":"${好.签名}"}`;
    expect(验授权文本(后坏, 公).状态).toBe("签名不对");
    // 被改的在前、好的在后 → 以后者为准，有效，且不会采用前面那个
    const 后好 = `{"授权":${JSON.stringify(坏授权)},"授权":${JSON.stringify(好.授权)},"签名":"${好.签名}"}`;
    const r = 验授权文本(后好, 公);
    expect(r.状态).toBe("有效");
    if (r.状态 === "有效") expect(r.授权.席位).toBe(20);
  });
  it("单人单日点数上限：不写 / null / 正整数有效；0、负数、小数、字符串 → 格式错误", () => {
    for (const v of [undefined, null, 1, 500]) {
      expect(验授权文本(签发授权({ ...基, 单人单日点数上限: v } as unknown as 授权, 私), 公, 现在).状态, `上限=${v}`).toBe("有效");
    }
    for (const v of [0, -1, 1.5, "50"]) {
      expect(验授权文本(签发授权({ ...基, 单人单日点数上限: v } as unknown as 授权, 私), 公, 现在).状态, `上限=${String(v)}`).toBe("格式错误");
    }
  });

  it("试验田不是布尔值 → 格式错误（不当成试验田，也不当成普通授权）", () => {
    for (const v of ["false", "true", 1, 0, null, "", {}]) {
      const r = 验授权文本(签发授权({ ...基, 试验田: v } as unknown as 授权, 私), 公);
      expect(r.状态, `试验田=${JSON.stringify(v)}`).toBe("格式错误");
    }
    expect(验授权文本(签发授权({ ...基, 试验田: false }, 私), 公).状态).toBe("有效");
  });
  it("内置公钥是 ed25519", () => {
    expect(crypto.createPublicKey(内置公钥).asymmetricKeyType).toBe("ed25519");
  });
  it("试验田授权：全开、不限席位、不到期，即使写了过去的到期也有效", () => {
    const 内 = 试验田授权("试验田", 距现在(-30));
    const r = 验授权文本(签发授权(内, 私), 公);
    expect(r.状态).toBe("有效");
    expect(内).toMatchObject({ 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"] });
    expect(验授权文本(签发授权({ ...内, 到期: 距现在(-1) }, 私), 公).状态).toBe("有效");
  });
});

describe("读授权", () => {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "lic-"));
  it("文件不在 → 缺失", () => {
    expect(读授权({ 路径: path.join(目录, "没有.json"), 公钥: 公 }).状态).toBe("缺失");
  });
  it("路径下一级是普通文件（ENOTDIR）→ 缺失", () => {
    const f = path.join(目录, "普通文件");
    fs.writeFileSync(f, "x");
    expect(读授权({ 路径: path.join(f, "license.json"), 公钥: 公 }).状态).toBe("缺失");
  });
  it("目录当文件读（EISDIR）→ 读不了，不抛错", () => {
    expect(读授权({ 路径: 目录, 公钥: 公 }).状态).toBe("读不了");
  });
  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)("chmod 000（EACCES）→ 读不了，不抛错", () => {
    const p = path.join(目录, "无权限.json");
    fs.writeFileSync(p, 签发授权(基, 私));
    fs.chmodSync(p, 0o000);
    try {
      const r = 读授权({ 路径: p, 公钥: 公 });
      expect(r.状态).toBe("读不了");
      if (r.状态 === "读不了") expect(r.原因).toContain("EACCES");
    } finally {
      fs.chmodSync(p, 0o600);
    }
  });
  it("读盘 → 有效（拨钟 +400 天也有效） / 签名不对", () => {
    const p = path.join(目录, "license.json");
    fs.writeFileSync(p, 签发授权(基, 私));
    expect(读授权({ 路径: p, 公钥: 公 }).状态).toBe("有效");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在 + 400 * 一天);
    expect(读授权({ 路径: p, 公钥: 公 }).状态).toBe("有效");
    fs.writeFileSync(p, 签发授权(基, 私).replace("测试", "别家"));
    expect(读授权({ 路径: p, 公钥: 公 }).状态).toBe("签名不对");
  });
  it("路径：ENT_LICENSE_PATH → CRM_DATA_DIR → DATABASE_URL 所在目录，都没有 → null，读授权返回缺失", () => {
    const 键 = ["ENT_LICENSE_PATH", "CRM_DATA_DIR", "DATABASE_URL"] as const;
    const 旧 = Object.fromEntries(键.map((k) => [k, process.env[k]]));
    try {
      for (const k of 键) delete process.env[k];
      process.env.ENT_LICENSE_PATH = "/x/a.json";
      process.env.CRM_DATA_DIR = "/data";
      process.env.DATABASE_URL = "file:/db/crm.db?x=1";
      expect(授权文件路径()).toBe("/x/a.json");
      delete process.env.ENT_LICENSE_PATH;
      expect(授权文件路径()).toBe("/data/license.json");
      delete process.env.CRM_DATA_DIR;
      expect(授权文件路径()).toBe("/db/license.json");
      process.env.DATABASE_URL = "postgres://x";
      expect(授权文件路径()).toBeNull();
      delete process.env.DATABASE_URL;
      expect(授权文件路径()).toBeNull();
      const r = 读授权({ 公钥: 公 });
      expect(r.状态).toBe("缺失");
      if (r.状态 === "缺失") expect(r.原因).toContain("ENT_LICENSE_PATH");
    } finally {
      for (const k of 键) { if (旧[k] === undefined) delete process.env[k]; else process.env[k] = 旧[k]; }
    }
  });
});
