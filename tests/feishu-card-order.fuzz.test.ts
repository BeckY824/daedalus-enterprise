/**
 * 飞书选项目卡：随机顺序操作（T-0408 复审，写法照 trade-fuzz.test.ts）。
 *
 * 一串随机动作（点现卡 / 旧卡的任意按钮、并发两下、两人同点、同一事件重投、项目结束 / 结清 / 进公海 / 换客户 / 恢复 / 新建、
 * 拨钟、消息页写入 / 忽略；点的时候可能换卡请求失败、查库失败一次），每一步之后查：
 *   ① 写成的跟进挂的客户和项目 = 那一下点的按钮当初写着的；② 一条消息最多一条有效跟进；③ 点旧卡不写；
 *   ④ 撤销后没有残留；⑤ 别人点不动；⑥ 出错后在人眼前那张卡上重点一次就能恢复（卡和库里一致、忙锁放掉、该写的写得成）。
 *
 * 平常跑：种子 12 个 × 每个 30 步。长测：FUZZ_SEEDS=300 npx vitest run tests/feishu-card-order.fuzz.test.ts
 * 挂了：报错里有种子和删到最短的动作序列；把种子加进 固定种子 变成回归用例。FUZZ_ALL=1 跑完所有种子再汇总；FUZZ_SEED=种子 只跑那一个。
 * 时钟、飞书客户端全是注入的假的；真写入链（applyProposal）每 10 个种子走一个，其余用替身（挂项目仍走真的 定沟通挂哪个项目）。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";

const 障 = vi.hoisted(() => ({ 第几次: 0, 中了: false, 我: "" }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => k === "feishu-inbound" }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => k === "feishu-inbound" }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => true }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ id: 障.我, name: "测试销售", email: "me", role: "SALES", title: "" }) }));
// 查库失败一次：取项目都经 看全部，第 N 次调用抛错
vi.mock("@/lib/team-scope", async (原) => {
  const 真 = await 原<typeof import("@/lib/team-scope")>();
  return { ...真, 看全部: (fn: () => unknown) => {
    if (障.第几次 > 0 && --障.第几次 === 0) { 障.中了 = true; return Promise.reject(new Error("库没通")); }
    return (真.看全部 as (f: () => unknown) => unknown)(fn);
  } };
});

import { defaultClient as 库 } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 处理卡片回调, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 存态, 读卡片态, 初始态, 画卡, type 卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 判项目 } from "@/packs/feishu/lib/feishu-project-pick";
import { 挑客户写入, 处理入站 } from "@/packs/feishu/lib/feishu-inbox";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 定沟通挂哪个项目, 可记沟通项目们 } from "@/lib/project/follow-needs-project";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import type { Proposal } from "@/lib/agent/proposals";
import type { SessionUser } from "@/lib/auth";

const 种子数 = Number(process.env.FUZZ_SEEDS ?? 12);
const 步数 = Number(process.env.FUZZ_STEPS ?? 30);
const 全跑 = process.env.FUZZ_ALL === "1";
/** 查错时先放过 ⑥ 看别的：FUZZ_ONLY=①②③④⑤ */
const 查六 = (process.env.FUZZ_ONLY ?? "⑥").includes("⑥");
/** 查库失败落在点击后的第 1～N 次取数。默认 20，连「跟进已写成、收尾才出错」那一段也覆盖（T-0408 复审时那里会写出第二条，已修）；FUZZ_DB=3 只测写成之前 */
const 查库深 = Number(process.env.FUZZ_DB ?? 20);
/** 每局实际用的深度：没指定 FUZZ_DB 时，每三个种子里一个只测「写成之前」出错（深度 3），其余测到写成后的收尾（深度 20） */
let 本局深 = 查库深;
/** 挂过的种子：固定下来当回归用例 */
const 固定种子: number[] = [412788, 927523, 1141336]; // T-0408：点旧卡写进别的项目（前两个红在 70b033a8，后一个红在 2b189ddd）
const T0 = 1_800_000_000_000;
const 号我 = "ou_me";
const 号他 = "ou_other";

