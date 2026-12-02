/**
 * 授权文件：验签、缺失、过期、被改动、试验田。钥对在测试里临时生成，不用内置私钥。
 */
import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 读授权, 验授权文本, 签发授权, 试验田授权, 内置公钥, 授权文件路径, type 授权 } from "@/lib/license";

const 钥 = crypto.generateKeyPairSync("ed25519");
const 公 = 钥.publicKey.export({ type: "spki", format: "pem" }).toString();
const 私 = 钥.privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const 基: 授权 = { 版本: 1, 客户: "测试", 席位: 20, 到期: "2027-06-01T00:00:00Z", 点数月额: 1000, 点数只记账: false, 启用功能: ["ai", "report"], 签发时间: "2026-12-02T00:00:00Z" };
const 现在 = Date.parse("2027-01-01T00:00:00Z");

describe("验授权文本", () => {
  it("签名对、没到期 → 有效", () => {
    const r = 验授权文本(签发授权(基, 私), 公, 现在);
    expect(r.状态).toBe("有效");
    if (r.状态 === "有效") expect(r.授权.席位).toBe(20);
  });
  it("到期 → 过期，且带出授权内容", () => {
    const r = 验授权文本(签发授权({ ...基, 到期: "2026-12-31T00:00:00Z" }, 私), 公, 现在);
    expect(r.状态).toBe("过期");
    if (r.状态 === "过期") expect(r.授权.客户).toBe("测试");
  });
  it("授权内容被改一个字 → 签名不对", () => {
    const 文件 = JSON.parse(签发授权(基, 私));
    文件.授权 = 文件.授权.replace('"席位":20', '"席位":99');
    expect(验授权文本(JSON.stringify(文件), 公, 现在).状态).toBe("签名不对");
  });
  it("别的私钥签的 → 签名不对", () => {
    const 他 = crypto.generateKeyPairSync("ed25519").privateKey.export({ type: "pkcs8", format: "pem" }).toString();
    expect(验授权文本(签发授权(基, 他), 公, 现在).状态).toBe("签名不对");
  });
  it("内置公钥验不过测试钥对签的文件", () => {
    expect(验授权文本(签发授权(基, 私), 内置公钥, 现在).状态).toBe("签名不对");
  });
  it("签名不是 base64 / 空 → 签名不对，不抛错", () => {
    const 文件 = JSON.parse(签发授权(基, 私));
    expect(验授权文本(JSON.stringify({ ...文件, 签名: "" }), 公, 现在).状态).toBe("签名不对");
    expect(验授权文本(JSON.stringify({ ...文件, 签名: "!!!" }), 公, 现在).状态).toBe("签名不对");
  });
  it("不是 JSON / 缺字段 / 内容字段不全 → 格式错误", () => {
    expect(验授权文本("不是json", 公, 现在).状态).toBe("格式错误");
    expect(验授权文本("{}", 公, 现在).状态).toBe("格式错误");
    expect(验授权文本(签发授权({ ...基, 席位: "x" } as unknown as 授权, 私), 公, 现在).状态).toBe("格式错误");
    expect(验授权文本(签发授权({ ...基, 启用功能: "ai" } as unknown as 授权, 私), 公, 现在).状态).toBe("格式错误");
  });
  it("试验田授权：全开、不限席位、不到期，即使写了过去的到期也有效", () => {
    const 内 = 试验田授权("CGM", "2026-12-02T00:00:00Z");
    const r = 验授权文本(签发授权(内, 私), 公, 现在);
    expect(r.状态).toBe("有效");
    expect(内).toMatchObject({ 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"] });
    expect(验授权文本(签发授权({ ...内, 到期: "2020-01-01T00:00:00Z" }, 私), 公, 现在).状态).toBe("有效");
  });
});

describe("读授权", () => {
  const 目录 = fs.mkdtempSync(path.join(os.tmpdir(), "lic-"));
  it("文件不在 → 缺失", () => {
    expect(读授权({ 路径: path.join(目录, "没有.json"), 公钥: 公 }).状态).toBe("缺失");
  });
  it("目录当文件读 → 缺失，不抛错", () => {
    expect(读授权({ 路径: 目录, 公钥: 公 }).状态).toBe("缺失");
  });
  it("读盘 → 有效 / 过期 / 签名不对", () => {
    const p = path.join(目录, "license.json");
    fs.writeFileSync(p, 签发授权(基, 私));
    expect(读授权({ 路径: p, 公钥: 公, 现在 }).状态).toBe("有效");
    expect(读授权({ 路径: p, 公钥: 公, 现在: Date.parse("2028-01-01T00:00:00Z") }).状态).toBe("过期");
    fs.writeFileSync(p, 签发授权(基, 私).replace("测试", "别家"));
    expect(读授权({ 路径: p, 公钥: 公, 现在 }).状态).toBe("签名不对");
  });
  it("路径：ENT_LICENSE_PATH 优先，其次 CRM_DATA_DIR", () => {
    const 旧 = { a: process.env.ENT_LICENSE_PATH, b: process.env.CRM_DATA_DIR };
    try {
      process.env.ENT_LICENSE_PATH = "/x/a.json";
      expect(授权文件路径()).toBe("/x/a.json");
      delete process.env.ENT_LICENSE_PATH;
      process.env.CRM_DATA_DIR = "/data";
      expect(授权文件路径()).toBe("/data/license.json");
    } finally {
      if (旧.a === undefined) delete process.env.ENT_LICENSE_PATH; else process.env.ENT_LICENSE_PATH = 旧.a;
      if (旧.b === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 旧.b;
    }
  });
});
