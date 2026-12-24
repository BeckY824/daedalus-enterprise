/**
 * 开通脚本两条新规矩：T-0700（E-1486）新客户默认开「每人选结算口径」「隐藏结算底价」；T-0230（E-1107 第 26 题）不许用别的客户的第三方账号。
 * 账号、密钥全是现编的；库是临时目录里现建的空库（同 ent-provision.test.ts）。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  return { root: fs.mkdtempSync(path.join(os.tmpdir(), "ent-provision-def-")) };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const path = await import("node:path");
  const prisma = new PrismaClient({ datasourceUrl: `file:${path.join(临时.root, "crm.db")}?connection_limit=1` });
  return { prisma, defaultClient: prisma };
});

import { prisma } from "@/lib/prisma";
import { encryptSecret } from "@/lib/settings";
import { 通道密钥状态 } from "@/lib/enterprise/asr/channel";
import { 开通, 组织键 } from "../scripts/ent-provision";

const 根 = path.resolve(__dirname, "..");
const 基 = { 组织: "代号甲", 用户名: "boss", 口令: "x".repeat(12) };
const 指纹 = (v: string) => createHash("sha256").update(`ent-account:v1:${v}`).digest("hex");
const 清单 = (...值: string[]) => {
  const f = path.join(临时.root, "used.txt");
  fs.writeFileSync(f, `# 已用\n${值.map((v) => `${指纹(v)} 某项`).join("\n")}\n`);
  return f;
};
const 开关 = async (k: string) => (await prisma.setting.findUnique({ where: { key: `enterprise.cap.${k}` } }))?.value;
const 账号变量 = ["ENT_TENCENT_ASR_SECRET_ID", "ENT_TENCENT_ASR_SECRET_KEY", "ENT_TENCENT_ASR_SECRET_ID_ENC", "ENT_TENCENT_ASR_SECRET_KEY_ENC", "ENT_DINGTALK_APP_KEY", "ENT_DINGTALK_APP_SECRET", "ENT_FEISHU_APP_ID", "ENT_FEISHU_APP_SECRET", "ENT_FEISHU_APP_ENCRYPT_KEY", "ENT_FEISHU_APP_VERIFICATION_TOKEN", "ENT_FEISHU_BOT_APP_ID", "ENT_FEISHU_BOT_APP_SECRET", "ENT_FEISHU_BOT_ENCRYPT_KEY", "ENT_FEISHU_BOT_VERIFICATION_TOKEN", "ENT_ASR_FAKE"];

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
  vi.stubEnv("ENT_LICENSE_PATH", path.join(临时.root, "no-license.json"));
  vi.stubEnv("AUTH_SECRET", "test-only-auth-secret");
  for (const k of 账号变量) vi.stubEnv(k, "");
});
afterEach(() => vi.unstubAllEnvs());

/** 拦下 = 码 1、库里没开通、话里没有任何原值 */
async function 要拦下(r: Awaited<ReturnType<typeof 开通>>, 项: string, 原值: string[]) {
  expect(r.码).toBe(1);
  expect(r.话.join("\n")).toContain(项);
  for (const v of 原值) expect(JSON.stringify(r)).not.toContain(v);
  expect(await prisma.user.count()).toBe(0);
  expect(await prisma.setting.findUnique({ where: { key: 组织键 } })).toBeNull();
}

describe("T-0700 新客户默认开的两个开关", () => {
  it("空库开通：settle-pick、settle-base-off 都是 true；父开关「财务管理」仍不替客户开", async () => {
    expect((await 开通(基)).码).toBe(0);
    expect(await 开关("settle-pick")).toBe("true");
    expect(await 开关("settle-base-off")).toBe("true");
    expect(await 开关("finance-mgmt")).toBeUndefined();
  });

  it("已开通的重跑：改过的值不覆盖，删掉的键也不补", async () => {
    await 开通(基);
    await prisma.setting.update({ where: { key: "enterprise.cap.settle-pick" }, data: { value: "false" } });
    await prisma.setting.delete({ where: { key: "enterprise.cap.settle-base-off" } });
    for (const 跳过空库检查 of [false, true]) expect((await 开通({ ...基, 用户名: "other", 跳过空库检查 })).码).toBe(3);
    expect(await 开关("settle-pick")).toBe("false");
    expect(await 开关("settle-base-off")).toBeUndefined();
  });

  it("没有开通记号的老库强制补开通：没设过（= 关）的不打开", async () => {
    await prisma.user.create({ data: { email: "old", password: "x", name: "老人", role: "SALES" } });
    const r = await 开通({ ...基, 跳过空库检查: true });
    expect(r.码).toBe(0);
    expect(await 开关("settle-pick")).toBeUndefined();
    expect(await 开关("settle-base-off")).toBeUndefined();
    expect(r.话.join("\n")).toContain("保持现状");
  });
});

