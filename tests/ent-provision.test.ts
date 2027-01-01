/**
 * 企业版开通脚本（scripts/ent-provision.ts，2.1）：空库开通、重跑幂等、非空库拒绝、轻量默认 7 项关、授权验签失败拒绝复制。
 * 库是临时目录里用 schema.sql 现建的空库（不碰 prisma/test.db）；授权用测试自己生成的 ed25519 钥对，公钥经选项传入。
 * 不写死日历日期：授权签发时刻从注入的基准时钟推算，只被验签读，不参与任何「现在」的判断。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  return { root: fs.mkdtempSync(path.join(os.tmpdir(), "ent-provision-")) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const path = await import("node:path");
  const prisma = new PrismaClient({ datasourceUrl: `file:${path.join(临时.root, "crm.db")}?connection_limit=1` });
  return { prisma };
});

import { prisma } from "@/lib/prisma";
import { 开通, 组织键, 口令最短 } from "../scripts/ent-provision";
import { 签发授权, type 授权 } from "@/lib/license";
import { 包能力值 } from "@/lib/enterprise/scene-packs";
import { 新客户默认关, 能力层级, 能力表 } from "@/lib/capability-data";

const 根 = path.resolve(__dirname, "..");
const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
const 测试公钥 = publicKey.export({ type: "spki", format: "pem" }).toString();
const 测试私钥 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
const 授权内容: 授权 = { 版本: 1, 客户: "客户甲", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["a"], 签发时间: new Date(0).toISOString() };
const 好口令 = "x".repeat(口令最短) + "9";
const 基 = { 组织: "代号甲", 用户名: "boss", 口令: 好口令 };

let 授权目标目录 = "";
beforeAll(() => {
  const sql = execFileSync(path.join(根, "node_modules/.bin/prisma"), ["migrate", "diff", "--from-empty", "--to-schema-datamodel", "prisma/schema.prisma", "--script"], { cwd: 根, encoding: "utf8", env: { ...process.env, CHECKPOINT_DISABLE: "1" }, stdio: ["ignore", "pipe", "ignore"] });
  fs.writeFileSync(path.join(临时.root, "schema.sql"), sql);
  execFileSync(process.execPath, ["--experimental-sqlite", "-e", "const {DatabaseSync}=require('node:sqlite');const fs=require('node:fs');const d=new DatabaseSync(process.argv[1]);d.exec(fs.readFileSync(process.argv[2],'utf8'));d.close()", path.join(临时.root, "crm.db"), path.join(临时.root, "schema.sql")], { stdio: "ignore" });
}, 120_000);
afterAll(async () => {
  await prisma.$disconnect();
  fs.rmSync(临时.root, { recursive: true, force: true });
});
beforeEach(async () => {
  for (const t of ["entMember", "entDictItem", "customer", "setting", "user"] as const) await (prisma[t] as unknown as { deleteMany: () => Promise<unknown> }).deleteMany();
  授权目标目录 = fs.mkdtempSync(path.join(临时.root, "lic-"));
  process.env.ENT_LICENSE_PATH = path.join(授权目标目录, "license.json");
});

describe("ent-provision", () => {
  it("空库开通：组织、总管理账号（director）、字典、轻量能力默认", async () => {
    const r = await 开通(基);
    expect(r.码).toBe(0);
    expect((await prisma.setting.findUnique({ where: { key: 组织键 } }))?.value).toBe("代号甲");
    const u = await prisma.user.findUnique({ where: { email: "boss" } });
    expect(u?.role).toBe("ADMIN");
    expect(u?.password).not.toContain(好口令);
    expect(u?.password.startsWith("$2")).toBe(true);
    expect((await prisma.entMember.findUnique({ where: { userId: u!.id } }))?.bizRole).toBe("director");
    expect(await prisma.entDictItem.count()).toBeGreaterThan(50);
    expect(r.摘要?.账号数).toBe(1);
    expect(r.摘要?.授权模式).toContain("现状模式");
    expect(r.话.join("\n")).not.toContain(好口令);
  });

  it("轻量默认：新客户默认关 7 项，其余增强全开，恒开和底线不写成关", async () => {
    await 开通(基);
    expect(新客户默认关).toHaveLength(7);
    const 行 = new Map((await prisma.setting.findMany({ where: { key: { startsWith: "enterprise.cap." } } })).map((s) => [s.key.slice("enterprise.cap.".length), s.value]));
    const 关 = [...行].filter(([, v]) => v === "false").map(([k]) => k).sort();
    expect(关).toEqual([...新客户默认关].sort());
    expect(关).toHaveLength(7);
    // 与场景包「轻量」逐项一致
    for (const [k, v] of Object.entries(包能力值.轻量)) expect(行.get(k)).toBe(JSON.stringify(v));
    for (const k of Object.values(能力表)) if (能力层级(k) !== "增强") expect(行.get(k)).not.toBe("false");
  });

  it("重跑幂等：报已开通、码 3、一行不多", async () => {
    await 开通(基);
    const 前 = [await prisma.user.count(), await prisma.setting.count(), await prisma.entDictItem.count()];
    const r = await 开通({ ...基, 用户名: "other", 组织: "别的" });
    expect(r.码).toBe(3);
    expect(r.话[0]).toContain("已开通");
    expect([await prisma.user.count(), await prisma.setting.count(), await prisma.entDictItem.count()]).toEqual(前);
    expect((await prisma.setting.findUnique({ where: { key: 组织键 } }))?.value).toBe("代号甲");
  });

  it("非空库拒绝：已有成员 / 客户都不开通；--force-empty-check-skip 只补缺、不覆盖同名账号", async () => {
    await prisma.user.create({ data: { email: "old", password: "x", name: "老人", role: "SALES" } });
    const r = await 开通(基);
    expect(r.码).toBe(1);
    expect(r.话[0]).toContain("已有数据");
    expect(await prisma.setting.count()).toBe(0);
    expect(await prisma.user.count()).toBe(1);
    // 强制跳过：照开，但已有账号一个字不动
    const f = await 开通({ ...基, 跳过空库检查: true });
    expect(f.码).toBe(0);
    expect((await prisma.user.findUnique({ where: { email: "old" } }))?.password).toBe("x");
    // 同名账号：即使强制也拒绝覆盖
    await prisma.setting.deleteMany({ where: { key: 组织键 } });
    const 同名 = await 开通({ ...基, 用户名: "old", 跳过空库检查: true });
    expect(同名.码).toBe(1);
    expect((await prisma.user.findUnique({ where: { email: "old" } }))?.password).toBe("x");
  });

  it("装机初始 admin 不算有数据", async () => {
    await prisma.user.create({ data: { email: "admin", password: "x", name: "管理员", role: "ADMIN" } });
    expect((await 开通(基)).码).toBe(0);
    expect(await prisma.user.count()).toBe(2);
  });

  it("口令太短 / 出厂口令 / 用户名不合法：失败且不写库", async () => {
    expect((await 开通({ ...基, 口令: "short" })).码).toBe(1);
    expect((await 开通({ ...基, 口令: "admin123" })).码).toBe(1);
    expect((await 开通({ ...基, 用户名: "a b" })).码).toBe(1);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.setting.count()).toBe(0);
  });

  it("授权：验签通过才复制到数据目录", async () => {
    const 源 = path.join(临时.root, "src-license.json");
    fs.writeFileSync(源, 签发授权(授权内容, 测试私钥));
    const r = await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 });
    expect(r.码).toBe(0);
    expect(fs.readFileSync(process.env.ENT_LICENSE_PATH!, "utf8")).toBe(fs.readFileSync(源, "utf8"));
  });

  it("授权验签失败：拒绝，不复制，也不写库", async () => {
    const 源 = path.join(临时.root, "bad-license.json");
    const 对 = JSON.parse(签发授权(授权内容, 测试私钥)) as { 授权: string; 签名: string };
    fs.writeFileSync(源, JSON.stringify({ ...对, 授权: 对.授权.replace("客户甲", "客户乙") }));
    const r = await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 });
    expect(r.码).toBe(1);
    expect(r.话[0]).toContain("验签没过");
    expect(fs.existsSync(process.env.ENT_LICENSE_PATH!)).toBe(false);
    expect(await prisma.user.count()).toBe(0);
    expect(await prisma.setting.count()).toBe(0);
    // 内置正式公钥验测试私钥签的文件也不过（运行时不会信测试钥）
    const 好 = path.join(临时.root, "good-license.json");
    fs.writeFileSync(好, 签发授权(授权内容, 测试私钥));
    expect((await 开通({ ...基, 授权路径: 好 })).码).toBe(1);
    expect(fs.existsSync(process.env.ENT_LICENSE_PATH!)).toBe(false);
  });

  it("授权文件路径不存在：说清是找不到文件，不开通", async () => {
    const r = await 开通({ ...基, 授权路径: path.join(临时.root, "no-such-license.json"), 公钥: 测试公钥 });
    expect(r.码).toBe(1);
    expect(r.话[0]).toContain("找不到授权文件");
    expect(r.话[0]).toContain("no-such-license.json");
    expect(await prisma.setting.count()).toBe(0);
  });

  it("授权复制失败：库里没有 orgName，修好后重跑可完成（不是报已开通）", async () => {
    const 源 = path.join(临时.root, "copy-fail.json");
    fs.writeFileSync(源, 签发授权(授权内容, 测试私钥));
    const 坏父 = path.join(授权目标目录, "是个文件");
    fs.writeFileSync(坏父, "x");
    process.env.ENT_LICENSE_PATH = path.join(坏父, "license.json");
    const r = await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 });
    expect(r.码).toBe(1);
    expect(r.话[0]).toContain("复制失败");
    expect(await prisma.setting.findUnique({ where: { key: 组织键 } })).toBeNull();
    expect(await prisma.user.count()).toBe(0);
    process.env.ENT_LICENSE_PATH = path.join(授权目标目录, "license.json");
    const 再 = await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 });
    expect(再.码).toBe(0);
    expect(fs.readFileSync(process.env.ENT_LICENSE_PATH, "utf8")).toBe(fs.readFileSync(源, "utf8"));
    expect(fs.statSync(process.env.ENT_LICENSE_PATH).mode & 0o777).toBe(0o600);
    expect(fs.readdirSync(授权目标目录).filter((n) => n.endsWith(".tmp"))).toEqual([]);
  });

  it("授权目标已在且内容相同：放行（幂等）", async () => {
    const 源 = path.join(临时.root, "same.json");
    fs.writeFileSync(源, 签发授权(授权内容, 测试私钥));
    fs.copyFileSync(源, process.env.ENT_LICENSE_PATH!);
    expect((await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 })).码).toBe(0);
  });

  it("装机 admin：有客户或成员行就不再当装机账号", async () => {
    const a = await prisma.user.create({ data: { email: "admin", password: "x", name: "管理员", role: "ADMIN" } });
    await prisma.entMember.create({ data: { userId: a.id, bizRole: "director" } });
    const r = await 开通(基);
    expect(r.码).toBe(1);
    expect(r.话[0]).toContain("已有数据");
  });

  it("授权目标已有不同文件：不覆盖", async () => {
    const 源 = path.join(临时.root, "new-license.json");
    fs.writeFileSync(源, 签发授权(授权内容, 测试私钥));
    fs.writeFileSync(process.env.ENT_LICENSE_PATH!, "别的文件");
    const r = await 开通({ ...基, 授权路径: 源, 公钥: 测试公钥 });
    expect(r.码).toBe(1);
    expect(fs.readFileSync(process.env.ENT_LICENSE_PATH!, "utf8")).toBe("别的文件");
    expect(await prisma.user.count()).toBe(0);
  });

  describe("授权含的「增强但不入包」能力：按授权写开关（scene-pack 等）", () => {
    const 签到文件 = (名: string, 启用功能: string[], 试验田?: boolean) => {
      const 源 = path.join(临时.root, 名);
      fs.writeFileSync(源, 签发授权({ ...授权内容, 启用功能, ...(试验田 ? { 试验田: true } : {}) }, 测试私钥));
      return 源;
    };
    const 读 = async (k: string) => (await prisma.setting.findUnique({ where: { key: `enterprise.cap.${k}` } }))?.value;

    it("授权含 scene-pack、prebrief：写 enterprise.cap.scene-pack = true，授权没有的不写", async () => {
      const r = await 开通({ ...基, 授权路径: 签到文件("lic-sp.json", ["scene-pack", "prebrief", "review-card"]), 公钥: 测试公钥 });
      expect(r.码).toBe(0);
      expect(await 读("scene-pack")).toBe("true");
      expect(await 读("prebrief")).toBe("false"); // 新客户默认关七项照旧，由场景包入口开回
      expect(await 读("script-library")).toBeUndefined(); // 授权没列，不写
      expect(await 读("finance-mgmt")).toBeUndefined();
    });

    it("授权含新功能（如 coach-desk）：显式列了才写 true", async () => {
      await 开通({ ...基, 授权路径: 签到文件("lic-nf.json", ["scene-pack", "coach-desk"]), 公钥: 测试公钥 });
      expect(await 读("coach-desk")).toBe("true");
      expect(await 读("skill-score")).toBeUndefined();
    });

    it("授权明列财务管理 / 发票识别 / 多合同 / 话术库 / 录音加精：开通也不写（M-金额-09、M-版本-17，要人确认后在设置里手动开）", async () => {
      const r = await 开通({ ...基, 授权路径: 签到文件("lic-money.json", ["scene-pack", "finance-mgmt", "invoice-ocr", "multi-contract", "script-library", "recording-star", "coach-desk"]), 公钥: 测试公钥 });
      expect(r.码).toBe(0);
      expect(await 读("scene-pack")).toBe("true");
      expect(await 读("coach-desk")).toBe("true"); // 对照：同批其他明列的照写
      for (const k of ["finance-mgmt", "invoice-ocr", "multi-contract", "script-library", "recording-star"]) expect(await 读(k)).not.toBe("true");
    });

    it("授权不含 scene-pack、或没给授权：不写 scene-pack", async () => {
      await 开通({ ...基, 授权路径: 签到文件("lic-no.json", ["prebrief"]), 公钥: 测试公钥 });
      expect(await 读("scene-pack")).toBeUndefined();
      await prisma.setting.deleteMany();
      await prisma.entMember.deleteMany();
      await prisma.user.deleteMany();
      await 开通(基);
      expect(await 读("scene-pack")).toBeUndefined();
    });

    it("授权 * 或试验田：只写 scene-pack（入口），不替没签字的新功能开", async () => {
      await 开通({ ...基, 授权路径: 签到文件("lic-star.json", ["*"]), 公钥: 测试公钥 });
      expect(await 读("scene-pack")).toBe("true");
      expect(await 读("script-library")).toBeUndefined();
      expect(await 读("finance-mgmt")).toBeUndefined();
    });

    it("试验田授权（启用功能不含 *）：只写 scene-pack，其余明列外的都不写，金额类也不写", async () => {
      await 开通({ ...基, 授权路径: 签到文件("lic-lab.json", ["customer-pool"], true), 公钥: 测试公钥 });
      expect(await 读("scene-pack")).toBe("true");
      expect(await 读("coach-desk")).toBeUndefined();
      expect(await 读("finance-mgmt")).toBeUndefined();
    });

    it("库里已有 coach-desk = false、授权又明列它（补开通）：仍 false，且同批没有的照写（写入函数不覆盖）", async () => {
      await prisma.setting.create({ data: { key: "enterprise.cap.coach-desk", value: "false" } });
      const r = await 开通({ ...基, 授权路径: 签到文件("lic-keep2.json", ["scene-pack", "coach-desk"]), 公钥: 测试公钥, 跳过空库检查: true });
      expect(r.码).toBe(0);
      expect(await 读("coach-desk")).toBe("false");
      expect(await 读("scene-pack")).toBe("true");
    });

    it("库里已有 scene-pack = false（补开通场景）：不覆盖", async () => {
      await prisma.setting.create({ data: { key: "enterprise.cap.scene-pack", value: "false" } });
      const r = await 开通({ ...基, 授权路径: 签到文件("lic-keep.json", ["scene-pack"]), 公钥: 测试公钥, 跳过空库检查: true });
      expect(r.码).toBe(0);
      expect(await 读("scene-pack")).toBe("false");
    });
  });
});
