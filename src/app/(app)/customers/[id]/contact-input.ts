/**
 * 联系人表单交上来的几格怎么规整（原在 actions.ts，11-12 挪出来）：客户详情的 saveContact 和受限客户详情的
 * 仅项目联系人动作（project-only-contact-actions.ts）共用一份，校验口径一处改。"use server" 文件只能导出异步函数，所以放这里
 */
import { 认回打码号 } from "@/lib/phone";
import { 公海打码文字 } from "@/lib/pool-phone-mask";
import { 企业清微信 } from "@/lib/enterprise/contact-format";
import { 是占位号, 占位号提示 } from "@/lib/placeholder-phone";
import { 性别们, 爱好上限, 联系人地址上限, 认生日, 验一行号码, type 号码种类 } from "@/lib/enterprise/customer-v2";
import type { 交上来的号 } from "@/lib/enterprise/customer-v2-db";

export type 联系人字段 = {
  name: string;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
  wechat?: string | null;
  remark?: string | null;
};

/**
 * 联系人的电话：共享区表单交回的是打码的样子，认回原号（排查 A2）；认不回来又带 * 的不收。
 * 联系人电话一直不做格式校验（座机、分机、「找前台转」都有人写），这里只拦打码那一种。
 */
export function 联系人电话(交回: string | null | undefined, 原: string | null | undefined): { ok: true; phone: string | null } | { ok: false; error: string } {
  const v = String(认回打码号(交回, 原) ?? "").trim();
  if (v.includes("*")) return { ok: false, error: "电话里不能有 *" };
  // 占位假号（P-全局-06）：新填、改过的拦下；库里原样没动的老号照存
  if (v !== String(原 ?? "").trim() && 是占位号(v)) return { ok: false, error: 占位号提示("电话") };
  return { ok: true, phone: v || null };
}

/** 未归属联系人那格「手机号」：按联系人卡号码几行里「手机」那一种验（kind phone，验法 手机号） */
const 未归属手机: 号码种类 = { 名: "手机号", kind: "phone", 验: "手机号" };

/**
 * 未归属联系人的电话（11-18，22A）：企业版和联系人卡号码几行同一套规矩（验一行号码：像微信号、像座机、港澳号没带区号、占位假号都拦），
 * 存规整值（+86、空格横杠去掉）。打码交回的先认回原号；原样没动的老号照存（同 验联系人号码们「只验新加、改过的」），不挡改别的格。
 * 别的版本照旧走 联系人电话（不验格式）
 */
export function 未归属联系人电话(交回: string | null | undefined, 原: string | null | undefined, 企业: boolean): { ok: true; phone: string | null } | { ok: false; error: string } {
  if (!企业) return 联系人电话(交回, 原);
  const v = String(认回打码号(交回, 原) ?? "").trim();
  if (!v) return { ok: true, phone: null };
  if (v === String(原 ?? "").trim()) return { ok: true, phone: v };
  if (v.includes("*")) return { ok: false, error: "电话里不能有 *" };
  const r = 验一行号码(未归属手机, v);
  return r.ok ? { ok: true, phone: r.值 } : { ok: false, error: r.error.replace("⚠️", "") };
}

/** 原微信 = 编辑前那格：一字没动的照原样留着（只交老三格的入口不写号码子表，单收拾这一格两边会对不上） */
export function 规整(input: 联系人字段, 原微信?: string | null) {
  // 表单交回打码样子的微信号（兼教练改没挂客户的联系人，T-1421）认回原号，不把原号冲掉
  const 微 = 原微信 && input.wechat?.trim() === 公海打码文字(原微信) ? 原微信 : input.wechat;
  return {
    name: (input.name ?? "").trim(),
    position: input.position || null,
    phone: input.phone || null,
    email: input.email || null,
    wechat: (微?.trim() !== 原微信?.trim() ? 企业清微信(微).值 : 微) || null,
    remark: input.remark || null,
  };
}

/**
 * 企业版联系人新几格（2026-10-29，定稿 P5 第 24 条，迁移 073）：性别、生日、爱好、地址，外加联系方式几行（类型 + 号码）。
 * 开关关着一律不看
 */
export type 企业联系人资料 = {
  gender?: string | null;
  birthday?: string | null;
  hobby?: string | null;
  address?: string | null;
  /** 联系方式几行：kind 是存库的那种（号码种类表 的 kind）。给了就整组换掉；不给 = 不碰 */
  号码们?: 交上来的号[] | null;
};

/** 企业联系人资料 → 存库的四格（给了的才出现）。错了给一句话 */
export function 规整企业联系人(x: 企业联系人资料): { ok: true; data: { gender?: string | null; birthday?: string | null; hobby?: string | null; address?: string | null } } | { ok: false; error: string } {
  const data: { gender?: string | null; birthday?: string | null; hobby?: string | null; address?: string | null } = {};
  const 格 = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "") || null;
  if (x.gender !== undefined) {
    const g = 格(x.gender);
    if (g && !(性别们 as readonly string[]).includes(g)) return { ok: false, error: "性别只能选男或女" };
    data.gender = g;
  }
  if (x.birthday !== undefined) {
    const d = 认生日(x.birthday);
    if (d === undefined) return { ok: false, error: "生日格式不对（要年-月-日，且是真实的日子）" };
    data.birthday = d;
  }
  if (x.hobby !== undefined) {
    const h = 格(x.hobby);
    if (h && h.length > 爱好上限) return { ok: false, error: `爱好最多 ${爱好上限} 个字` };
    data.hobby = h;
  }
  if (x.address !== undefined) {
    const a = 格(x.address);
    if (a && a.length > 联系人地址上限) return { ok: false, error: `地址最多 ${联系人地址上限} 个字` };
    data.address = a;
  }
  return { ok: true, data };
}

