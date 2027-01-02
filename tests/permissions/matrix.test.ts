/**
 * 企业版「角色 × 接口」权限枚举（2026-10-29）：自动扫出全部 route.ts 的每个 HTTP 方法、全部 "use server" 文件导出的动作，
 * 按 未登录 / 销售 / 市场 / 经理 / 老板 五种身份各调一遍，结果和 expected.json 逐格比对。
 *
 * - 扫出来、表里没有 → 红：新加接口要补表；表里有、代码里没了 → 红：删掉那一行
 * - 未登录必须 401（或跳登录 / 登出）；明确公开的写「公开」+ 理由；整条在企业版里关着（五种身份都 404 / 都 403）的也算拒
 * - 应拒绝的身份写 "403"；实际拿到 400（参数错先于权限判断）的写 "400" 并写「注」；按现状放行但其实越权的写「bug」
 * - 「允许」= 过了权限门：真放行，或者权限门之后参数不对（这里传的都是空参数、不存在的编号，多数会走到参数错）
 *
 * 调用方式：直接 import 路由处理器和动作，会话票走 crm_session（next/headers 和 NextRequest 两条路都带上），
 * 用拷出来的一份临时库；fetch、DNS、发信、控制面库都 mock 成一碰就抛，绝不连网。不起 next 服务器。
 *
 * 重录表：PERM_TABLE=write npx vitest run tests/permissions/matrix.test.ts
 * （按实际结果重写各格，已有的「公开」「注」「bug」和写成 "400" 的格保留；PERM_DUMP=<文件> 另存每格的原始文案，审表用）
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-perm-enum-"));
  const 源 = path.resolve(__dirname, "../../prisma/test.db");
  fs.copyFileSync(源, path.join(dir, "P.db"));
  if (fs.existsSync(`${源}-wal`)) fs.copyFileSync(`${源}-wal`, path.join(dir, "P.db-wal"));
  // 附件、同步、工作区目录都跟着临时目录走：被测动作就算写文件也写不到仓库里
  process.env.DATABASE_URL = `file:${path.join(dir, "P.db")}`;
  process.env.WORKSPACE_DIR = path.join(dir, "ws");
  process.env.SYNC_DIR = path.join(dir, "sync");
  process.env.ATTACH_DIR = path.join(dir, "attach");
  process.env.CRM_ENTERPRISE = "1";
  // 切换视图开关默认开（11-12 第二轮）：对照表按开着时谁能用来记，别让外面设的 =0 带进来
  delete process.env.CRM_ENT_VIEW_AS;
  delete process.env.DESKTOP_LOCAL;
  delete process.env.CRM_DATA_DIR;
  delete process.env.MULTI_TENANT;
  delete process.env.CRM_DEMO_SWITCH;
  return { dir, 票: undefined as string | undefined };
});
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "P.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (n === "crm_session" && 临时.票 ? { value: 临时.票 } : undefined),
    getAll: () => (临时.票 ? [{ name: "crm_session", value: 临时.票 }] : []),
    has: (n: string) => n === "crm_session" && !!临时.票,
    set: () => {},
    delete: () => {},
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
// 不连网：发信、DNS、控制面库一碰就抛；fetch 在下面 stubGlobal
const 不许连网 = vi.hoisted(() => (what: string) => () => {
  throw new Error(`测试里不许连网：${what}`);
});
vi.mock("nodemailer", () => ({ default: { createTransport: 不许连网("nodemailer") }, createTransport: 不许连网("nodemailer") }));
vi.mock("node:dns/promises", async (orig) => {
  const 真 = await orig<typeof import("node:dns/promises")>();
  const 拒 = async () => Promise.reject(new Error("测试里不许连网：DNS"));
  return { ...真, default: { ...真, lookup: 拒, resolveMx: 拒, resolve: 拒, resolve4: 拒, resolve6: 拒 }, lookup: 拒, resolveMx: 拒, resolve: 拒, resolve4: 拒, resolve6: 拒 };
});

import { SignJWT } from "jose";
import { NextRequest } from "next/server";
import { defaultClient as raw } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/biz-core/rules";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 入参表, 财务夹具, 夹具, 验证夹具, 字典夹具, 放回夹具, 关联客户夹具, 交接夹具, 离职交接夹具, 公海夹具, 删除夹具, 错线夹具, 类别夹具, 类别原文, 审核夹具 } from "./matrix-args";
import { 指纹 } from "@/lib/biz-core/ai-judge";

vi.stubGlobal("fetch", async (u: unknown) => {
  throw new Error(`测试里不许连网：fetch ${String(u).slice(0, 80)}`);
});

const 身份们 = ["未登录", "销售", "市场", "经理", "老板"] as const;
type 身份 = (typeof 身份们)[number];
type 格 = "允许" | "400" | "401" | "403" | "404";
type 实际 = "放行" | "400" | "401" | "403" | "404" | "超时";
type 条目 = Partial<Record<身份, 格>> & { 公开?: string; 注?: string; bug?: string; 用例?: Record<string, Partial<Record<身份, 格>> & { 注?: string }> };

/** 一个入口的一组入参（C-2）：名 = null 表示旧写法（单组）；设置 = 调这一组前临时写的 Setting（入口级 + 用例级合并，用例覆盖） */
type 一组 = { 名: string | null; 入参: unknown[] | undefined; 设置: Record<string, unknown> };
function 取用例(键: string): 一组[] {
  const e = 入参表[键];
  if (e === undefined) return [{ 名: null, 入参: undefined, 设置: {} }];
  if (Array.isArray(e)) return [{ 名: null, 入参: e, 设置: {} }];
  if (e.cases) return e.cases.map((c) => ({ 名: c.name, 入参: c.args, 设置: { ...e.settings, ...c.settings } }));
  return [{ 名: null, 入参: e.args ?? [], 设置: e.settings ?? {} }];
}
/** 逐组的行键：旧写法 = 入口键；有用例 = 入口键 + 〔用例名〕（只在录到 / 录扩展这两张内部表里用） */
const 行键of = (键: string, 名: string | null) => (名 === null ? 键 : `${键}〔${名}〕`);