describe("T-0230 第三方账号必须是新客户自己的", () => {
  it("没提供：照常开通、留空，说明未配置，功能状态是未配置", async () => {
    const r = await 开通(基);
    expect(r.码).toBe(0);
    expect(r.话.join("\n")).toContain("留空的第三方账号：腾讯云、钉钉、飞书");
    expect(await prisma.setting.count({ where: { key: { startsWith: "entConn." } } })).toBe(0);
    expect(await 通道密钥状态()).toBe("未配置");
  });

  it("环境里的和清单相同：停，说清是哪一项（换个格子填也认得出）", async () => {
    vi.stubEnv("ENT_FEISHU_BOT_APP_ID", "fake-app-aaa");
    vi.stubEnv("ENT_DINGTALK_APP_KEY", "fake-key-new");
    const r = await 开通({ ...基, 已用指纹路径: 清单("fake-app-aaa") });
    await 要拦下(r, "ENT_FEISHU_BOT_APP_ID", ["fake-app-aaa", "fake-key-new", 指纹("fake-app-aaa")]);
    expect(r.话.join("\n")).not.toContain("ENT_DINGTALK_APP_KEY");
  });

  it("加密写的腾讯云密钥、模板库里留下的钉钉配置：解开后比，照样停", async () => {
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_ID_ENC", encryptSecret("fake-sid-bbb"));
    await 要拦下(await 开通({ ...基, 已用指纹路径: 清单("fake-sid-bbb") }), "ENT_TENCENT_ASR_SECRET_ID_ENC", ["fake-sid-bbb"]);
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_ID_ENC", "");
    await prisma.setting.create({ data: { key: "entConn.dingtalk", value: JSON.stringify({ appKey: "fake-key-ccc", appSecret: encryptSecret("fake-sec-ccc") }) } });
    await 要拦下(await 开通({ ...基, 已用指纹路径: 清单("fake-sec-ccc") }), "钉钉 库里连接配置 appSecret", ["fake-key-ccc", "fake-sec-ccc"]);
  });

  it("填了账号但没给清单 / 清单不能用 / 密文解不开：没法核对，停", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "fake-app-ddd");
    await 要拦下(await 开通(基), "--used-fingerprints", ["fake-app-ddd"]);
    const 坏 = path.join(临时.root, "bad.txt");
    fs.writeFileSync(坏, "不是指纹\n");
    await 要拦下(await 开通({ ...基, 已用指纹路径: 坏 }), "清单", ["fake-app-ddd"]);
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_KEY_ENC", "enc:v1:AAAA");
    await 要拦下(await 开通({ ...基, 已用指纹路径: 清单("别的") }), "ENT_TENCENT_ASR_SECRET_KEY_ENC", ["fake-app-ddd"]);
  });

  it("新客户自己的账号（和清单都不同）：开通", async () => {
    vi.stubEnv("ENT_FEISHU_APP_ID", "fake-app-own");
    const r = await 开通({ ...基, 已用指纹路径: 清单("fake-app-aaa") });
    expect(r.码).toBe(0);
    expect(r.话.join("\n")).toContain("留空的第三方账号：腾讯云、钉钉");
    expect(JSON.stringify(r)).not.toContain("fake-app-own");
  });

  it("出清单：只有指纹和项名，没有原值，且拿去比对得上", async () => {
    const { 出指纹清单 } = await import("../scripts/ent-provision-accounts");
    vi.stubEnv("ENT_FEISHU_APP_ID", "fake-app-eee");
    const { 行 } = await 出指纹清单();
    expect(行).toEqual([`${指纹("fake-app-eee")} 飞书 环境变量 ENT_FEISHU_APP_ID`]);
  });
});