/** 小而确定的伪随机（mulberry32） */
function 随机(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const 动作表 = {
  点现卡: 26, 点旧卡: 20, 并发两下: 5, 两人同点: 3, 别人点: 2, 重投: 3,
  结束: 11, 结清: 4, 进公海: 4, 换客户: 3, 恢复: 4, 新建: 7, 拨10分钟: 3, 拨24小时: 3, 页写: 4, 页忽略: 1,
} as const;
type 种 = keyof typeof 动作表;
/** 动作只存随机数，执行时才对着当时的库解：删掉前面几步后面的仍说得通（缩短序列用） */
type 动作 = { 种: 种; r: number[]; 障: "" | "换卡失败" | "查库失败" };
function 出动作(seed: number): { 局: number[]; 们: 动作[] } {
  const r = 随机(seed);
  const 局 = Array.from({ length: 8 }, r); // 局[4]：< 0.5 = 草稿没有 AI 卡
  const 总 = Object.values(动作表).reduce((a, b) => a + b, 0);
  const 们 = Array.from({ length: 步数 }, () => {
    let x = r() * 总;
    const 种 = (Object.keys(动作表) as 种[]).find((k) => (x -= 动作表[k]) < 0) ?? "点现卡";
    const 坏 = r();
    return { 种, r: [r(), r(), r(), r()], 障: 坏 < 0.1 ? "换卡失败" : 坏 < 0.2 ? "查库失败" : "" } as 动作;
  });
  return { 局, 们 };
}

type 钮 = { 字: string; 值: Record<string, unknown> };
const 找钮 = (x: unknown, 出: 钮[] = []): 钮[] => {
  if (Array.isArray(x)) x.forEach((y) => 找钮(y, 出));
  else if (x && typeof x === "object") {
    const o = x as { tag?: string; text?: { content?: string }; behaviors?: { type?: string; value?: Record<string, unknown> }[] };
    const v = o.tag === "button" ? o.behaviors?.find((b) => b.type === "callback")?.value : undefined;
    if (v) 出.push({ 字: o.text?.content ?? "", 值: v });
    Object.values(o).forEach((y) => 找钮(y, 出));
  }
  return 出;
};
const 顶行 = (卡: unknown): string => {
  const t = (卡 as { body?: { elements?: { text?: { text_size?: string; content?: string } }[] } }).body?.elements?.[0]?.text;
  return t?.text_size === "notation" ? t.content ?? "" : "";
};
/** 人看到过的一张卡：按钮 + 出卡那一刻库里的样子（按钮「写着」的客户、项目从这里取） */
type 见过的卡 = { 钮们: 钮[]; 态: 卡片态; 客户id: string | null; 候选: string[]; /** 卡顶上那行提示 */ 提示?: string };
type 消息 = { id: string; 号: string; 文: string; 卡们: 见过的卡[] };
type 一下 = { 卡: 见过的卡; 钮: 钮 };
type 行 = { status: string; customerId: string | null; followUpId: string | null; draftJson: string | null };

const 候选of = (draftJson: string | null): string[] => (JSON.parse(draftJson ?? "{}") as { 候选?: string[] }).候选 ?? [];
const 照 = (行: 行): Omit<见过的卡, "钮们"> => ({ 态: 读卡片态(行.draftJson)!, 客户id: 行.customerId, 候选: 候选of(行.draftJson) });
/** 卡上「将记到哪」的指纹：模式、客户、项目清单（含出卡时刻）、候选顺序 */
const 指纹 = (k: Omit<见过的卡, "钮们">): string =>
  JSON.stringify([k.态.终 ?? "", k.态.模式, ...(k.态.模式 === "选人" ? [k.候选.slice(0, 5)] : k.态.模式 === "写前确认" ? [k.客户id, k.态.项目 ?? null] : [])]);

/** 这一下的按钮上写着什么：客户 + 项目（null = 卡上没写项目） */
function 写着(x: 一下): { 客户: string | null; 项目: string | null } | null {
  const { act, i } = x.钮.值 as { act: string; i?: number };
  if (act === "pick") return { 客户: x.卡.候选[i!] ?? null, 项目: null };
  if (act !== "write") return null;
  const 项 = x.卡.态.项目;
  return { 客户: x.卡.客户id, 项目: 项?.种 === "多个" ? 项.选.项们[i!]?.id ?? null : 项?.种 === "单个" ? 项.项目id ?? null : null };
}

let 我 = "";
let 局号 = 0;
let 件 = 0;
const 当前人 = () => ({ id: 我, name: "测试销售", role: "SALES" }) as unknown as SessionUser;
const 统计 = { 步: 0, 点: 0, 写成: 0, 点旧卡: 0, 换卡失败: 0, 查库失败: 0, 撤销: 0, 真写种子: 0, 真写成: 0 };

async function 跑一局(局: number[], 们: 动作[], 真写: boolean, 记录: string[]) {
  const 标 = `局${++局号}`;
  // 上一局的消息清掉：找卡按卡片态全表模糊找，越攒越慢
  await 库.inboundCommunicationIngest.deleteMany();
  let 钟 = T0;
  const 拒换 = { 次: 0 };
  const 客户们: string[] = [];
  for (const n of ["甲", "乙"]) 客户们.push((await 库.customer.create({ data: { name: `${标}${n}公司`, phone: "", salesOwnerId: 我 } })).id);
  const 项名 = new Map<string, string>();
  const 建项目 = async (客: string) => {
    const 名 = `${标}项目${项名.size + 1}`;
    const p = await 库.project.create({ data: { name: 名, customerId: 客, ownerId: 我, creatorId: 我 } });
    项名.set(p.id, `项目${项名.size + 1}`);
    return p.id;
  };
  for (const [i, c] of 客户们.entries()) for (let k = 0; k < Math.floor(局[i] * 4); k++) await 建项目(c);

  const 消息们: 消息[] = [];
  const 读行 = async (m: 消息): Promise<行> => 库.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: m.id } });
  const 判 = (客: string) => 以谁的身份(我, () => 判项目(当前人(), 客, 钟));
  async function 来消息(位: number, 直认: boolean) {
    const k = 第几条++;
    const 文 = `${标}第${k}条，客户问了报价和交货时间，等我们回复`;
    const 主客 = 客户们[位];
    // 局[4] < 0.5 的局：草稿没有 AI 卡（写入走兜底卡，选的项目也得带上）
    const 草 = { 文, 卡: 局[4] < 0.5 ? null : { id: "c1", kind: "add_followup", customerId: "", customerName: "x", type: "WECHAT", title: "", content: 文, occurredAt: "", reason: "r" }, 候选: 直认 ? [主客] : [...客户们], 原因: "x" };
    const 行 = await 库.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `${标}-${k}`, senderExternalId: 号我, rawContent: "{}", status: "draft", customerId: 直认 ? 主客 : null, draftJson: JSON.stringify(草) } });
    const 项目 = 直认 ? await 判(主客) : null;
    const 号 = `om_${行.id}`;
    await 存态(行.id, { ...初始态({ 模式: 直认 ? "写前确认" : "选人", 客户名: 直认 ? "x" : "", 要点: "聊了报价", 附: [], ...(项目 ? { 项目 } : {}) }), 消息号: 号 });
    const m: 消息 = { id: 行.id, 号, 文, 卡们: [] };
    const 现 = 照(await 读行(m));
    m.卡们.push({ ...现, 钮们: 找钮(画卡(现.态, 现.候选.map((c) => `${标}${"甲乙"[客户们.indexOf(c)]}公司`), null)) });
    消息们[位] = m;
  }
  let 第几条 = 0;
  // 直认 = 认出唯一一位：出卡就是写前确认；其余出选客户卡
  await 来消息(0, 局[2] < 0.4);
  await 来消息(1, 局[3] < 0.4);

  const 写卡 = async (_u: SessionUser, c: Proposal) => {
    const x = c as unknown as { customerId: string; projectId?: string; content: string };
    if (真写) {
      const r = await (await import("@/app/(app)/dashboard/apply")).applyProposal(c);
      if (r.ok && r.撤销?.kind === "add_followup") await 库.followUp.update({ where: { id: r.撤销.id }, data: { createdAt: new Date(钟) } });
      return r;
    }
    const 定 = await 定沟通挂哪个项目({ id: 我 }, x.customerId, x.projectId);
    if (!定.ok) return { ok: false as const, error: 定.error };
    const f = await 库.followUp.create({ data: { type: "WECHAT", title: "", content: x.content, status: "已完成", customerId: x.customerId, ownerId: 我, createdAt: new Date(钟) } });
    await 库.followUpProject.create({ data: { followUpId: f.id, projectId: 定.projectId, node: "潜客培育" } });
    return { ok: true as const, message: "已记", 撤销: { kind: "add_followup" as const, customerId: x.customerId, id: f.id } };
  };
  const 依赖: 回调依赖 = {
    现在: () => 钟,
    更新卡: async (号, 卡) => {
      if (拒换.次 > 0) { 拒换.次--; throw new Error("飞书没通"); }
      const m = 消息们.find((x) => x.号 === 号)!;
      m.卡们.push({ ...照(await 读行(m)), 钮们: 找钮(卡), 提示: 顶行(卡) });
    },
    写卡,
    搜昵称: async () => [],
    ...(真写 ? {} : { 撤销: async (_u: SessionUser, f: { id: string }) => {
      await 库.followUpProject.deleteMany({ where: { followUpId: f.id } });
      await 库.followUp.delete({ where: { id: f.id } });
      return { ok: true as const };
    } }),
  } as 回调依赖;

  const 造事件 = (m: 消息, 钮: 钮, 谁: string, 全不勾: boolean) => ({
    header: { event_id: `${标}ev${++件}`, event_type: "card.action.trigger" },
    event: { operator: { open_id: 谁 }, action: { value: 钮.值, form_value: 全不勾 ? {} : { text: true }, tag: "button" }, context: { open_message_id: m.号 } },
  });
  const 发 = async (事件: Record<string, unknown>) => {
    统计.点++;
    const r = await 处理卡片回调(事件, 依赖);
    await r.后台;
    return r.响应.toast;
  };
  const 跟进们 = (m: 消息) => 库.followUp.findMany({ where: { content: m.文, deletedAt: null }, select: { id: true, customerId: true } });
  const 项of = async (跟进id: string) => (await 库.followUpProject.findUnique({ where: { followUpId: 跟进id }, select: { projectId: true } }))?.projectId ?? null;
  const 叫 = (id: string | null) => (id ? 项名.get(id) ?? id : "没写项目");
  const 说钮 = (x: 一下) => `「${x.钮.字.replaceAll(标, "")}」${JSON.stringify(x.钮.值.act)}`;

  /** 跑一段会写的事，查 ①②③：这一步点的几下里，得有一下「不是旧卡、写着的就是写成的那个」 */
  async function 核写(m: 消息, 下们: 一下[], 干: () => Promise<unknown>, 另许?: { 客户: string; 项目: string | null }) {
    const 前 = new Set((await 跟进们(m)).map((f) => f.id));
    const 现指 = 指纹(照(await 读行(m)));
    const 旧否 = 下们.map((x) => 指纹(x.卡) !== 现指);
    await 干();
    const 后 = await 跟进们(m);
    expect(后.length, "② 一条消息有了两条有效跟进").toBeLessThanOrEqual(1);
    const 新 = 后.find((f) => !前.has(f.id));
    if (!新) return;
    统计.写成++;
    if (真写) 统计.真写成++;
    const 项 = await 项of(新.id);
    const 都 = [...下们.flatMap((x) => { const w = 写着(x); return w ? [w] : []; }), ...(另许 ? [另许] : [])];
    const 对 = (w: { 客户: string | null; 项目: string | null }) => w.客户 === 新.customerId && (w.项目 === null || w.项目 === 项);
    const 许 = [...下们.flatMap((x, i) => { const w = 旧否[i] ? null : 写着(x); return w ? [w] : []; }), ...(另许 ? [另许] : [])];
    const 写字 = 下们.map((x) => { const w = 写着(x); return w ? 叫(w.项目) : "—"; }).join(" / ");
    expect(都.some(对), `① 写错了：按钮当初写着 ${写字}，写进了 ${叫(项)}${旧否.some(Boolean) ? "（点的是旧卡）" : ""}`).toBe(true);
    expect(许.some(对), `③ 点的是旧卡却写了：按钮当初写着 ${写字}，写进了 ${叫(项)}`).toBe(true);
    expect((await 库.project.findUnique({ where: { id: 项 ?? "" } }))?.customerId, "① 跟进挂的项目不是这位客户的").toBe(新.customerId);
  }
  async function 查常在(m: 消息) {
    const 行 = await 读行(m);
    const 态 = 读卡片态(行.draftJson)!;
    const 们 = await 跟进们(m);
    expect(们.length, "② 一条消息有了两条有效跟进").toBeLessThanOrEqual(1);
    expect(态.忙, "⑥ 点完以后忙锁还占着").toBeUndefined();
    expect(行.status, "⑥ 点完以后还停在写入中").not.toBe("processing");
    if (们.length) expect(行.followUpId, "② 写成的跟进没记到消息上（再点会写第二条）").toBe(们[0].id);
    if (态.终 === "撤销") {
      expect(们.length, "④ 撤销后跟进还在").toBe(0);
      expect(行.status, "④ 撤销后消息状态不对").toBe("discarded");
      if (行.followUpId) {
        expect(await 库.followUpProject.count({ where: { followUpId: 行.followUpId } }), "④ 撤销后还挂着项目").toBe(0);
        expect(await 库.attachment.count({ where: { followUpId: 行.followUpId } }), "④ 撤销后附件还在").toBe(0);
      }
    }
  }
  const 现卡 = (m: 消息) => m.卡们[m.卡们.length - 1];

  for (const a of 们) {
    统计.步++;
    钟 += 1000;
    const [r0, r1, r2, r3] = a.r;
    const 挑 = <T,>(xs: T[], r: number): T | undefined => xs[Math.floor(r * xs.length)];
    const 位 = r0 < 0.75 ? 0 : 1;
    // 了结了的（撤销 / 忽略 / 已变动）换一条新消息接着来，步子不白走
    if (读卡片态((await 读行(消息们[位])).draftJson)!.终 && r3 < 0.7) {
      await 来消息(位, r2 < 0.4);
      记录.push(`消息${位 + 1} 了结，来了条新的`);
    }
    const m = 消息们[位];
    const 名 = `消息${位 + 1}`;
    const 项ids = [...项名.keys()];
    if (a.种 === "拨10分钟") { 钟 += 10 * 60_000; 记录.push("拨钟 10 分钟"); continue; }
    if (a.种 === "拨24小时") { 钟 += 24 * 3600_000; 记录.push("拨钟 24 小时"); continue; }
    if (a.种 === "新建") { if (项名.size < 12) { const i = r1 < 0.7 ? 0 : 1; const id = await 建项目(客户们[i]); 记录.push(`客户${"甲乙"[i]} 新建${叫(id)}`); } continue; }
    if (a.种 === "结束" || a.种 === "结清" || a.种 === "进公海" || a.种 === "恢复" || a.种 === "换客户") {
      // 六成挑消息 1 眼前那张卡上写着的项目，别的随便挑
      const 上 = 现卡(消息们[0]).态.项目;
      const 卡上 = 上?.种 === "多个" ? 上.选.项们.map((p) => p.id) : 上?.种 === "单个" && 上.项目id ? [上.项目id] : [];
      const id = a.种 !== "恢复" && 卡上.length && r2 < 0.6 ? 挑(卡上, r1) : 挑(项ids, r1);
      if (!id) continue;
      const 旧 = await 库.project.findUniqueOrThrow({ where: { id } });
      const data = a.种 === "结束" ? { result: "丢单" } : a.种 === "结清" ? { result: "交付结清" } : a.种 === "进公海" ? { pooledAt: new Date(钟) } : a.种 === "恢复" ? { result: null, pooledAt: null } : { customerId: 客户们.find((c) => c !== 旧.customerId)! };
      await 库.project.update({ where: { id }, data });
      记录.push(`${叫(id)} ${a.种}`);
      continue;
    }
    if (a.种 === "页忽略") {
      const r = await 以谁的身份(我, () => 处理入站({ id: 我 }, m.id, "忽略" as never));
      记录.push(`消息页忽略${名} → ${r.ok ? "成" : r.error}`);
      await 查常在(m);
      continue;
    }
    if (a.种 === "页写") {
      // 页上的下拉是刚才取的：取完以后项目可能又变了（r3 < 0.4 时让选中的项目当场结束）
      const 客 = 挑(客户们, r1)!;
      const 可 = (await 以谁的身份(我, () => 可记沟通项目们({ id: 我 }, 客))).可记;
      const 选 = r2 < 0.2 ? undefined : 挑(可, (r2 - 0.2) / 0.8)?.id;
      if (选 && r3 < 0.4) await 库.project.update({ where: { id: 选 }, data: { result: "丢单" } });
      let 话 = "";
      await 核写(m, [], async () => {
        const r = await 以谁的身份(我, () => 挑客户写入({ id: 我 }, m.id, 客, (c) => 写卡(当前人(), c) as never, 选));
        话 = r.ok ? "成" : r.error;
      }, { 客户: 客, 项目: 选 ?? null });
      记录.push(`消息页把${名}写给客户${"甲乙"[客户们.indexOf(客)]}，选 ${叫(选 ?? null)}${选 && r3 < 0.4 ? "（提交前刚结束）" : ""} → ${话}`);
      await 查常在(m);
      continue;
    }

    // 以下都是在飞书卡上点；旧卡多半挑写着项目的，其余从见过的卡里随便挑
    const 旧们 = m.卡们.slice(0, -1).filter((k) => k.态.模式 === "写前确认");
    const 卡 = a.种 === "点旧卡" ? (旧们.length && r1 < 0.5 ? 挑(旧们, r1 * 2) : 挑(m.卡们, (r1 - 0.5) * 2) ?? 现卡(m))! : 现卡(m);
    // 写入钮多点一些：有写入钮时七成点它们
    const 写钮 = 卡.钮们.filter((b) => b.值.act === "write" || b.值.act === "pick");
    const 钮 = 写钮.length && r2 < 0.7 ? 挑(写钮, r2 / 0.7) : 挑(卡.钮们, 写钮.length ? (r2 - 0.7) / 0.3 : r2);
    if (!钮) continue;
    const 下: 一下 = { 卡, 钮 };
    const 第几张 = m.卡们.indexOf(卡) + 1;
    const 头话 = `${名} 第 ${第几张}/${m.卡们.length} 张卡 ${说钮(下)}`;
    const 全不勾 = r3 < 0.3;
    if (a.种 === "点旧卡") 统计.点旧卡++;

    if (a.种 === "别人点") {
      const 前 = await 读行(m);
      const t = await 发(造事件(m, 钮, 号他, 全不勾));
      记录.push(`别人点 ${头话} → ${t.content}`);
      const 后 = await 读行(m);
      expect(t.type, "⑤ 别人点没被拒").toBe("error");
      expect([后.draftJson, 后.status, 后.customerId, 后.followUpId], "⑤ 别人点改了东西").toEqual([前.draftJson, 前.status, 前.customerId, 前.followUpId]);
      continue;
    }
    if (a.种 === "两人同点") {
      记录.push(`两人同点 ${头话}`);
      await 核写(m, [下], () => Promise.all([发(造事件(m, 钮, 号他, 全不勾)), 发(造事件(m, 钮, 号我, 全不勾))]));
      await 查常在(m);
      continue;
    }
    if (a.种 === "并发两下") {
      const 钮2 = r1 < 0.5 ? 钮 : 挑(卡.钮们, (r1 - 0.5) * 2)!;
      const 下2 = { 卡, 钮: 钮2 };
      记录.push(`并发 ${头话} 和 ${说钮(下2)}`);
      await 核写(m, [下, 下2], () => Promise.all([发(造事件(m, 钮, 号我, 全不勾)), 发(造事件(m, 钮2, 号我, 全不勾))]));
      await 查常在(m);
      continue;
    }
    if (a.障 === "换卡失败") 拒换.次 = 1;
    if (a.障 === "查库失败") { 障.第几次 = 1 + Math.floor(r3 * 本局深); 障.中了 = false; }
    const 事件 = 造事件(m, 钮, 号我, 全不勾);
    let 回话 = "";
    let 出了错 = false;
    try {
      await 核写(m, [下], async () => {
        回话 = (await 发(事件)).content;
        出了错 = a.障 === "换卡失败" ? 拒换.次 === 0 : a.障 === "查库失败" ? 障.中了 : false;
        障.第几次 = 0;
        拒换.次 = 0;
      });
    } finally {
      障.第几次 = 0;
      拒换.次 = 0;
      const 尾 = 现卡(m);
      记录.push(`点 ${头话}${出了错 ? `（${a.障}）` : ""} → ${回话}；现在眼前：${尾.态.终 ?? 尾.态.模式} ${尾.钮们.map((b) => b.字.replaceAll(标, "")).join("|")}${尾.提示 ? `（${尾.提示.replaceAll(标, "")}）` : ""}`);
    }
    await 查常在(m);
    if ((读卡片态((await 读行(m)).draftJson)!).终 === "撤销") 统计.撤销++;
    if (a.种 === "重投") {
      const 前 = await 读行(m);
      const 数 = (await 跟进们(m)).length;
      const t = await 发(事件);
      记录.push(`同一事件再来一遍 → ${t.content}`);
      const 后 = await 读行(m);
      expect([后.draftJson, 后.status, (await 跟进们(m)).length], "② 同一事件重投又动了一次").toEqual([前.draftJson, 前.status, 数]);
    }
    if (出了错) {
      if (a.障 === "换卡失败") 统计.换卡失败++;
      else 统计.查库失败++;
      // ⑥ 人在眼前那张卡上再点一次（同一个钮还在就点它），这次什么都不坏
      const 眼前 = 现卡(m);
      const 再 = 眼前.钮们.find((b) => JSON.stringify(b.值) === JSON.stringify(钮.值)) ?? 眼前.钮们[0];
      if (!再) continue;
      const 再下 = { 卡: 眼前, 钮: 再 };
      const 前行 = await 读行(m);
      const w = 写着(再下);
      const 该写 = 指纹(眼前) === 指纹(照(前行)) && 前行.status === "draft" && !!w?.项目 && 钟 + 1000 - ((眼前.态.项目?.种 === "多个" ? 眼前.态.项目.选.出卡于 : 钟)) < 24 * 3600_000
        && !!(await 库.project.findFirst({ where: { id: w.项目, customerId: w.客户!, result: null, pooledAt: null } }))
        && (眼前.态.项目?.种 === "多个" || (await 以谁的身份(我, () => 可记沟通项目们({ id: 我 }, w.客户!))).可记.length === 1);
      钟 += 1000;
      await 核写(m, [再下], async () => { 回话 = (await 发(造事件(m, 再, 号我, false))).content; });
      const 尾 = 现卡(m);
      记录.push(`出错后重点 ${说钮(再下)} → ${回话}；现在眼前：${尾.态.终 ?? 尾.态.模式} ${尾.钮们.map((b) => b.字.replaceAll(标, "")).join("|")}${尾.提示 ? `（${尾.提示.replaceAll(标, "")}）` : ""}`);
      await 查常在(m);
      if (!查六) continue;
      const 库里 = 照(await 读行(m));
      expect(指纹(现卡(m)), `⑥ 出错后重点一次，眼前的卡还是和库里对不上（库里：${库里.态.终 ?? 库里.态.模式}）`).toBe(指纹(库里));
      if (该写) expect((await 跟进们(m)).length, "⑥ 出错后重点一次，该写的没写成").toBe(1);
    }
  }
}