/** 五种身份是谁。业务角色照企业版组织里的写法：销售 sales、市场 marketing_mgr、经理 sales_mgr；老板是 ADMIN 账号 + 业务角色总管理（11-01 起权限只认业务角色） */
const 人: Record<Exclude<身份, "未登录">, { id: string; role: string; bizRole: string | null; managerId: string | null; line?: string }> = {
  销售: { id: "p_sales", role: "SALES", bizRole: "sales", managerId: "p_mgr", line: "内贸" },
  市场: { id: "p_mkt", role: "SALES", bizRole: "marketing_mgr", managerId: "p_boss" },
  经理: { id: "p_mgr", role: "MANAGER", bizRole: "sales_mgr", managerId: "p_boss", line: "内贸" },
  老板: { id: "p_boss", role: "ADMIN", bizRole: "director", managerId: null },
};
/** 生成器（PERM_GEN）才多测的身份：matrix.generated.json 里多出的列；只读管理员、渠道运营两列 expected.json 不动，组合身份只比点名格子。只读管理员 = ADMIN 账号 + 业务角色 admin；渠道运营 = SALES 账号 + channel_ops */
const 扩展身份们 = ["只读管理员", "渠道运营", "管理员兼销售", "管理员兼销售管理设线", "管理员兼教练", "管理员兼销售只看某人", "条线总管理"] as const;
/** 管理员兼其他业务角色（P2 3.1b，并集原则）：bizRole 写成逗号串 "admin,sales"；line = 业务线；只看 = 设了「只看某人」指向 p_sales */
type 人档 = { id: string; role: string; bizRole: string | null; managerId: string | null; line?: string | null; 只看?: string };
const 扩展人: Record<(typeof 扩展身份们)[number], 人档> = (process.env.PERM_GEN || process.env.PERM_EXPECT === "generated")
  ? {
      只读管理员: { id: "p_ro", role: "ADMIN", bizRole: "admin", managerId: null },
      渠道运营: { id: "p_chops", role: "SALES", bizRole: "channel_ops", managerId: "p_boss" },
      管理员兼销售: { id: "p_a_s", role: "ADMIN", bizRole: "admin,sales", managerId: null },
      管理员兼销售管理设线: { id: "p_a_m", role: "ADMIN", bizRole: "admin,sales_mgr", managerId: null, line: "外贸" },
      管理员兼教练: { id: "p_a_c", role: "ADMIN", bizRole: "admin,coach", managerId: null },
      管理员兼销售只看某人: { id: "p_a_w", role: "ADMIN", bizRole: "admin,sales", managerId: null, 只看: "p_sales" },
      // 条线总管理 = 真实成员（进组织表）、业务角色总管理、业务线和销售（p_sales）同一条；不是 ADMIN、不是只读管理员、不兼销售管理
      条线总管理: { id: "p_line_dir", role: "SALES", bizRole: "director", managerId: "p_boss", line: "内贸" },
    }
  : ({} as never);
const 票们 = new Map<身份 | (typeof 扩展身份们)[number], string | undefined>();

const 表文件 = path.resolve(__dirname, "expected.json");
const 写表 = process.env.PERM_TABLE === "write";

// ---------- 扫描 ----------
const 源根 = path.resolve(__dirname, "../../src");
const 走 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? 走(path.join(d, e.name)) : [path.join(d, e.name)]));
const 全部文件 = 走(源根).filter((f) => !f.includes(`${path.sep}generated${path.sep}`));
const 方法们 = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
/** 文件第一条语句是 "use server"（前面只许有注释） */
const 是动作文件 = (f: string) => /\.tsx?$/.test(f) && /^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/.test(fs.readFileSync(f, "utf8"));
const 路由文件们 = 全部文件.filter((f) => path.basename(f) === "route.ts" && f.startsWith(path.join(源根, "app")));
const 动作文件们 = 全部文件.filter(是动作文件);

/** app/api/attachments/[id]/route.ts → /api/attachments/[id]；路由组 (app) 不进网址 */
const 网址of = (f: string) => "/" + path.relative(path.join(源根, "app"), path.dirname(f)).split(path.sep).filter((s) => !/^\(.*\)$/.test(s)).join("/");
const 实际网址 = (p: string) => p.replace(/\[\.\.\.[^\]]+\]/g, "不存在/x").replace(/\[[^\]]+\]/g, "不存在");
const 参数们 = (p: string) => {
  const o: Record<string, string | string[]> = {};
  for (const m of p.matchAll(/\[(\.\.\.)?([^\]]+)\]/g)) o[m[2]] = m[1] ? ["不存在", "x"] : "不存在";
  return o;
};

type 被测 = { 键: string; 文件: string; 调: (入参?: unknown[]) => Promise<unknown>; 是路由: boolean };
const 被测们: 被测[] = [];
for (const f of 路由文件们) {
  const mod = (await import(f)) as Record<string, unknown>;
  const 址 = 网址of(f);
  for (const m of 方法们) {
    const h = mod[m];
    if (typeof h !== "function") continue;
    被测们.push({
      键: `${m} ${址}`,
      文件: path.relative(path.resolve(源根, ".."), f),
      是路由: true,
      调: () => {
        const 头 = new Headers({ "content-type": "application/json", "user-agent": "vitest" });
        if (临时.票) 头.set("cookie", `crm_session=${临时.票}`);
        const req = new NextRequest(`http://localhost${实际网址(址)}`, { method: m, headers: 头, body: m === "GET" || m === "HEAD" ? undefined : "{}" });
        return (h as (r: NextRequest, c: unknown) => Promise<unknown>)(req, { params: Promise.resolve(参数们(址)) });
      },
    });
  }
}
for (const f of 动作文件们) {
  const mod = (await import(f)) as Record<string, unknown>;
  const 相对 = path.relative(源根, f).split(path.sep).join("/");
  for (const [名, fn] of Object.entries(mod)) {
    if (typeof fn !== "function") continue;
    被测们.push({
      键: `动作 ${相对}#${名}`,
      文件: path.relative(path.resolve(源根, ".."), f),
      是路由: false,
      // 参数一律给空表单：取字段拿到 null，当字符串用会报错，当编号查库查不到——都算参数错，不会误放行
      // 入参表（matrix-args.ts）里登记过的动作改用合法位置参数，才走得到权限判断（B2-8b）
      调: (入参) => (fn as (...a: unknown[]) => Promise<unknown>)(...(入参 ?? Array.from({ length: Math.max(fn.length, 1) }, () => new FormData()))),
    });
  }
}
被测们.sort((a, b) => a.键.localeCompare(b.键));

