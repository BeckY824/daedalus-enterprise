/**
 * query_records 问到某个项目时要查库的那几样（T-1227）。查项目一律过 AI 口（别线公海项目不在内），看不到的照旧当没有。
 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import type { AI口 } from "@/lib/enterprise/pool-line-gate";
import { 仅创建人条件, 露客户条件 } from "@/lib/project/list";
import { 公海名字例外 } from "@/lib/search-keyword";
import { 公海名打码, 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import { 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 项目客户挡 } from "./pool-line-filter";
import { 看得到的客户, 露客户 } from "@/lib/project/db";
import type { BusinessConfig } from "../business-config";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 关联们, 编译, 用到的公海名字, 公海名字键, type 名映射, type 条件, type 查询规格 } from "./query";
import { 各关联 } from "./name-conditions";

const 是项目名 = (路径: string, c: 条件) => 关联们[路径].到 === "项目" && c.字段 === "名称" && c.运算 === "包含";
/** 指名道姓的几种运算：模型也会写「等于」「属于一串名字」，同样可能对上不止一位 */
const 是指名 = (c: 条件) => ["包含", "等于", "属于"].includes(c.运算);
const 是客户名 = (路径: string, c: 条件) => 关联们[路径].到 === "客户" && c.字段 === "姓名" && 是指名(c);
const 最多项目 = 30;

/** 「某某项目」整个对不上任何看得到的项目、去掉末尾「项目」二字再查（名字本身带这两个字的先按原样认） */
export async function 去项目二字(规格: 查询规格, userId: string): Promise<查询规格> {
  const 要改 = (路径: string, c: 条件) => 是项目名(路径, c) && /.{2}项目$/.test(String(c.值));
  if (!各关联(规格).some((关) => 关.条件.some((c) => 要改(关.路径, c)))) return 规格;
  const { 开AI口 } = await import("@/lib/enterprise/pool-line-gate");
  const 口 = await 开AI口(userId);
  const 换 = async (关: NonNullable<查询规格["关联"]>) => ({ ...关, 条件: await Promise.all(关.条件.map(async (c) =>
    要改(关.路径, c) && !(await prisma.project.count({ where: 口.项目({ name: { contains: String(c.值) } }) }))
      ? { ...c, 值: String(c.值).slice(0, -2) } : c)) });
  return { ...规格, 关联: await 换(规格.关联!), ...(规格.另关联 ? { 另关联: await Promise.all(规格.另关联.map(换)) } : {}) };
}