/** 挂了就把动作一条条删掉重跑，留下仍挂在同一条（①–⑥）的最短序列 */
async function 缩短(局: number[], 们: 动作[], 真写: boolean, 错: string): Promise<{ 记录: string[]; 错: string }> {
  const 类 = 错.match(/[①②③④⑤⑥]/)?.[0] ?? "";
  let 现 = 们;
  let 好: { 记录: string[]; 错: string } = { 记录: [], 错 };
  const 试 = async (xs: 动作[]) => {
    const 记录: string[] = [];
    try { await 跑一局(局, xs, 真写, 记录); return null; } catch (e) {
      const 话 = (e as Error).message.split("\n")[0].replace(/: expected .*$/, "");
      return (话.match(/[①②③④⑤⑥]/)?.[0] ?? "") === 类 ? { 记录, 错: 话 } : null;
    }
  };
  for (let 段 = Math.ceil(现.length / 2); 段 >= 1; 段 = 段 === 1 ? 0 : Math.ceil(段 / 2)) {
    for (let i = 0; i < 现.length;) {
      const 余 = [...现.slice(0, i), ...现.slice(i + 段)];
      const r = await 试(余);
      if (r) { 现 = 余; 好 = r; } else i += 段;
    }
  }
  if (!好.记录.length) 好 = (await 试(现)) ?? 好;
  return 好;
}

