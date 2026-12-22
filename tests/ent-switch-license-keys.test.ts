/**
 * T-0810：普通授权（不是 *）的新客户，「每人选结算口径」「隐藏结算底价」开关打开也不生效。
 * 原因：键没登记能力表 → 签发脚本不认、签不进授权 → 能力有效 判成关。同样情况的还有回款汇率、附件占比、粘贴直写。
 *   - 真跑一遍：签发 → 验签 → 判断；签进去的开关一开就生效，没签的照旧关（不自动放开）
 *   - 没有授权文件（客户服务器现状）：没设 = 关、显式 true 才开，和登记前一样
 *   - T-0818 再补五个没有设置页界面的键：引导助手、手机底栏、冷项目新口径、开票按金额、财务确认；登记前后逐键对比
 *   - 守卫：功能开关清单里要过授权的键必须在能力表里
 * 钥对在临时目录里现生成；时刻是注入的固定数。
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 注入授权读取, 注入开关读取, 新功能开着, 能力, 授权允许, type 授权状态 } from "@/lib/capability";
import { 全部key, 二阶段前已有, 现状放行新增, 新功能默认关, 轻量预设 } from "@/lib/capability-data";
import { 粘贴开关们 } from "@/lib/enterprise/paste-switches";
import { 全览 } from "@/lib/switch-overview";
import { 凭证开着 } from "@/lib/project/proof-switch";
import { 每人选口径开着, 隐底价开着 } from "@/lib/project/settle-pick-switch";
import { 授权要写的能力 } from "@/lib/scene-packs";

const 键们 = ["settle-pick", "settle-base-off", "payment-fx", "attach-usage", "home-paste-direct-write",
  "guide-agent", "mobile-bottom-nav", "cold-21-43", "invoice-by-amount", "finance-proof"] as const; // 这一行是 T-0818
/** 直读开关值、不过授权层的（跟着直写走，直写没开就不起作用）；这里只许减不许加付费的 */
const 不过授权 = ["home-paste-confirm-first", "home-paste-autofill", "home-paste-autoadvance"];

let 目录 = "", 私 = "", 公 = "";
let 签发: (o: Record<string, unknown>) => Promise<{ 状态: 授权状态 }>;
const 还原: (() => void)[] = [];
beforeAll(async () => {
  目录 = fs.mkdtempSync(path.join(os.tmpdir(), "switch-license-"));
  const k = crypto.generateKeyPairSync("ed25519");
  私 = path.join(目录, "k.pem");
  fs.writeFileSync(私, k.privateKey.export({ type: "pkcs8", format: "pem" }));
  公 = k.publicKey.export({ type: "spki", format: "pem" }).toString();
  签发 = (await import("../scripts/license-issue.mjs")).签发文件;
});
afterAll(() => fs.rmSync(目录, { recursive: true, force: true }));
beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { while (还原.length) 还原.pop()!(); vi.unstubAllEnvs(); });

const 签 = async (新增: string[]) => (await 签发({ 客户: "客户甲", 模式: "按授权", 新增, 私钥路径: 私, 公钥pem: 公, 现在: 1_700_013_600_000 })).状态;
const 装 = (状: 授权状态) => { 还原.push(注入授权读取(() => 状)); };
const 全拨 = (v: boolean | undefined) => { 还原.push(注入开关读取(() => v)); };

describe("普通授权", () => {
  it("签了每人选结算口径、隐藏结算底价：开关打开就生效", async () => {
    装(await 签(["finance-mgmt", "settle-pick", "settle-base-off"]));
    全拨(true);
    expect([每人选口径开着(), 隐底价开着()]).toEqual([true, true]);
  });
  it("财务确认：财务管理、开票按金额、财务确认三项都签了才生效，少签一项就关", async () => {
    const 三项 = ["finance-mgmt", "invoice-by-amount", "finance-proof"];
    全拨(true);
    装(await 签(三项));
    expect(凭证开着()).toBe(true);
    for (const 少 of 三项) {
      装(await 签(三项.filter((k) => k !== 少)));
      expect(凭证开着(), 少).toBe(false);
    }
  });
  it.each(键们)("%s：签得进；签了没拨 = 关，拨了 = 开；没签的拨了也不开", async (键) => {
    const 含 = await 签([键]), 不含 = await 签([]);
    装(含);
    全拨(undefined);
    expect(新功能开着(键)).toBe(false);
    全拨(true);
    expect(新功能开着(键)).toBe(true);
    装(不含);
    expect(新功能开着(键)).toBe(false);
  });
});

