import { 是占位值, type 必填数据 } from "./required";

/**
 * 节点必填拦截话术里「所属联系人」差在哪：联系人有、姓名不是占位，只是没任何联系方式，才追加这句白话原因。
 * 联系人根本没选、姓名是占位、没读号码（判定放过）的都回 null，原话不变。
 * 不带联系人名字：必填数据是绕开可见范围读的，拿不准调用者看不看得到这位客户，一律说「这位联系人」。
 */
export const 联系人缺联系方式话 = "所属联系人要至少有一条联系方式（比如手机、座机、微信），请给这位联系人补一条";

const 有值 = (v: string | null | undefined) => !!v && v.trim().length > 0 && !是占位值(v);

export function 主联系人缺联系方式原因(d: Pick<必填数据, "项目" | "联系人们">): string | null {
  if (!d.项目.contactId) return null;
  const c = d.联系人们.find((x) => x.id === d.项目.contactId);
  if (!c) return null;
  if (c.name != null && 是占位值(c.name)) return null;
  if (c.contactMethods === undefined) return null;
  const 有号 = 有值(c.phone) || 有值(c.email) || 有值(c.wechat) || c.contactMethods.some((m) => 有值(m.value));
  return 有号 ? null : 联系人缺联系方式话;
}
