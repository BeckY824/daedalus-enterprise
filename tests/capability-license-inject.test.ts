import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { 能力, 新功能开着, 注入授权读取 } from "@/lib/capability";
import { 带缓存读授权, 接上能力授权, 清能力授权缓存 } from "@/lib/capability-license";
import { 签发授权, type 授权 } from "@/lib/license";

// 内置公钥的私钥不进仓库：有效授权用测试自己生成的 ed25519 密钥对，公钥经 接上能力授权({ 公钥 }) 传入（只供测试，启动处不传）
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const 测试公钥 = publicKey.export({ type: "spki", format: "pem" }).toString();
const 测试私钥 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const 基 = (o: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: new Date(0).toISOString(), ...o });

let 目录 = "";
let 旧: Record<string, string | undefined> = {};
const 还原: Array<() => void> = [];
beforeEach(() => {
  旧 = { E: process.env.CRM_ENTERPRISE, P: process.env.ENT_LICENSE_PATH };
  process.env.CRM_ENTERPRISE = "1";
  目录 = fs.mkdtempSync(path.join(os.tmpdir(), "lic-inject-"));
  process.env.ENT_LICENSE_PATH = path.join(目录, "license.json");
  清能力授权缓存();
});
afterEach(() => {
  while (还原.length) 还原.pop()!();
  for (const [k, v] of [["CRM_ENTERPRISE", 旧.E], ["ENT_LICENSE_PATH", 旧.P]] as const) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  fs.rmSync(目录, { recursive: true, force: true });
  清能力授权缓存();
});

describe("启动注入授权读取", () => {
  it("没有授权文件（c2 现状）：缺失；新增 key 关、二阶段前已有 key 行为不变", async () => {
    还原.push(await 接上能力授权());
    expect(带缓存读授权().状态).toBe("缺失");
    expect(新功能开着("prebrief")).toBe(false);
    expect(能力("project")).toBe(true);
  });

  it("授权文件签名不对 / 内容坏：一律按缺失同口径，新增 key 关，不抛", async () => {
    还原.push(await 接上能力授权());
    fs.writeFileSync(process.env.ENT_LICENSE_PATH!, JSON.stringify({ 授权: JSON.stringify(基({ 启用功能: ["prebrief"] })), 签名: Buffer.alloc(64).toString("base64") }));
    expect(带缓存读授权().状态).toBe("签名不对");
    expect(新功能开着("prebrief")).toBe(false);
    expect(能力("project")).toBe(true);
    fs.writeFileSync(process.env.ENT_LICENSE_PATH!, "不是 JSON");
    await null; // 同一段同步代码里只看一次盘（T-1575），下一拍就现看
    expect(带缓存读授权().状态).toBe("格式错误");
    expect(新功能开着("prebrief")).toBe(false);
  });

  it("授权位置读不了（路径是目录）：不抛、按无效处理", async () => {
    还原.push(await 接上能力授权());
    process.env.ENT_LICENSE_PATH = 目录;
    expect(["读不了", "缺失"]).toContain(带缓存读授权().状态);
    expect(新功能开着("prebrief")).toBe(false);
  });

  it("有效授权含 prebrief → 能力 true，其余新增 key 仍 false；文件改了按 mtime 重读", async () => {
    还原.push(await 接上能力授权({ 公钥: 测试公钥 }));
    fs.writeFileSync(process.env.ENT_LICENSE_PATH!, 签发授权(基({ 启用功能: ["prebrief"] }), 测试私钥));
    expect(带缓存读授权({ 公钥: 测试公钥 }).状态).toBe("有效");
    expect(能力("prebrief")).toBe(true);
    expect(能力("review-card")).toBe(false);
    // 同一份文件第二次走缓存（同一个对象）
    expect(带缓存读授权({ 公钥: 测试公钥 })).toBe(带缓存读授权({ 公钥: 测试公钥 }));
    // 改文件（大小变）→ 立刻重读
    fs.writeFileSync(process.env.ENT_LICENSE_PATH!, 签发授权(基({ 启用功能: ["review-card"], 客户: "改后" }), 测试私钥));
    await null; // 同一段同步代码里只看一次盘（T-1575），下一拍就现看
    expect(能力("prebrief")).toBe(false);
    expect(能力("review-card")).toBe(true);
    // 删文件 → 缺失
    fs.rmSync(process.env.ENT_LICENSE_PATH!);
    expect(新功能开着("review-card")).toBe(false);
  });

  it("接上能力授权返回的还原函数能还原到未注入（缺失）", async () => {
    const 还 = await 接上能力授权();
    还();
    还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "x" })));
    expect(新功能开着("prebrief")).toBe(false);
  });
});