describe("没有授权文件（客户服务器现状）不变", () => {
  it.each(键们)("%s：没设 = 关、false = 关、显式 true = 开", (键) => {
    装({ 状态: "缺失", 原因: "x" });
    for (const [v, 要] of [[undefined, false], [false, false], [true, true]] as const) {
      全拨(v);
      expect(新功能开着(键)).toBe(要);
    }
  });
  // 没登记的键怎么判 = 登记前的有效值；除了「普通授权没签」，别的情形登记前后要一模一样
  it.each(键们)("%s：登记前后有效值一致（没有授权 / 授权坏了 / 全开 / 试验田 × 没设 / 关 / 开）", (键) => {
    const 有效 = (启用功能: string[], 试验田?: boolean): 授权状态 => ({ 状态: "有效", 授权: { 版本: 1, 客户: "客户甲", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: "x", ...(试验田 ? { 试验田 } : {}) } });
    const 坏 = (["缺失", "读不了", "签名不对", "格式错误"] as const).map((状态): 授权状态 => ({ 状态, 原因: "x" }));
    for (const 状 of [...坏, 有效(["*"]), 有效([], true)]) {
      装(状);
      for (const v of [undefined, false, true]) {
        全拨(v);
        const 判 = (k: string) => [新功能开着(k), 能力(k as never), 授权允许(k as never)];
        expect(判(键), `${状.状态} ${v}`).toEqual(判("zz-没登记的键"));
      }
    }
  });
  it("没有设置页界面的五项不进开关全览（多摆一行「开回」也开不了，客户页面和登记前一样）", () => {
    const 全能 = Object.fromEntries(全部key.map((k) => [k, { 有效: false, 授权允许: true, 库值: undefined }]));
    const 行们 = 全览({ 值: {}, 上次: {}, 最近包: null, 能力: 全能 } as unknown as Parameters<typeof 全览>[0]).map((x) => x.键);
    expect(行们).toContain("cap:project");
    expect(键们.slice(5).filter((k) => 行们.includes(`cap:${k}`))).toEqual([]);
  });
  it("开通新客户：预设写关，授权明列也不由脚本替人打开", () => {
    for (const k of 键们) {
      expect((轻量预设 as Record<string, boolean>)[k], k).toBe(false);
      expect(授权要写的能力([k])).not.toContain(k);
    }
  });
});

describe("守卫：功能开关清单对能力登记表", () => {
  const 登记 = new Set<string>(全部key);
  it("清单里的键都登记了（不过授权的三项除外）；没登记 = 普通授权签不进、开关打开也不生效", () => {
    expect(粘贴开关们.filter((x) => !登记.has(x.键)).map((x) => x.键)).toEqual(不过授权);
  });
  it("名字里写「付费」的键必须登记", () => {
    const 付费 = 粘贴开关们.filter((x) => x.名.includes("付费"));
    expect(付费.length).toBeGreaterThan(0);
    expect(付费.filter((x) => !登记.has(x.键))).toEqual([]);
  });
  it("登记成新增的都要在「现状放行」和「新功能默认关」里，否则没有授权文件的服务器会打不开 / 新客户会默认开", () => {
    const 新增 = 粘贴开关们.map((x) => x.键).filter((k) => 登记.has(k) && !二阶段前已有.includes(k));
    expect(新增.filter((k) => !(现状放行新增 as readonly string[]).includes(k))).toEqual([]);
    // 飞书入站是登记时就没列进默认关的（改它会动场景包取值，不在这单）
    expect(新增.filter((k) => !(新功能默认关 as readonly string[]).includes(k))).toEqual(["feishu-inbound"]);
  });
  it("不过授权的三项确实没有经 新功能开着 / 能力 读", () => {
    const 名们 = [...不过授权.map((k) => `"${k}"`), "写前确认键", "飞书写前确认键", "自动填入键", "自动推进键"];
    const 坏: string[] = [];
    const 走 = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) { if (e.name !== "generated") 走(p); }
        else if (/\.tsx?$/.test(e.name)) for (const m of fs.readFileSync(p, "utf8").matchAll(/(?:新功能开着|(?<![\w一-龥])能力)\(\s*([^)\s]+)\s*\)/g)) if (名们.includes(m[1])) 坏.push(`${p}：${m[1]}`);
      }
    };
    走(path.resolve("src"));
    expect(坏).toEqual([]);
  });
});
