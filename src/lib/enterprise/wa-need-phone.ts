/**
 * 外贸记 WhatsApp 沟通要先有手机号（规则「WhatsApp要手机号」，默认关，人工打开；代码里不写生效日期）。服务端唯一的判处。
 *
 * 四样都对才拦：企业版且开关开着（规则开着 不是企业版回 false）、方式是字典里的 WhatsApp、业务线是外贸、名下没有手机或座机号。
 * - 业务线：挂了项目看项目（没填按项目负责人，项目业务线 同一套），没挂项目看记录人；内贸、暂不分配不拦
 * - 有号：客户名下（含挂靠来的）、这个项目挂的（含别家的）没删的联系人，有格式对的手机 / 座机（老的 Contact.phone 也算）；用户名、占位假号不算
 * - 改已有的：原来就是 WhatsApp 的不拦，把别的方式改成 WhatsApp 才判
 * 查库一律看全部，只回拦不拦，不带出号码：打码、教练、协作的人照样判。导入、同步、系统留痕不走这里
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 方式对类型 } from "@/lib/follow-method";
import { 是占位号 } from "@/lib/placeholder-phone";
import { 看全部 } from "@/lib/team-scope";
import { 项目业务线, type 项目线 } from "./assign-line";
import { 有电话 } from "./contact-guard";
import { 验号码 } from "./contact-format";
import { 权限组织 } from "./org";
import { 规则开着 } from "./rules";
import { 缺手机号话, 号没写加号话, type 缺手机号回 } from "./wa-need-phone-text";

export { 缺手机号话 };

type 沟通方式 = { type?: string | null; method?: string | null };
export type 新录的号 = { 类型?: string | null; 值?: string | null };

/** 选了方式按方式认，没选按类型（老记录、AI 只给类型的） */
export const 是WhatsApp = (f: 沟通方式 | null | undefined): boolean => !!f && (f.method ? 方式对类型(f.method) : f.type) === "WHATSAPP";

const 座机 = /^(\+?86[- ]?)?\(?0\d{2,3}\)?[- ]?\d{7,8}([-转]\d{1,6})?$/;
/** 一个号算不算数：手机或座机格式对，又不是占位假号 */
export function 号算数(v: string | null | undefined): boolean {
  const s = String(v ?? "").trim();
  return !!s && !是占位号(s) && (验号码("手机号", s).ok || 座机.test(s));
}

/** 不算数，但补上 + 就是对的国外号：只是没写 + 和国家码 */
const 只差加号 = (v: string | null | undefined): boolean => {
  const s = String(v ?? "").trim();
  return !!s && !s.startsWith("+") && !是占位号(s) && !号算数(s) && 验号码("手机号", `+${s}`).ok;
};
const 是电话类 = (k: string | null | undefined) => k === "手机号" || k === "座机" || k === "phone" || k === "landline";

type 判的 = {
  沟通: 沟通方式 | null | undefined;
  /** 改已有的：原来那条的方式 */
  原?: 沟通方式 | null;
  记录人: string;
  customerId?: string | null;
  projectId?: string | null;
  /** 项目还没建（建档、领取、转线索）：要建的那个的业务线和负责人 */
  新项目?: { bizLine?: string | null; ownerId?: string | null };
  /** 调用方已经算好的线（重复咨询：落库用的就是它），给了就不再看项目、负责人 */
  线?: 项目线 | null;
  /** 和这条沟通一起新录、还没落库的号 */
  新号们?: readonly 新录的号[];
};

/** 该拦回那句话，不拦回 null。事务里调要把 tx、组织、开关都带进来（事务里再走全局连接会等到超时） */
export async function WhatsApp缺手机号(a: 判的, 事务?: { tx: Prisma.TransactionClient; org: Awaited<ReturnType<typeof 权限组织>>; 开: boolean }): Promise<string | null> {
  if (!是WhatsApp(a.沟通) || (a.原 && 是WhatsApp(a.原))) return null;
  if (!(事务 ? 事务.开 : await 规则开着("WhatsApp要手机号"))) return null;
  const db = 事务?.tx ?? prisma;
  const org = 事务 ? 事务.org : await 权限组织();
  return 看全部(async () => {
    const 项目 = a.projectId ? await db.project.findUnique({ where: { id: a.projectId }, select: { bizLine: true, ownerId: true, customerId: true, contactId: true } }) : null;
    if ((a.线 ?? 项目业务线(项目 ?? a.新项目 ?? { ownerId: a.记录人 }, org?.成员)) !== "外贸") return null;
    if (a.新号们?.some((x) => 是电话类(x.类型) && 号算数(x.值))) return null;
    const 客户 = 项目?.customerId ?? a.customerId;
    const 谁的: Prisma.ContactWhereInput[] = [
      ...(客户 ? [{ customerId: 客户 }, { customerLinks: { some: { customerId: 客户 } } }] : []),
      ...(a.projectId ? [{ projectLinks: { some: { projectId: a.projectId } } }] : []),
      ...(项目?.contactId ? [{ id: 项目.contactId }] : []),
    ];
    const 新的差加号 = !!a.新号们?.some((x) => 是电话类(x.类型) && 只差加号(x.值));
    if (!谁的.length) return 新的差加号 ? 号没写加号话 : 缺手机号话;
    const 人们 = await db.contact.findMany({ where: { deletedAt: null, OR: 谁的 }, select: { phone: true, contactMethods: { select: { kind: true, value: true, formatStatus: true } } } });
    // 有没有电话和联系人卡「号码保护」同一个判法（手机、座机、老的 phone 格），先滤掉假号、格式不对的
    if (人们.some((c) => 有电话({ phone: 号算数(c.phone) ? c.phone : null, 号码们: c.contactMethods.filter((m) => m.formatStatus === "ok" && !是占位号(m.value)) }))) return null;
    return 新的差加号 || 人们.some((c) => 只差加号(c.phone) || c.contactMethods.some((m) => 是电话类(m.kind) && 只差加号(m.value))) ? 号没写加号话 : 缺手机号话;
  });
}

/** 各保存入口用的：该拦就回整个「没存上」（统一带 缺手机号: true） */
export async function 挡缺手机号(...a: Parameters<typeof WhatsApp缺手机号>): Promise<缺手机号回 | null> {
  const 话 = await WhatsApp缺手机号(...a);
  return 话 ? { ok: false, error: 话, 缺手机号: true } : null;
}