/** 回款查询把客户名写进「项目名称 包含」（或反过来）：写的那样对不上任何看得到的项目、也确实没有看得到的这个客户 / 项目名，换一样对得上，才只换这一条。其余原样留着；看不到的当没有 */
export async function 换着认(规格: 查询规格, userId: string, b: BusinessConfig): Promise<{ 换: (s: 查询规格) => 查询规格; 说明: { 按什么认的: string } } | undefined> {
  if (规格.表 !== "项目回款") return undefined;
  const 项 = "项目回款.项目", 客 = "项目回款.客户";
  const 可换 = (路径: string, c: 条件) => (路径 === 项 && c.字段 === "名称" || 路径 === 客 && c.字段 === "姓名") && c.运算 === "包含" && typeof c.值 === "string" && !!c.值.trim();
  const 们 = 各关联(规格).flatMap((关) => 关.条件.filter((c) => 可换(关.路径, c)).map((c) => ({ 路径: 关.路径, 值: String(c.值) })));
  if (!们.length) return undefined;
  const { 开AI口 } = await import("@/lib/enterprise/pool-line-gate");
  const 口 = await 开AI口(userId), 露客户 = await 露客户条件({ id: userId });
  const 对得上 = async (路径: string, 值: string) => {
    const { 关, 映射 } = await 按名(路径, 值, 露客户, b);
    return (await prisma.project.count({ where: 口.项目({ AND: 名下段([关], b, 映射) }) })) > 0;
  };
  // 写的那样本身查得到人 / 项目（客户看得到但没有看得到的项目、别线公海项目只给名）：不是写反了，不换
  const 有这个名 = async (路径: string, 值: string) => {
    const { 关, 映射 } = await 按名(路径, 值, 露客户, b);
    if (路径 === 项) return (await 口.别线项目名({ AND: 名下段([关], b, 映射) }, 1)).length > 0;
    return (await prisma.customer.count({ where: 客户段(关, b, 映射) })) > 0;
  };
  const 认: { 路径: string; 值: string }[] = [];
  for (const x of 们) if (!(await 对得上(x.路径, x.值)) && !(await 有这个名(x.路径, x.值)) && (await 对得上(x.路径 === 项 ? 客 : 项, x.值))) 认.push(x);
  if (!认.length) return undefined;
  // 原话那份规格可能还带着「项目」二字（去项目二字之前的），一样认
  const 中 = (路径: string, c: 条件) => 可换(路径, c) && 认.some((x) => x.路径 === 路径 && [x.值, `${x.值}项目`].includes(String(c.值)));
  const 换 = (s: 查询规格): 查询规格 => {
    const 挪 = 各关联(s).flatMap((关) => 关.条件.filter((c) => 中(关.路径, c)).map((c) => {
      const 值 = 认.find((x) => x.路径 === 关.路径 && [x.值, `${x.值}项目`].includes(String(c.值)))!.值;
      return { 到: 关.路径 === 项 ? 客 : 项, 条件: { 字段: 关.路径 === 项 ? "姓名" : "名称", 运算: "包含" as const, 值 } };
    }));
    if (!挪.length) return s;
    const 新 = 各关联(s).map((关) => ({ ...关, 条件: 关.条件.filter((c) => !中(关.路径, c)) }));
    for (const x of 挪) {
      const 有 = 新.find((关) => 关.路径 === x.到);
      if (有) 有.条件.push(x.条件); else 新.push({ 路径: x.到, 条件: [x.条件] });
    }
    // 第一条上原有的别的条件留在第一条（字段权限、金额看不到只看它）
    const [头, ...尾] = 新.filter((关) => 关.条件.length);
    return { ...s, 关联: 头, 另关联: 尾.length ? 尾 : undefined };
  };
  return { 换, 说明: { 按什么认的: 认.map((x) => `按${x.路径 === 项 ? "客户" : "项目"}名「${x.值}」认的（您看得到的里面没有叫这个的${x.路径 === 项 ? "项目" : "客户"}，它是${x.路径 === 项 ? "客户" : "项目"}名）`).join("；") } };
}

/** 只凭一个项目名 / 客户名去查时用的那条关联和名字映射 */
async function 按名(路径: string, 值: string, 露客户: 名映射["露客户"], b: BusinessConfig, 字段 = 关联们[路径].到 === "项目" ? "名称" : "姓名") {
  const 关 = { 路径, 条件: [{ 字段, 运算: "包含" as const, 值 }] };
  const 映射: 名映射 = { 露客户, 人: new Map(), 部门: new Map(), 公海名字: new Map() };
  for (const x of 用到的公海名字({ 表: 关联们[路径].到, 条件: 关.条件 } as 查询规格, b)) 映射.公海名字!.set(公海名字键(x.表, x.列, x.值), await 公海名字例外(x.表, x.列, x.值));
  return { 关, 映射 };
}

const 客户段 = (关: NonNullable<查询规格["关联"]>, b: BusinessConfig, 映射: 名映射) =>
  编译({ 表: "客户", 条件: 关.条件, 取: 1 }, b, 映射).where as Prisma.CustomerWhereInput;

/**
 * 按项目名查回款，这个名字同时是一位看得到的客户、对上的项目却没有一个是他的：说清楚，别把别家的钱算给他。
 * 看不到的客户（含别线公海）当没有；项目是谁的，只写本来就看得到的客户名
 */