beforeAll(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await 库.user.create({ data: { email: "me", name: "测试销售", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } });
  const 他 = await 库.user.create({ data: { email: "ta", name: "另一位", title: "销售", role: "SALES", password: "x", feishuOpenId: 号他 } });
  我 = 障.我 = u.id;
  for (const id of [我, 他.id]) await 库.entMember.create({ data: { userId: id, bizRole: "sales" } });
  await 库.$queryRawUnsafe("PRAGMA synchronous=OFF"); // 只是测试库：不等落盘，快一些
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  忘掉企业版范围();
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  await resetDb();
  await 库.$disconnect();
});

describe("飞书选项目卡：随机顺序操作下六条都成立", () => {
  const 种子们 = process.env.FUZZ_SEED ? [Number(process.env.FUZZ_SEED)] : [...new Set([...固定种子, ...Array.from({ length: 种子数 }, (_, i) => 1000 + i * 7919)])];
  it(`${种子们.length} 个种子 × ${步数} 步`, async () => {
    const 挂们: string[] = [];
    const 计 = new Map<string, number>();
    const 挂种子: string[] = [];
    for (const seed of 种子们) {
      const { 局, 们 } = 出动作(seed);
      本局深 = process.env.FUZZ_DB || seed % 3 !== 1 ? 查库深 : 3;
      const 真写 = seed % 10 === 3; // 十个里一个
      if (真写) 统计.真写种子++;
      try {
        await 跑一局(局, 们, 真写, []);
      } catch (e) {
        const 错 = (e as Error).message.split("\n")[0].replace(/: expected .*$/, "");
        const 类 = 错.match(/[①②③④⑤⑥]/)?.[0] ?? "其他";
        计.set(类, (计.get(类) ?? 0) + 1);
        if ((计.get(类) ?? 0) <= 3) {
          const 短 = await 缩短(局, 们, 真写, 错);
          挂们.push(`种子 ${seed}${真写 ? "（真写入链）" : ""}：${短.错}\n  最短序列（开局客户甲 ${Math.floor(局[0] * 4)} 个项目、乙 ${Math.floor(局[1] * 4)} 个）：\n  ${短.记录.map((x, i) => `${i + 1}. ${x}`).join("\n  ")}`);
        }
        if (!全跑) break;
        挂种子.push(`${类}${seed}`);
      }
    }
    if (种子数 > 50 || 全跑) process.stdout.write(`随机顺序统计 ${JSON.stringify(统计)}\n`);
    expect(挂们.length ? `挂的种子数 ${JSON.stringify([...计])} ${挂种子.join(" ")}\n${挂们.join("\n")}` : "", "随机顺序查出问题").toBe("");
    // 别空转：平均每个种子至少写成一条，走真写入链的种子里也真写成过
    expect(统计.写成, "几乎没写成过，随机测试在空转").toBeGreaterThanOrEqual(种子们.length);
    if (统计.真写种子) expect(统计.真写成, "真写入链一条都没写成").toBeGreaterThan(0);
  }, Math.max(60_000, 种子们.length * 步数 * 60));
});
