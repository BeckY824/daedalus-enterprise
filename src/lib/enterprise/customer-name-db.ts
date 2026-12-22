/**
 * 客户名称录入规范里要读库的那半（T-0724）：改名时比这位客户的联系人、改名查同名、整表保存（saveCustomer）那一步的判法。
 * 判法本身在 customer-name-rule.ts。只读，不写撞号台账。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 名键 } from "@/lib/enterprise-import/clean";
import { 同名客户们 } from "./dupe-ledger";
import { 判客户名, 核客户名, 简称格, 改名同名话, type 名称挡 } from "./customer-name-rule";

/** 这位客户没删的联系人姓名（主客户是它的 + 挂靠在它名下的） */
export async function 客户联系人名们(customerId: string): Promise<string[]> {
  const 们 = await 看全部(() => prisma.contact.findMany({
    where: { deletedAt: null, customerId },
    select: { name: true },
  }));
  const 挂 = await 看全部(() => prisma.contactCustomer.findMany({ where: { customerId, contact: { deletedAt: null } }, select: { contact: { select: { name: true } } } }));
  return [...们.map((c) => c.name), ...挂.map((x) => x.contact.name)];
}

/** 改名撞不撞别家：只比客户名（公司名不传，不然老的同公司记录会挡住改名）；只动大小写、空格、全半角的不算改名。db 可传事务 */
export async function 改名撞同名(db: Parameters<typeof 同名客户们>[0], id: string, 原名: string | null | undefined, 新名: string): Promise<boolean> {
  if (名键(原名 ?? "") === 名键(新名)) return false;
  return (await 同名客户们(db, 新名, null, id)).length > 0;
}

/** 改一格（名称 / 简称）：判三档。原样没动的由调用方先放过 */
export async function 核改的名(id: string, 名: string, 确认: unknown, 哪格 = ""): Promise<名称挡 | null> {
  return 核客户名(名, 判客户名({ 名 }).档 === "拦" ? [] : await 客户联系人名们(id), 确认, 哪格);
}

type 交的 = { name: string; 确认单位名?: unknown; base?: unknown; 企业资料?: { shortName?: string | null } | null };
type 现有 = { id: string; name: string; shortName: string | null };
const 齐 = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const 齐简 = (v: unknown) => 齐(v).replace(/\s+/g, " ");

/**
 * saveCustomer 里那一步（放在权限挡和空名之后、任何查重之前）。
 * 没动过的不判：等于库里现值，或等于打开表单时的 base（别人刚改过名、我只改备注）——后一种把交上来的换成库里现值，
 * 伪造 base 也只是原样存回去，改不了名。input 回来的是换好的那份
 */
export async function 核存的客户名<T extends 交的>(input: T, 改前: 现有 | null, 新联系人名们: readonly string[]): Promise<名称挡 | { ok: true; input: T; 名动了: boolean; 确认了: string[] }> {
  const 确认了: string[] = [];
  const 核 = async (名: string, 哪格 = "") => {
    const 挡 = 改前 ? await 核改的名(改前.id, 名, input.确认单位名, 哪格) : 核客户名(名, 新联系人名们, input.确认单位名, 哪格);
    if (!挡 && 判客户名({ 名 }).档 === "提醒") 确认了.push(名);
    return 挡;
  };
  const base = input.base && typeof input.base === "object" ? (input.base as Record<string, unknown>) : null;
  const 名 = 齐(input.name);
  let 名动了 = false;
  if (!改前 || 名 !== 齐(改前.name)) {
    if (改前 && base && 名 === 齐(base.name)) input = { ...input, name: 改前.name, base: { ...(input.base as object), name: 改前.name } };
    else {
      名动了 = true;
      const 挡 = await 核(名);
      if (挡) return 挡;
      if (改前 && (await 改名撞同名(prisma, 改前.id, 改前.name, 名))) return { ok: false, error: 改名同名话 };
    }
  }
  const 简 = 齐简(input.企业资料?.shortName);
  if (简 && (!改前 || 简 !== 齐简(改前.shortName))) {
    if (改前 && base && 简 === 齐简(base.shortName)) input = { ...input, 企业资料: { ...input.企业资料, shortName: 改前.shortName }, base: { ...(input.base as object), shortName: 改前.shortName } };
    else {
      const 挡 = await 核(简, 简称格);
      if (挡) return 挡;
    }
  }
  return { ok: true, input, 名动了, 确认了 };
}
