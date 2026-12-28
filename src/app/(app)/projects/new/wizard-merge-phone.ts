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

/**
 * 把并入结果写进当前稿（函数式 setState + 存草稿），同时写回 ref：不等重画，紧接着提交的人读 ref 就是并过的这份。
 * 返回并过的稿；号码已改（仍有效为假）返回 null
 */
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
  if (!仍有效(dRef.current)) return null;
  dRef.current = 并(dRef.current);
  return dRef.current;
}

/**
 * 点保存后等完服务端，要提交哪份：就是当前稿（查号带进来的已在里面，等的这阵打的、删的都算数）。
 * 号码或类型在等的这阵改过（那个号没查过）回 null
 */
export function 提交用稿<T extends 并入稿>(现: T, 查过: T): T | null {
  return 现.phone.trim() === 查过.phone.trim() && 现.号码类型 === 查过.号码类型 ? 现 : null;
}

/** 名字放行要核的本次提交号码（P-挂靠-06）：同服务端 向导号们（第一行 + 联系人电话 + 更多号码里的手机）；查名结果缓存也按它判「名对上」 */
export function 取当前号们(d: { 号码类型?: string | null; phone: string; 联系人: { phone?: string | null }; 更多号码?: { kind?: string; value?: string }[] | null }): string[] {
  return [d.号码类型 === "手机号" || !d.号码类型 ? d.phone : null, d.联系人.phone, ...(d.更多号码 ?? []).filter((x) => x.kind === "phone").map((x) => x.value)].filter((x): x is string => typeof x === "string" && !!x.trim());
}