async function 不是这位客户的(们: NonNullable<查询规格["关联"]>[], 段: Prisma.ProjectWhereInput[], 项目们: 问到的["项目们"], 没列: number, userId: string, b: BusinessConfig, 口: AI口, 露客户: 名映射["露客户"]): Promise<问到的["不是这位客户的"]> {
  // 问的时候已经写明是哪位客户（「某客户的设备项目」）：项目里那个词碰巧也在别家客户名里，不用说
  if (们.some((关) => 关.条件.some((c) => 是客户名(关.路径, c)))) return;
  const 名们 = 们.flatMap((关) => 关.条件.filter((c) => 是项目名(关.路径, c)).map((c) => String(c.值).trim())).filter(Boolean);
  for (const 名 of 名们) {
    // 全称、简称任一含这个名都算这位客户（说明里叫客户用的就是简称优先）
    const [全称, 简称] = await Promise.all(["姓名", "简称"].map((字段) => 按名("项目回款.客户", 名, 露客户, b, 字段)));
    const 非别线 = await 非别线公海客户条件(userId);
    const 客 = { AND: [{ OR: [客户段(全称.关, b, 全称.映射), 客户段(简称.关, b, 简称.映射)] }, ...(非别线 ? [非别线] : [])] };
    if (!(await prisma.customer.count({ where: 客 }))) continue;
    if (await prisma.project.count({ where: 口.项目({ AND: [...段, { customer: { is: 客 } }] }) })) continue;
    const 有项目 = await prisma.project.count({ where: 口.项目({ AND: [{ customer: { is: 客 } }, ...(露客户 ? [露客户 as Prisma.ProjectWhereInput] : [])] }) });
    const 主 = [...new Set(项目们.map((p) => (p.客户 ? `客户「${p.客户}」` : "别的客户")))].join("、") + (没列 ? "等" : "");
    return { 名, 话: `这几笔是按项目名「${名}」对上的，项目属于${主}，不是客户「${名}」的，不能算成客户「${名}」的回款。` +
      (有项目 ? `客户「${名}」自己的回款要按客户名称另查一次。` : `客户「${名}」名下没有您看得到的项目，查不到他的回款。`) };
  }
}

/** 按项目名 / 客户名的几条关联，各自换成项目表上的一段 */
function 名下段(们: NonNullable<查询规格["关联"]>[], b: BusinessConfig, 映射: 名映射): Prisma.ProjectWhereInput[] {
  return 们.map((关) => {
    const 到 = 关联们[关.路径].到;
    const 编 = 编译({ 表: 到, 条件: 关.条件, 取: 1 }, b, 映射).where;
    // 项目表编译时会另加「不进统计」；回款不排那些项目，认名字也不能排，只取人写的这几条（用户给的条件排在最前）
    const w = 到 === "项目" ? { AND: (编.AND as Record<string, unknown>[]).slice(0, 关.条件.length) } : 编;
    return 到 === "项目" ? w : { customer: { is: w }, ...映射.露客户 };
  }) as Prisma.ProjectWhereInput[];
}

export type 问到的 = {
  /** 除了项目名 / 客户名，没带别的条件：查到 0 笔才敢说「没有」 */
  只按名: boolean;
  /** 不出总数、按项目分开给：按项目名问对上多个，或对上了不止一位客户 */
  分开: boolean;
  /** 超过上限没列出的项目个数 */
  没列: number;
  /** 客户 = 本来就看得到客户名的才有 */
  项目们: { id: string; 项目: string; 客户?: string; customerId: string; 阶段: string; 钱看不到: boolean }[];
  /** 项目名同时是别的一位客户的名字，只有项目回款有。话 = 给模型的说明；名 = 问的那个名字（程序直答用） */
  不是这位客户的?: { 名: string; 话: string };
};

const 按项目名筛 = (规格: 查询规格) => 各关联(规格).some((关) => 关.条件.some((c) => 关联们[关.路径].到 === "项目" && c.字段 === "名称" && 是指名(c)));
const 按客户名筛 = (规格: 查询规格) => 各关联(规格).some((关) => 关.条件.some((c) => 是客户名(关.路径, c)));
/** 问回款本来就会说的词：整个名字只由这些拼成的不认，不然问总数也会被退 */
const 普通词 = /回款|到账|收款|总共|一共|合计|总计|总额|金额|多少|本月|这个月|上个月|今年|去年|项目|客户|公司|订单|全部|所有/g;

/**
 * 查回款没按名字筛、原话里却点了一个看得到的项目 / 客户（模型漏带了）：不给数，让它带上条件再查。一轮只退一次（T-1245）。
 * 说了两个只带了一个的照带了的查，不退。名单只取看得到的项目和看得到名字的客户（公海打码的不比），退不退回试不出别人的名字在不在
 */
