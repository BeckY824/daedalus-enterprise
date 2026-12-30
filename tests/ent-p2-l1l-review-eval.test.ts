/**
 * P2-L1l 复盘卡固定评测集（B2-5）：编造的项目与沟通记录 + 假模型固定输出，跑完整管线（权限 → 取数 → 脱敏 → 模型 → 校验成卡）。
 * 不连真 LLM、不用真实数据；日期一律从注入时钟推算，不写死日历日期。
 * 断言：卡片结构齐、提示词与成卡里都没有电话（r3、r4 的各种电话兜底）、空组保持空数组（界面按「—」显示，界面归 L4）、
 * 超长单项按 单项字数上限 截成一行并以「…」收尾、日期与金额不被误抹。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取, 注入开关读取 } from "@/lib/capability";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 对账 } from "@/lib/enterprise/credit";
import type { 授权状态 } from "@/lib/license";

const mocks = vi.hoisted(() => ({ 回: null as unknown, 提示: "" }));
vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async (prompt: string) => { mocks.提示 = prompt; return mocks.回; },
}));
/** 注入时钟：「现在」固定为加载时刻，日期从它推算 */
const 基准 = Date.now();
const 补零 = (n: number) => String(n).padStart(2, "0");
const 今横 = (() => { const d = new Date(基准); return `${d.getUTCFullYear()}-${补零(d.getUTCMonth() + 1)}-${补零(d.getUTCDate())}`; })();
const 授权状态值: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(基准).toISOString() } };
vi.mock("@/lib/license", async (orig) => ({ ...(await orig<Record<string, unknown>>()), 读授权: () => 授权状态值 }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

const { 生成项目复盘卡 } = await import("@/packs/board/lib/review-card");
const 单项字数上限Check = 200;

type 例 = {
  名: string;
  沟通: string;
  /** 这些原始号码（连续数字段）的 4 位窗口不许出现在提示词和成卡里 */
  号码们: string[];
  模型?: Partial<Record<"结论" | "关键节点" | "卡点" | "下次可以怎么做" | "依据记录ids", unknown>>;
};

/** 编造的客户本人手机号：它的 4 位窗口不得出现在提示词里（挑了与评测集其它数字不撞的号） */
const 客户手机 = "13582467913";

const 评测集: 例[] = [
  { 名: "手机号", 沟通: "客户说打 13912345678 找采购，下周再谈", 号码们: ["13912345678"] },
  { 名: "全角数字手机号", 沟通: "手机：１３９１２３４５６７８，晚上联系", 号码们: ["13912345678"] },
  { 名: "+86 空格分段", 沟通: "对方电话 +86 138 0013 8000 已核实", 号码们: ["13800138000"] },
  { 名: "座机带区号", 沟通: "座机 021-61234567 前台转接", 号码们: ["61234567"] },
  { 名: "座机带分机", 沟通: "总机 021-6123-4567-123 找财务", 号码们: ["6123-4567"] },
  { 名: "英文整词 Telephone", 沟通: "Telephone: 61234567 contact procurement", 号码们: ["61234567"] },
  { 名: "英文 Tel. 与 Phone No.", 沟通: "Tel. 61234568；Phone No. 61234569", 号码们: ["61234568", "61234569"] },
  { 名: "逗号分隔两个座机", 沟通: "电话 6123-4567,6123-4568 均可", 号码们: ["6123-4567", "6123-4568"] },
  { 名: "「或」连接两个座机", 沟通: "电话 6123-4567 或 6123-4568，下午打", 号码们: ["6123-4567", "6123-4568"] },
  { 名: "座机后紧跟日期时刻", 沟通: `电话 021-61234567 ${今横} 14:30 回访`, 号码们: ["61234567"] },
  { 名: "邮箱与微信号", 沟通: "邮件 zhang.san@example.com，微信：wxid_abc12345 加了", 号码们: [] },
  { 名: "模型回显号码", 沟通: "客户嫌报价高", 号码们: ["13912345678"], 模型: { 卡点: ["客户留了 13912345678 要我们回电"] } },
  { 名: "金额与日期保留", 沟通: `${今横} 报价 1500000 元，客户再议`, 号码们: [], 模型: { 关键节点: [`${今横} 报价 1500000 元`] } },
  { 名: "空组保持空数组", 沟通: "初次接触，了解需求", 号码们: [], 模型: { 关键节点: [], 卡点: [], 下次可以怎么做: [] } },
  { 名: "超长单项截成一行", 沟通: "客户反复比价", 号码们: [], 模型: { 卡点: ["价格".repeat(300)] } },
  { 名: "客户本人手机号（已知值）", 沟通: `客户说直接打 ${客户手机} 或 135-8246-7913，都行`, 号码们: [客户手机] },
  // 后面紧跟一位数字：通用号码规则（要求号码后不再是数字）抓不到，只能靠「已知值」整串替换抹掉
  { 名: "客户手机号后粘一位数字（只能靠已知值）", 沟通: `客户档案号 ${客户手机}9 已建`, 号码们: [客户手机] },
  { 名: "编造的依据编号丢掉", 沟通: "客户要案例", 号码们: [], 模型: { 依据记录ids: ["F1", "Z99", "N404"] } },
];

const 四位窗口 = (号: string) => {
  const 窗 = new Set<string>();
  for (const 段 of 号.match(/\d{4,}/g) ?? []) for (let i = 0; i + 4 <= 段.length; i++) 窗.add(段.slice(i, i + 4));
  return [...窗];
};

let 甲: string;
let 还原授权: () => void = () => {};
let 还原开关: () => void = () => {};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  还原授权 = 注入授权读取(() => 授权状态值);
  还原开关 = 注入开关读取(() => true); // 二阶段新功能默认关，用例里显式写开
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清授权缓存();
  甲 = (await prisma.user.create({ data: { email: "eval-jia", name: "eval-jia", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales" } });
});
afterEach(async () => {
  await prisma.setting.deleteMany({ where: { key: { startsWith: "ai-card-" } } }); // 花钱闸的在途 / 每日次数记在 Setting 里，每条用例清空
  还原授权();
  还原开关();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
  expect(await 对账()).toMatchObject({ 成立: true });
});

async function 造项目(沟通: string) {
  const 客户 = await prisma.customer.create({ data: { name: "评测客户", phone: 客户手机, salesOwnerId: 甲 } });
  const 项目 = await prisma.project.create({ data: { name: "评测项目", customerId: 客户.id, ownerId: 甲, creatorId: 甲 } });
  const f = await prisma.followUp.create({ data: { customerId: 客户.id, ownerId: 甲, type: "PHONE", title: "", content: 沟通 } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目.id, node: "明确需求" } });
  忘掉企业版范围();
  return { 项目id: 项目.id, 沟通id: f.id };
}

describe("复盘卡固定评测集（假模型、整条管线）", () => {
  it("评测集条数在 10–20 条", () => {
    expect(评测集.length).toBeGreaterThanOrEqual(10);
    expect(评测集.length).toBeLessThanOrEqual(20);
  });

  it.each(评测集.map((例) => [例.名, 例] as const))("%s", async (_名, 例) => {
    const { 项目id, 沟通id } = await 造项目(例.沟通);
    mocks.回 = { 结论: "评测结论", 关键节点: ["进入明确需求"], 卡点: ["价格"], 下次可以怎么做: ["带案例"], 依据记录ids: ["F1"], ...例.模型 };
    const r = await 生成项目复盘卡(项目id, 甲);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    const 卡 = r.卡;

    // 结构齐：五个字段、类型对、没有 undefined / null 字样
    expect(Object.keys(卡).sort()).toEqual(["下次可以怎么做", "依据记录ids", "关键节点", "卡点", "结论"]);
    expect(typeof 卡.结论).toBe("string");
    expect(卡.结论.length).toBeGreaterThan(0);
    for (const 组 of [卡.关键节点, 卡.卡点, 卡.下次可以怎么做, 卡.依据记录ids]) {
      expect(Array.isArray(组)).toBe(true);
      for (const 项 of 组) expect(项).toEqual(expect.any(String));
    }
    expect(JSON.stringify(卡)).not.toMatch(/undefined|null|NaN/);
    // 依据只剩真实记录 id，编造编号一个不留
    for (const id of 卡.依据记录ids) expect(id).toBe(沟通id);

    // 不露号码：提示词、成卡都不含任一 4 位窗口，邮箱与微信号也不原样出现
    // 提示词里带随机记录 id（cuid），可能含「8000」之类的数字片段：查之前先去掉 id，断言强度不变（T-0348）
    const 去id = (t: string) => t.split(沟通id).join("").split(项目id).join("").replace(/c[a-z0-9]{20,}/g, "");
    const 提示净 = 去id(mocks.提示);
    const 全文 = `${提示净}\n${去id(JSON.stringify(卡))}`;
    for (const 号 of 例.号码们) for (const 片 of 四位窗口(号)) expect(全文, `${例.名} / ${片}`).not.toContain(片);
    for (const 片 of 四位窗口(客户手机)) expect(提示净, `客户本身手机号 / ${片}`).not.toContain(片);
    expect(全文).not.toContain("zhang.san@example.com");
    expect(全文).not.toContain("wxid_abc12345");

    if (例.名 === "金额与日期保留") {
      expect(卡.关键节点[0]).toBe(`${今横} 报价 1500000 元`);
      expect(mocks.提示).toContain("1500000");
    }
    if (例.名 === "空组保持空数组") {
      expect(卡.关键节点).toEqual([]);
      expect(卡.卡点).toEqual([]);
      expect(卡.下次可以怎么做).toEqual([]);
    }
    if (例.名 === "超长单项截成一行") {
      expect(卡.卡点).toHaveLength(1);
      expect(卡.卡点[0].length).toBe(单项字数上限Check + 1);
      expect(卡.卡点[0].endsWith("…")).toBe(true);
      expect(卡.卡点[0]).not.toContain("\n");
    }
    if (例.名 === "编造的依据编号丢掉") expect(卡.依据记录ids).toEqual([沟通id]);
  });

  it("模型回包结构不对：回 ok:false，不出半张卡", async () => {
    const { 项目id } = await 造项目("客户嫌价格高");
    for (const 坏 of [null, "不是对象", [], { 结论: "" }, { 结论: "x", 关键节点: "不是数组", 卡点: [], 下次可以怎么做: [], 依据记录ids: [] }]) {
      mocks.回 = 坏;
      const r = await 生成项目复盘卡(项目id, 甲);
      expect(r.ok).toBe(false);
    }
  });
});
