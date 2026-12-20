import { 带进联系人 } from "@/lib/enterprise/contact-format";

/** 向导稿里「查号回来并进当前稿」要用到的那几格 */
type 并入稿 = {
  phone: string;
  号码类型?: string;
  带过?: Parameters<typeof 带进联系人>[1];
  联系人: { phone: string } & Parameters<typeof 带进联系人>[0];
};

/**
 * 企业版：查过的号码顺手填进联系人那一格。按「当前」稿算，号码或类型已经改了就原样返回（丢过期结果）。
 */
export function 并入企业查号<T extends 并入稿>(o: T, 号: string, 发起类型: string | undefined, 值: string): T {
  if (o.phone.trim() !== 号 || o.号码类型 !== 发起类型) return o;
  const t = 带进联系人(o.联系人, o.带过, o.号码类型 ?? "", 值);
  return { ...o, 联系人: { ...o.联系人, ...t.改 }, 带过: t.带过 };
}

/** 非企业版：只补联系人电话；号码已经改了、或联系人电话已有就原样返回 */
export function 并入联系人电话<T extends 并入稿>(o: T, 号: string): T {
  if (o.phone.trim() !== 号 || o.联系人.phone) return o;
  return { ...o, 联系人: { ...o.联系人, phone: 号 } };
}

/** 把并入结果写进当前稿（函数式 setState + 存草稿），再按 ref 里最新的稿算一遍返回；号码已改（仍有效为假）返回 null */
export function 并进当前稿<T>(
  setD: (f: (o: T) => T) => void,
  dRef: { current: T },
  并: (o: T) => T,
  仍有效: (现: T) => boolean,
  存: (新: T) => void,
): T | null {
  setD((o) => {
    const 新 = 并(o);
    if (新 !== o) 存(新);
    return 新;
  });
  const 现 = dRef.current;
  return 仍有效(现) ? 并(现) : null;
}