// ---------- 归类 ----------
const 未登录文案 = /未登录|请先登录|登录已?(过期|失效)|重新登录|unauthori[sz]ed/i;
const 关着文案 = /只有桌面端|桌面端才|只在桌面端|托管版|没有开|没开|不提供|未开启|没有启用|这个部署|本地模式|当前部署没有|NOT_FOUND|多租户|不对外/i;
const 拒绝文案 = /FORBIDDEN|无权|没有权限|权限不够|只有.{0,24}(能|可以|才|有权)|仅.{0,12}(能|可)|不能(给|改|看|删|操作|管)|不是你的|不归你/i;
const 按文案 = (msg: string): 实际 => (未登录文案.test(msg) ? "401" : 关着文案.test(msg) ? "404" : 拒绝文案.test(msg) ? "403" : "400");
const 跳登录 = (url: string) => /^(https?:\/\/[^/]+)?\/(login|api\/auth\/logout)(\b|$)/.test(url);

type 记录 = { 实际: 实际; 细节: string };
function 归类错误(e: unknown): 记录 {
  const digest = e && typeof e === "object" && "digest" in e ? String((e as { digest: unknown }).digest) : "";
  if (digest.startsWith("NEXT_REDIRECT")) {
    const url = digest.split(";")[2] ?? "";
    return { 实际: 跳登录(url) ? "401" : "放行", 细节: `跳转 ${url}` };
  }
  const 码 = /^NEXT_HTTP_ERROR_FALLBACK;(\d+)/.exec(digest)?.[1];
  if (码) return { 实际: 码 === "401" ? "401" : 码 === "403" ? "403" : 码 === "404" ? "404" : "400", 细节: digest };
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.startsWith("测试里不许连网") || msg.startsWith("控制面库不该被碰")) return { 实际: "400", 细节: `【挡住】${msg}` };
  // 参数类型不对时 Prisma 的报错里带着一段源码，别让源码里的字眼（「无权」「NOT_FOUND」）冒充拒绝
  if (/Invalid `\S+\(\)` invocation/.test(msg)) return { 实际: "400", 细节: `抛 Prisma 参数错 ${msg.split("\n").find((l) => l.includes("invocation"))?.trim().slice(0, 120) ?? ""}` };
  return { 实际: 按文案(msg), 细节: `抛 ${msg.replace(/\s+/g, " ").slice(0, 160)}` };
}
async function 归类返回(v: unknown, 是路由: boolean): Promise<记录> {
  if (是路由 && v instanceof Response) {
    const s = v.status;
    const 位 = v.headers.get("location") ?? "";
    let 文 = "";
    try {
      if (s >= 400) 文 = (await v.clone().text()).slice(0, 120);
    } catch {
      /* 流 */
    }
    // 流式接口（AI 问答）一律先回 200，认人在流里：读到最后那条 result 才知道是放行还是被拒
    if (s === 200 && (v.headers.get("content-type") ?? "").includes("event-stream")) {
      const 全文 = await Promise.race([v.text(), new Promise<string>((r) => setTimeout(() => r(""), 4000))]);
      const 结果 = 全文.split("\n").filter((l) => l.startsWith("data: ")).map((l) => { try { return JSON.parse(l.slice(6)) as Record<string, unknown>; } catch { return {}; } }).filter((x) => x.type === "result").pop();
      if (结果 && 结果.ok === false) return { 实际: 按文案(String(结果.error ?? "")), 细节: `流 ${String(结果.error ?? "").slice(0, 160)}` };
      return { 实际: "放行", 细节: `流 ${全文.slice(0, 120)}` };
    }
    if (s >= 300 && s < 400) return { 实际: 跳登录(位) ? "401" : "放行", 细节: `${s} → ${位}` };
    if (s === 401 || s === 403 || s === 404) return { 实际: String(s) as 实际, 细节: `${s} ${文}` };
    return { 实际: s < 300 ? "放行" : "400", 细节: `${s} ${文}` };
  }
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    const 文 = [o.error, o.message, o.msg, o.reason].find((x) => typeof x === "string" && x) as string | undefined;
    if (o.status === 401 || o.status === 403 || o.status === 404) return { 实际: String(o.status) as 实际, 细节: `回 status ${o.status} ${文 ?? ""}` };
    if (o.ok === false || (typeof o.error === "string" && o.error)) {
      if (!文) return { 实际: "400", 细节: `回 ${JSON.stringify(o).slice(0, 120)}（不带文案）` };
      return { 实际: 按文案(文), 细节: `回 ${文.slice(0, 160)}` };
    }
  }
  return { 实际: "放行", 细节: `回 ${(JSON.stringify(v) ?? String(v)).slice(0, 120)}` };
}
/** 400 的原因分类（B2-8 第 7 条，只记录、不改判定）：挡住 / 看不到 / Prisma 参数错 / 参数错 / 其他 */
function 原因分类(r: { 实际: string; 细节: string }): string | undefined {
  if (r.实际 !== "400") return undefined;
  if (r.细节.startsWith("【挡住】")) return "挡住";
  // 可见性门挡住（看不到 / 找不到 / 无权查看）：和「参数错」分开单列，按报错文案判
  if (/看不到|找不到|不存在或无权|无权查看/.test(r.细节)) return "看不到";
  if (r.细节.startsWith("抛 Prisma 参数错")) return "Prisma 参数错";
  if (/^(400|422) /.test(r.细节) || /^(抛|回) (?!\{)/.test(r.细节)) return "参数错";
  return "其他";
}
async function 调一次(t: 被测, 谁: 身份 | (typeof 扩展身份们)[number], 组: 一组): Promise<记录> {
  await 恢复基线();
  const 要夹具 = t.键 in 入参表;
  if (要夹具) await 种夹具();
  // 财务入口另种一份待审变更、一张待开申请（只给它们：别的入口见了财务记录会被拦）。项目删掉时一起级联删
  if (要夹具 && t.键.includes("/finance/")) await 种财务夹具();
  if (/#审核(通过|驳回)交接$/.test(t.键)) await 种审核夹具();
  if (/\/(delete-request-actions|reason-class-actions|line-fix-actions)/.test(t.键)) await 种删除和归类();
  // undoDetachContact：先按 detachContact 真写入的形状造一条未归属行（拆出人 = 销售 p_sales），调用才走到「客户事项挡」；清夹具时按 id 删
  if (t.键.endsWith("#undoDetachContact")) {
    await raw.contact.deleteMany({ where: { id: 夹具.联系人 } });
    await raw.unassignedContact.create({ data: { id: 夹具.联系人, name: "测试联系人", fromCustomerId: 夹具.客户, fromCustomerName: "夹具客户", wasPrimary: false, ownerId: "p_sales" } });
  }
  // 入口 / 用例带 settings：调前写、调完还原（只影响这一次调用）
  const 有设置 = Object.keys(组.设置).length > 0;
  if (有设置) {
    for (const [k, v] of Object.entries(组.设置)) await 存设置(k, v);
    invalidateSettingsCache();
    忘掉企业版范围();
    await 重读能力(); // 能力开关另有 3 秒缓存，不重读这一组的开关不生效
  }
  临时.票 = 票们.get(谁);
  let 计时: ReturnType<typeof setTimeout> | undefined;
  try {
    const v = await Promise.race([t.调(组.入参), new Promise<"超时">((r) => (计时 = setTimeout(() => r("超时"), 5000)))]);
    if (v === "超时") return { 实际: "超时", 细节: "5 秒没回" };
    return await 归类返回(v, t.是路由);
  } catch (e) {
    return 归类错误(e);
  } finally {
    clearTimeout(计时);
    临时.票 = undefined;
    if (要夹具) await 清夹具();
    if (有设置) {
      await 基线设置();
      await 重读能力();
    }
  }
}
/** 实际结果符不符合表里这一格 */
const 符合 = (期: 格 | undefined, 实: 实际) => (期 === "允许" ? 实 === "放行" || 实 === "400" : 期 === 实);

// ---------- 库 ----------
const 重读能力 = async () => {
  清能力缓存();
  await 载入能力开关();
};
const 存设置 = (key: string, v: unknown) => raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
/** 每一次调用前都把人、组织、设置拉回原样：前一个身份真放行了改了什么，也影响不到后一个 */
async function 恢复基线() {
  // detachContact 真放行后留下的未归属行（id = 联系人 id）：按 id 删，undoDetach 各格不依赖执行顺序
  await raw.unassignedContact.deleteMany({ where: { id: { in: [夹具.联系人, 放回夹具.联系人] } } });
  for (const [名, u] of Object.entries({ ...人, ...扩展人 })) {
    const data = { email: `${u.id}@x.com`, name: 名, password: "x", role: u.role, active: true };
    await raw.user.upsert({ where: { id: u.id }, update: data, create: { id: u.id, ...data } });
  }
  for (const u of Object.values({ ...人, ...扩展人 })) {
    // 老板不进组织表：ADMIN 账号本来就是老板（推业务角色 推成 director）
    if (!u.bizRole) {
      await raw.entMember.deleteMany({ where: { userId: u.id } });
      continue;
    }
    const data = { bizRole: u.bizRole, managerId: u.managerId, dottedManagerId: null, deptId: null, line: (u as 人档).line ?? null };
    await raw.entMember.upsert({ where: { userId: u.id }, update: data, create: { userId: u.id, ...data } });
  }
  await 基线设置();
}
/** 设置拉回基线：清空，再写回两条默认开着的规则 */
async function 基线设置() {
  await raw.$executeRawUnsafe(`DELETE FROM "Setting"`);
  await 存设置(规则.按组织看客户.key, true);
  await 存设置(规则.线索分配.key, true);
  const 只看们 = Object.fromEntries(Object.values(扩展人).filter((u) => u.只看).map((u) => [u.id, u.只看]));
  if (Object.keys(只看们).length) await 存设置(只看某人键, 只看们);
  invalidateSettingsCache();
  忘掉企业版范围();
}

/** 入参表登记过的入口调用前种一组固定夹具、调完清掉：客户 / 联系人 / 待办 / 项目，负责人都是销售（B2-8b） */
async function 种夹具() {
  await 清夹具();
  await raw.customer.create({ data: { id: 夹具.客户, name: "夹具客户", phone: "13800000000", salesOwnerId: "p_sales" } });
  await raw.customer.create({ data: { id: 关联客户夹具.加, name: "夹具客户关联加", phone: "13800000001", salesOwnerId: "p_sales" } });
  await raw.customer.create({ data: { id: 关联客户夹具.解, name: "夹具客户关联解", phone: "13800000002", salesOwnerId: "p_sales" } });
  await raw.contact.create({ data: { id: 夹具.联系人, name: "夹具联系人", customerId: 夹具.客户 } });
  await raw.task.create({ data: { id: 夹具.待办, title: "夹具待办", customerId: 夹具.客户, ownerId: "p_sales" } });
  await raw.project.create({ data: { id: 夹具.项目, name: "夹具项目", customerId: 夹具.客户, ownerId: "p_sales", creatorId: "p_sales" } });
  await raw.entProjectNote.create({ data: { id: 夹具.进程, projectId: 夹具.项目, kind: "下一步", content: "夹具进程", node: "潜客培育", ownerId: "p_sales", occurredAt: new Date(0) } });
  await raw.projectCustomer.create({ data: { projectId: 夹具.项目, customerId: 关联客户夹具.解 } });
  await raw.contact.create({ data: { id: 放回夹具.联系人, name: "夹具联系人池", phone: "13900000000", customerId: 夹具.客户 } });
  await raw.project.create({ data: { id: 放回夹具.项目, name: "夹具项目池", customerId: 夹具.客户, contactId: 放回夹具.联系人, ownerId: "p_sales", creatorId: "p_sales" } });
  // B2-8h：一笔待确认的转让交接（客户单独造一位，不和共用的 c_perm 搅在一起）
  await raw.customer.create({ data: { id: 交接夹具.客户, name: "夹具客户交接", phone: "13800000003", salesOwnerId: 交接夹具.发起 } });
  await raw.entHandover.create({ data: { id: 交接夹具.id, kind: "转让", fromUserId: 交接夹具.发起, toUserId: 交接夹具.接手, byUserId: 交接夹具.发起, customerIds: JSON.stringify([交接夹具.客户]), counts: JSON.stringify({ 客户: 1 }) } });
  // 离职交接两笔：离职成员 = 停用账号 + 手填直属上级（上级线 = 经理，别线 = 市场）；发起人 = 各自的上级，接手人 = 销售
  for (const o of Object.values(离职交接夹具)) {
    await raw.user.create({ data: { id: o.离职人, email: `${o.离职人}@x.com`, name: o.离职人, password: "x", role: "SALES", active: false } });
    await raw.entMember.create({ data: { userId: o.离职人, bizRole: "sales", managerId: o.上级, dottedManagerId: null, deptId: null, line: null } });
    await raw.entHandover.create({ data: { id: o.id, kind: "离职", fromUserId: o.离职人, toUserId: o.接手, byUserId: o.上级, customerIds: "[]", counts: JSON.stringify({ 客户: 0 }) } });
  }
  // B2-8i：客户公海里的一位客户（公海行 + 原负责人销售）
  await raw.customer.create({ data: { id: 公海夹具.客户, name: "夹具客户公海", phone: "13800000004", salesOwnerId: "p_sales" } });
  await raw.customerPool.create({ data: { customerId: 公海夹具.客户 } });
  // B2-8c：线索验证各状态的项目（另造，不动 pj_perm）+ 字典项（回收原因 / 无效原因）
  for (const v of 验证夹具) {
    await raw.project.create({ data: { id: v.id, name: `夹具项目${v.id}`, customerId: 夹具.客户, ownerId: "p_sales", creatorId: v.创建人 ?? "p_sales", phase: "线索", node: "线索验证" } });
    if (v.待) await raw.entLeadVerify.create({ data: { projectId: v.id, pending: v.待, verdict: "初验无效", verifiedById: "p_sales" } });
  }
  for (const d of 字典夹具) await raw.entDictItem.create({ data: { kind: d.kind, name: d.name } });
}
async function 种财务夹具() {
  await raw.entContractChange.create({ data: { id: 财务夹具.变更, projectId: 夹具.项目, kind: "补充协议", newAmount: 1, newCurrency: "CNY", reason: "测试", byUserId: "p_sales" } });
  await raw.entShipment.create({ data: { id: 财务夹具.发货, projectId: 夹具.项目, status: "待备货" } });
  await raw.entInvoiceRequest.create({ data: { id: 财务夹具.申请, projectId: 夹具.项目, title: "测试抬头", invoiceKind: "普票", amount: 1, currency: "CNY", byUserId: "p_sales" } });
}
/** 待审核的转让交接（清夹具 一并清） */
async function 种审核夹具() {
  await raw.customer.create({ data: { id: 审核夹具.客户, name: "夹具客户审核", phone: "13800000007", salesOwnerId: 审核夹具.发起 } });
  await raw.entHandover.create({ data: { id: 审核夹具.id, kind: "转让", status: "待审核", reviewerId: 审核夹具.审核, fromUserId: 审核夹具.发起, toUserId: 审核夹具.接手, byUserId: 审核夹具.发起, customerIds: JSON.stringify([审核夹具.客户]), counts: JSON.stringify({ 客户: 1 }) } });
}
/** 删除申请、分错业务线、原因类别几类入口的夹具（清夹具 一并清） */
async function 种删除和归类() {
  for (const id of [错线夹具.没报, 错线夹具.已报]) {
    await raw.customer.create({ data: { id, name: `夹具客户${id}`, phone: "", salesOwnerId: "p_sales", bizLine: "内贸" } });
    await raw.project.create({ data: { id: `p_${id}`, name: `夹具项目${id}`, customerId: id, ownerId: "p_sales", creatorId: "p_sales", bizLine: "内贸" } });
  }
  await raw.entLineFix.create({ data: { id: 错线夹具.申请, customerId: 错线夹具.已报, projectId: `p_${错线夹具.已报}`, customerName: "夹具", fromLine: "内贸", toLine: "外贸", byUserId: "p_sales", reason: "测试" } });
  await raw.customer.create({ data: { id: 删除夹具.待申请, name: "夹具客户待申请删除", phone: "13800000005", salesOwnerId: "p_sales" } });
  await raw.customer.create({ data: { id: 删除夹具.已申请, name: "夹具客户已申请删除", phone: "13800000006", salesOwnerId: "p_sales" } });
  await raw.entDeleteRequest.create({ data: { id: 删除夹具.申请, batchId: "perm", kind: "customer", targetId: 删除夹具.已申请, targetName: "夹具客户已申请删除", customerId: 删除夹具.已申请, byUserId: "p_sales", reason: "测试客户重复建了两次需要删掉一个" } });
  for (const c of 类别夹具) {
    await raw.project.create({ data: { id: c.项目, name: `夹具项目${c.项目}`, customerId: 夹具.客户, ownerId: "p_sales", creatorId: "p_sales" } });
    await raw.entLeadVerify.create({ data: { projectId: c.项目, invalidReason: 类别原文 } });
    await raw.entReasonClass.create({ data: { source: "判无效", sourceId: c.项目, hash: 指纹(类别原文), status: "待确认", aiCategory: "重复线索", authorId: c.写的人 } });
  }
}
async function 清夹具() {
  await raw.entDeleteRequest.deleteMany();
  await raw.entLineFix.deleteMany();
  await raw.project.deleteMany({ where: { customerId: { in: [错线夹具.没报, 错线夹具.已报] } } });
  await raw.entReasonClass.deleteMany();
  await raw.unassignedContact.deleteMany({ where: { id: { in: [夹具.联系人, 放回夹具.联系人] } } });
  await raw.entHandover.deleteMany({ where: { id: { in: [交接夹具.id, 审核夹具.id, ...Object.values(离职交接夹具).map((o) => o.id)] } } });
  await raw.entMember.deleteMany({ where: { userId: { in: Object.values(离职交接夹具).map((o) => o.离职人) } } });
  await raw.user.deleteMany({ where: { id: { in: Object.values(离职交接夹具).map((o) => o.离职人) } } });
  await raw.projectCustomer.deleteMany({ where: { projectId: 夹具.项目 } });
  await raw.project.deleteMany({ where: { id: { in: [夹具.项目, 放回夹具.项目, ...验证夹具.map((v) => v.id), ...类别夹具.map((c) => c.项目)] } } });
  await raw.entDictItem.deleteMany({ where: { OR: 字典夹具.map((d) => ({ kind: d.kind, name: d.name })) } });
  await raw.task.deleteMany({ where: { id: 夹具.待办 } });
  await raw.contact.deleteMany({ where: { customerId: 夹具.客户 } });
  await raw.customer.deleteMany({ where: { id: { in: [错线夹具.没报, 错线夹具.已报, 删除夹具.待申请, 删除夹具.已申请, 公海夹具.客户, 交接夹具.客户, 审核夹具.客户, 夹具.客户, 关联客户夹具.加, 关联客户夹具.解] } } });
}

// ---------- 表 ----------
type 表 = { 说明: string[]; 接口: Record<string, 条目>; 组合身份期望?: Record<string, Partial<Record<(typeof 扩展身份们)[number], 格>>> };
const 读表 = (): 表 => (fs.existsSync(表文件) ? JSON.parse(fs.readFileSync(表文件, "utf8")) : { 说明: [], 接口: {} });
/** 契约测试（matrix-generated.test.ts）把 PERM_EXPECT 设成 generated：期望改读生成的矩阵（放行 → 允许，其余照写），逐格断言同一套调用 */
type 生成原型 = { 动作: Record<string, Record<string, string> & { 用例?: Record<string, Record<string, string>> }> };
const 生成原: 生成原型 | undefined = process.env.PERM_EXPECT === "generated" ? (JSON.parse(fs.readFileSync(path.resolve(__dirname, "matrix.generated.json"), "utf8")) as 生成原型) : undefined;
const 读生成表 = (): 表 => {
  const g = 生成原!;
  const 接口: Record<string, 条目> = {};
  for (const [k, row] of Object.entries(g.动作)) {
    const 格们 = (r: Record<string, string>) => Object.fromEntries(身份们.map((s) => [s, r[s] === "放行" ? "允许" : r[s]]));
    const 用例们 = (row as unknown as { 用例?: Record<string, Record<string, string>> }).用例;
    接口[k] = (用例们 ? { 用例: Object.fromEntries(Object.entries(用例们).map(([n, r]) => [n, 格们(r)])) } : 格们(row)) as 条目;
  }
  return { 说明: [], 接口, 组合身份期望: 读表().组合身份期望 };
};
const 用生成表 = process.env.PERM_EXPECT === "generated";
const 期望表 = 用生成表 ? 读生成表() : 读表();
const 录到 = new Map<string, Record<身份, 记录>>();
const 录扩展 = new Map<string, Record<string, 记录>>();

/** 一行一条，方便看 diff */
function 写出(t: 表) {
  const 行 = Object.keys(t.接口)
    .sort((a, b) => a.localeCompare(b))
    .map((k) => {
      const e = t.接口[k];
      const 有序: Record<string, unknown> = {};
      for (const s of 身份们) 有序[s] = e[s];
      for (const x of ["公开", "注", "bug"] as const) if (e[x]) 有序[x] = e[x];
      if (e.用例) 有序.用例 = e.用例;
      return `    ${JSON.stringify(k)}: ${JSON.stringify(有序)}`;
    });
  const 组合 = t.组合身份期望 ? `,\n  "组合身份期望": {\n${Object.entries(t.组合身份期望).map(([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(",\n")}\n  }` : "";
  fs.writeFileSync(表文件, `{\n  "说明": ${JSON.stringify(t.说明, null, 2).replace(/\n/g, "\n  ")},\n  "接口": {\n${行.join(",\n")}\n  }${组合}\n}\n`);
}

beforeAll(async () => {
  for (const t of ["AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await 恢复基线();
  const 密钥 = new TextEncoder().encode(readSecret());
  票们.set("未登录", undefined);
  for (const [名, u] of Object.entries({ ...人, ...扩展人 })) 票们.set(名 as 身份, await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(u.id).setIssuedAt().setExpirationTime("1h").sign(密钥));
}, 60_000);

afterAll(async () => {
  // 矩阵生成器（scripts/perm-matrix-gen.mjs）用：按现行代码的实际判定，把每个动作 × 身份的结果原样写到 PERM_GEN 指的文件，不动 expected.json
  if (process.env.PERM_GEN && 录到.size > 0) {
    type 一行 = { 实际: Record<string, string>; 细节: Record<string, string>; 原因: Record<string, string> };
    const 出: Record<string, { 文件: string } & Partial<一行> & { 用例?: Record<string, 一行> }> = {};
    const 行of = (各: Record<身份, 记录>, 扩?: Record<string, 记录>): 一行 => ({
      实际: { ...Object.fromEntries(身份们.map((s) => [s, 各[s].实际])), ...Object.fromEntries(Object.entries(扩 ?? {}).map(([s, r]) => [s, r.实际])) },
      细节: Object.fromEntries(身份们.map((s) => [s, 各[s].细节.slice(0, 80)])),
      原因: Object.fromEntries([...身份们.map((s) => [s, 原因分类(各[s])]), ...Object.entries(扩 ?? {}).map(([s, r]) => [s, 原因分类(r)])].filter(([, v]) => v)),
    });
    for (const t of 被测们) {
      const 组们 = 取用例(t.键).filter((g) => 录到.has(行键of(t.键, g.名)));
      if (!组们.length) continue;
      const 文件 = t.文件;
      if (组们[0].名 === null) 出[t.键] = { 文件, ...行of(录到.get(t.键)!, 录扩展.get(t.键)) };
      else 出[t.键] = { 文件, 用例: Object.fromEntries(组们.map((g) => [g.名!, 行of(录到.get(行键of(t.键, g.名))!, 录扩展.get(行键of(t.键, g.名)))])) };
    }
    fs.writeFileSync(process.env.PERM_GEN, JSON.stringify(出));
  }
  if (写表) {
    const 新: 表 = { 说明: 期望表.说明, 接口: {}, 组合身份期望: 期望表.组合身份期望 };
    const 重写格 = (旧: Partial<Record<身份, 格>>, 各: Record<身份, 记录>) => {
      const e: Partial<Record<身份, 格>> = {};
      for (const s of 身份们) {
        const 实 = 各[s].实际;
        // 表里特意写成 "400" 的格（参数错先于权限判断）照旧保留，其余按实际重写
        e[s] = 旧[s] === "400" && 实 === "400" ? "400" : 实 === "放行" || 实 === "400" ? "允许" : 实 === "超时" ? "400" : 实;
      }
      return e;
    };
    for (const t of 被测们) {
      const 组们 = 取用例(t.键).filter((g) => 录到.has(行键of(t.键, g.名)));
      if (!组们.length) continue;
      const 旧 = 期望表.接口[t.键] ?? {};
      const e: 条目 = {};
      if (组们[0].名 === null) Object.assign(e, 重写格(旧, 录到.get(t.键)!));
      else {
        e.用例 = {};
        for (const g of 组们) {
          const 旧用例 = 旧.用例?.[g.名!] ?? {};
          const 格们 = 重写格(旧用例, 录到.get(行键of(t.键, g.名))!);
          e.用例[g.名!] = 旧用例.注 ? { ...格们, 注: 旧用例.注 } : 格们;
        }
      }
      for (const x of ["公开", "注", "bug"] as const) if (旧[x]) e[x] = 旧[x];
      新.接口[t.键] = e;
    }
    写出(新);
    if (process.env.PERM_DUMP) {
      const 行 = [...录到].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => JSON.stringify({ 键: k, 文件: 被测们.find((t) => k === t.键 || k.startsWith(`${t.键}〔`))?.文件, ...Object.fromEntries(身份们.map((s) => [s, `${v[s].实际} | ${v[s].细节}`])), ...Object.fromEntries(Object.entries(录扩展.get(k) ?? {}).map(([s, r]) => [s, `${r.实际} | ${r.细节}`])) }));
      fs.writeFileSync(process.env.PERM_DUMP, 行.join("\n") + "\n");
    }
  }
  await raw.$disconnect();
  vi.unstubAllGlobals();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("权限表和代码对得上", () => {
  it("扫得到东西（扫描本身没坏）", () => {
    expect(路由文件们.length).toBeGreaterThan(40);
    expect(动作文件们.length).toBeGreaterThan(30);
    expect(被测们.filter((t) => t.是路由).length).toBeGreaterThan(50);
    expect(被测们.filter((t) => !t.是路由).length).toBeGreaterThan(200);
  });

  it("入参表里每个键都在被测入口里（键写错会静默回退成空参数）", () => {
    const 有 = new Set(被测们.map((t) => t.键));
    const 错键 = Object.keys(入参表).filter((k) => !有.has(k));
    expect(错键, `入参表里这些键不在被测入口列表里：\n${错键.join("\n")}`).toEqual([]);
  });

  it("入参表的用例写法合规（用例名非空、同入口不重名、有 cases 就别再写 args）", () => {
    const 错: string[] = [];
    for (const [k, e] of Object.entries(入参表)) {
      if (Array.isArray(e) || !e.cases) continue;
      if (e.args) 错.push(`${k}：cases 和 args 不能同时写`);
      if (!e.cases.length) 错.push(`${k}：cases 是空的`);
      const 名们 = e.cases.map((c) => c.name);
      if (名们.some((n) => !n?.trim())) 错.push(`${k}：有用例没写名字`);
      if (new Set(名们).size !== 名们.length) 错.push(`${k}：用例名重复`);
    }
    expect(错, 错.join("\n")).toEqual([]);
  });

  it.skipIf(写表)("表里每个入口的用例名和入参表的 cases 一一对上", () => {
    const 错: string[] = [];
    for (const t of 被测们) {
      const e = 期望表.接口[t.键];
      if (!e) continue;
      const 码 = 取用例(t.键).map((g) => g.名).filter((n): n is string => n !== null);
      const 表 = Object.keys(e.用例 ?? {});
      for (const n of 码) if (!表.includes(n)) 错.push(`${t.键}：入参表有用例「${n}」，expected.json 没有这一组格`);
      for (const n of 表) if (!码.includes(n)) 错.push(`${t.键}：expected.json 有用例「${n}」，入参表已没有`);
    }
    expect(错, 错.join("\n")).toEqual([]);
  });

  it.skipIf(写表)("每个扫出来的接口表里都有，表里每条代码里都还在", () => {
    const 扫到 = new Set(被测们.map((t) => t.键));
    const 缺 = [...扫到].filter((k) => !期望表.接口[k]);
    const 多 = Object.keys(期望表.接口).filter((k) => !扫到.has(k));
    expect(缺, `新加接口要补表（tests/permissions/expected.json，可以 PERM_TABLE=write 先录再审）：\n${缺.join("\n")}`).toEqual([]);
    expect(多, `表里有、代码里已经没有了，从 expected.json 删掉：\n${多.join("\n")}`).toEqual([]);
  });

  it("组合身份期望里的键都是扫得到的入口，且身份名都在扩展身份里", () => {
    const 扫到 = new Set(被测们.map((t) => t.键));
    const 错: string[] = [];
    for (const [k, v] of Object.entries(期望表.组合身份期望 ?? {})) {
      if (!扫到.has(k)) 错.push(`${k}：入口已不存在`);
      for (const [s, 格值] of Object.entries(v)) if (!(扩展身份们 as readonly string[]).includes(s) || !["允许", "400", "401", "403", "404"].includes(格值 as string)) 错.push(`${k}：${s}=${格值} 写错了`);
    }
    expect(错, 错.join("\n")).toEqual([]);
  });

  it.skipIf(用生成表 || !!process.env.PERM_GEN)("默认模式（没设 PERM_EXPECT）：期望表必须是 expected.json，不是生成文件", () => {
    expect(process.env.PERM_EXPECT).toBeUndefined();
    expect(期望表).toEqual(读表());
    expect(path.basename(表文件)).toBe("expected.json");
  });

  it.skipIf(写表 || 用生成表)("表本身守规矩：未登录都拒、写成 400 的都有注、公开的都有理由", () => {
    const 错: string[] = [];
    for (const [k0, e0] of Object.entries(期望表.接口)) {
      // 有用例的入口：每个用例各按一条检查（顶层只剩 公开 / 注 / bug）
      const 条们: [string, 条目][] = e0.用例 ? Object.entries(e0.用例).map(([n, c]) => [`${k0}〔${n}〕`, { ...c, 公开: e0.公开, bug: e0.bug, 注: c.注 ?? e0.注 } as 条目]) : [[k0, e0]];
      for (const [k, e] of 条们) {
      for (const s of 身份们) if (!["允许", "400", "401", "403", "404"].includes(e[s] as string)) 错.push(`${k}：${s} 这一格没写或写错了（${e[s]}）`);
      const 登录的 = 身份们.filter((s) => s !== "未登录").map((s) => e[s]);
      // 整条在这个部署里关着：谁来都一样被拒，未登录拿到同一个拒绝码也行
      const 整条关着 = (e.未登录 === "404" || e.未登录 === "403") && 登录的.every((x) => x === e.未登录);
      // 未登录没拿到 401：要么明确公开（写理由），要么是已知问题——参数错先于认人（"400" + 注）、放行了但不漏数据（注）、真漏了（bug）
      const 有说法 = e.公开 || e.bug || (e.注 && (e.未登录 === "400" || e.未登录 === "允许"));
      if (e.未登录 !== "401" && !整条关着 && !有说法) 错.push(`${k}：未登录应为 401，实际表里是 ${e.未登录}（明确公开的写「公开」+ 理由）`);
      if (e.公开 !== undefined && !e.公开.trim()) 错.push(`${k}：「公开」要写理由`);
      for (const s of 身份们) if (e[s] === "400" && !e.注) 错.push(`${k}：${s} 写成 400（参数错先于权限判断）要写「注」`);
      }
    }
    expect(错, 错.join("\n")).toEqual([]);
  });
});

describe("逐条按五种身份调一遍", () => {
  it.each(被测们.map((t) => [t.键, t] as const))("%s", async (键, t) => {
    for (const 组 of 取用例(键)) {
      const 行键 = 行键of(键, 组.名);
      const 标 = 组.名 === null ? 键 : `${键}〔${组.名}〕`;
      const 总 = 期望表.接口[键];
      const 期 = 组.名 === null ? 总 : 总?.用例?.[组.名];
      const 各 = {} as Record<身份, 记录>;
      // 老板放最后：权限最大的那位真放行了，不连累前面几位的结果（每次调用前也都恢复基线）
      for (const s of 身份们) 各[s] = await 调一次(t, s, 组);
      录到.set(行键, 各);
      if (process.env.PERM_GEN || 用生成表) {
        const 扩: Record<string, 记录> = {};
        for (const s of 扩展身份们) 扩[s] = await 调一次(t, s, 组);
        录扩展.set(行键, 扩);
        // 组合身份（管理员兼其他业务角色）只为点名的关键格子写了期望（expected.json 的 组合身份期望），不整列照抄生成结果；按入口键点名，该入口的每一组用例（含带用例分组的入口）都比
        const 组合期 = 期望表.组合身份期望?.[键];
        if (组合期) {
          const 不符组 = (Object.entries(组合期) as [(typeof 扩展身份们)[number], 格][]).filter(([s, 期]) => !符合(期, 扩[s].实际)).map(([s, 期]) => `${s}：组合身份期望 ${期}，实际 ${扩[s].实际}（${扩[s].细节}）`);
          expect(不符组, `${标}（${t.文件}）\n${不符组.join("\n")}`).toEqual([]);
        }
        // 契约测试：生成文件里的两列扩展身份也逐格断言（放行 / 400 按「允许」的语义算一致）
        const 总行 = 生成原?.动作[键];
        const 行 = 组.名 === null ? 总行 : 总行?.用例?.[组.名];
        if (用生成表 && 行) {
          const 不符扩 = 扩展身份们.filter((s) => 行[s] !== undefined && !符合(行[s] === "放行" ? "允许" : (行[s] as 格), 扩[s].实际)).map((s) => `${s}：生成文件 ${行[s]}，实际 ${扩[s].实际}（${扩[s].细节}）`);
          expect(不符扩, `${标}（${t.文件}）\n${不符扩.join("\n")}`).toEqual([]);
        }
      }
      if (写表) continue;
      expect(各.未登录.实际 === "超时" || 身份们.some((s) => 各[s].实际 === "超时"), `${标} 有身份 5 秒没回：${JSON.stringify(各)}`).toBe(false);
      if (!期) continue; // 缺表那条在上面报
      const 不符 = 身份们.filter((s) => !符合(期[s], 各[s].实际)).map((s) => `${s}：表里 ${期[s]}，实际 ${各[s].实际}（${各[s].细节}）`);
      expect(不符, `${标}（${t.文件}）\n${不符.join("\n")}`).toEqual([]);
    }
  }, 120_000);
});