export async function 漏带名字(规格: 查询规格, ctx: { userId: string; 问题?: string; 回款退过?: boolean }, 口: AI口, 有页面范围: boolean) {
  const 问 = ctx.问题?.toLowerCase();
  if (!问 || ctx.回款退过 || 有页面范围 || 规格.表 !== "项目回款" || 按项目名筛(规格) || 按客户名筛(规格)) return null;
  const 行 = await prisma.project.findMany({ where: 口.项目(), select: { name: true, customerId: true, ownerId: true, pooledAt: true, customer: { select: 显名列 } } });
  const [在公海, 可见] = [await 在公海的客户们(行.map((p) => p.customerId)), await 看得到的客户(行.map((p) => p.customerId))];
  const 提到 = (名: string) => 名.length >= 2 && 名.replace(普通词, "").length >= 2 && 问.includes(名.toLowerCase());
  // 取最长的那个：短名字常是长名字的一截
  const 中 = 行.filter((p) => !在公海.has(p.customerId)).flatMap((p) => [
    { 字段: "项目名称", 名: p.name, 客户id: p.customerId },
    ...(露客户({ id: ctx.userId }, p, 可见) ? [p.customer.name, p.customer.shortName].map((名) => ({ 字段: "客户名称", 名: 名 ?? "", 客户id: p.customerId })) : []),
  ]).map((x) => ({ ...x, 名: x.名.trim() })).filter((x) => 提到(x.名)).sort((a, b) => b.名.length - a.名.length)[0];
  if (!中) return null;
  ctx.回款退过 = true;
  const 显 = (await 名字打码器(ctx.userId)).名(中.名, 中.客户id); // 这位看要打码的，话里不写全名
  const 条件 = 显 === 中.名 ? `「${中.字段}」包含「${中.名}」` : `「${中.字段}」包含原话里写的那个名字`;
  return { summary: "要带上条件再查", data: { 没给数: `原话里提到了「${显}」，这次查回款没有按它筛，所以没给数。带上条件${条件}再查一次；用户问的不是它（确实要全部的），就原样再查一次。不要直接回答，也不要说没有回款` } };
}

/** 按项目名 / 客户名查时，对上了哪几个看得到的项目；两样都没写 = undefined */
export async function 问到的项目(规格: 查询规格, userId: string, b: BusinessConfig, 口: AI口, 仅创: Parameters<typeof 仅创建人条件>[1], 映射: 名映射): Promise<问到的 | undefined> {
  const 们 = 各关联(规格);
  const 按项目名 = 按项目名筛(规格);
  if (!按项目名 && !按客户名筛(规格)) return undefined;
  const 段 = 名下段(们, b, 映射);
  const 非别线 = await 非别线公海客户条件(userId); // 客户在别线公海、不是本人负责的项目不进分项、几个项目的合计（T-1388）
  const where = 口.项目({ AND: [...段, ...(非别线 ? [项目客户挡(非别线, userId)] : [])] });
  const 行 = await prisma.project.findMany({ where, select: { id: true, name: true, phase: true, customerId: true, ownerId: true, pooledAt: true, customer: { select: 显名列 } }, orderBy: [{ name: "asc" }, { id: "asc" }], take: 最多项目 });
  const 藏 = 仅创.size ? new Set((await prisma.project.findMany({ where: { AND: [where, 仅创建人条件({ id: userId }, 仅创)] }, select: { id: true } })).map((p) => p.id)) : new Set<string>();
  const [在公海, 可见] = [await 在公海的客户们(行.map((p) => p.customerId)), await 看得到的客户(行.map((p) => p.customerId))];
  // 只列得下一部分时，有几位客户要按全部对上的项目数，不能只看列出的这些
  const 满 = 行.length === 最多项目;
  const 总 = 满 ? await prisma.project.count({ where }) : 行.length;
  const 客户们 = 满 ? await prisma.project.findMany({ where, select: { customerId: true }, distinct: ["customerId"], take: 2 }) : 行;
  const 项目们 = 行.map((p) => ({ id: p.id, 项目: 公海名打码(p.name, 在公海.has(p.customerId)), ...(露客户({ id: userId }, p, 可见) ? { 客户: 公海名打码(客户显名(p.customer), 在公海.has(p.customerId)) } : {}), customerId: p.customerId, 阶段: p.phase, 钱看不到: 藏.has(p.id) }));
  const 别认错 = 规格.表 === "项目回款" && 行.length ? await 不是这位客户的(们, 段, 项目们, 总 - 行.length, userId, b, 口, 映射.露客户) : undefined;
  return {
    只按名: !规格.条件.length,
    分开: 总 > 1 && (按项目名 || new Set(客户们.map((p) => p.customerId)).size > 1),
    没列: 总 - 行.length,
    项目们,
    ...(别认错 ? { 不是这位客户的: 别认错 } : {}),
  };
}