describe("T-0230 环境文件里有账号、进程里没导入：停", () => {
  const 实例 = path.join(临时.root, "inst");
  const 写环境文件 = (文: string, 名 = ".secret-env") => fs.writeFileSync(path.join(实例, 名), 文);
  const 假值 = ["fake-file-id", "fake-file-enc", "fake-file-key"];
  const 有账号 = `# ENT_DINGTALK_APP_SECRET=${假值[2]}\nexport ENT_FEISHU_APP_ID=${假值[0]}\nENT_TENCENT_ASR_SECRET_ID_ENC="${假值[1]}"\nLLM_MODEL=x`;
  const 表们 = ["entMember", "entDictItem", "customer", "setting", "user"] as const;
  beforeEach(() => {
    fs.rmSync(实例, { recursive: true, force: true });
    fs.mkdirSync(path.join(实例, "data"), { recursive: true });
    vi.stubEnv("DATABASE_URL", `file:${path.join(实例, "data", "crm.db")}?connection_limit=1`);
  });

  it("开通：报缺哪几项变量名和导入办法，库里零写入，话里没有值", async () => {
    写环境文件(有账号);
    const r = await 开通(基);
    await 要拦下(r, "ENT_TENCENT_ASR_SECRET_ID_ENC、ENT_FEISHU_APP_ID", 假值);
    expect(r.话.join("\n")).toContain("先导入环境文件再跑");
    expect(r.话.join("\n")).not.toContain("ENT_DINGTALK_APP_SECRET");
    for (const t of 表们) expect(await (prisma[t] as unknown as { count: () => Promise<number> }).count()).toBe(0);
  });

  it("只导入了一部分：只报没导入的；写在 .llm-env 里的也认", async () => {
    写环境文件("ENT_FEISHU_APP_ID=fake-file-id\n");
    写环境文件("ENT_DINGTALK_APP_KEY=fake-file-key\n", ".llm-env");
    vi.stubEnv("ENT_FEISHU_APP_ID", "fake-file-id");
    const r = await 开通({ ...基, 已用指纹路径: 清单("别的") });
    await 要拦下(r, "ENT_DINGTALK_APP_KEY", 假值);
    expect(r.话.join("\n")).not.toContain("ENT_FEISHU_APP_ID");
  });

  it("导入后：照常核对、开通", async () => {
    写环境文件("ENT_FEISHU_APP_ID=fake-file-id\n");
    vi.stubEnv("ENT_FEISHU_APP_ID", "fake-file-id");
    expect((await 开通({ ...基, 已用指纹路径: 清单("别的") })).码).toBe(0);
  });

  it("该项为空、注释掉、后面又清空：不误拦", async () => {
    写环境文件("ENT_FEISHU_APP_ID=\nENT_FEISHU_APP_SECRET=\"\"\r\nENT_DINGTALK_APP_KEY=  # 等客户给\n#ENT_DINGTALK_APP_SECRET=a\nENT_FEISHU_BOT_APP_ID=a\nENT_FEISHU_BOT_APP_ID=''\n");
    expect((await 开通(基)).码).toBe(0);
  });

  it("没有环境文件：说明没找到，照进程环境走；有但读不了：停", async () => {
    const r = await 开通(基);
    expect(r.码).toBe(0);
    expect(r.话.join("\n")).toContain("没有找到实例环境文件");
    await prisma.setting.deleteMany();
    await prisma.entMember.deleteMany();
    await prisma.user.deleteMany();
    fs.mkdirSync(path.join(实例, ".secret-env")); // 读目录必失败
    await 要拦下(await 开通(基), "读不了", []);
  });

  it("命令行出清单：同样停，退出码 1，不吐半份清单，输出里没有值", () => {
    写环境文件(有账号);
    const r = spawnSync(path.join(根, "node_modules/.bin/tsx"), ["scripts/ent-provision.ts", "--print-fingerprints"], { cwd: 根, encoding: "utf8", env: { ...process.env, ENT_DINGTALK_APP_KEY: "fake-in-process" } });
    expect(r.status).toBe(1);
    expect(r.stdout).toBe("");
    expect(r.stderr).toContain("ENT_TENCENT_ASR_SECRET_ID_ENC、ENT_FEISHU_APP_ID");
    expect(r.stderr).toContain("先导入环境文件再跑");
    for (const v of [...假值, "fake-in-process"]) expect(r.stderr).not.toContain(v);
  }, 60_000);
});
