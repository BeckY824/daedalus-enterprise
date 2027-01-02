"use client";
/**
 * 服务端拒绝落到哪儿（1215A-25，UI-10）：保存被服务端拦下，原因不再只浮在保存键上、键上的字也不再变。
 *   - 原因对得上某一格：写在那一格下面（antd 红字，同客户端校验一个样子），滚到那格居中、焦点落进去；
 *   - 对不上任何格：写在按钮上方一行（.csq-err.fm-foot-err，role=alert）；
 *   - 两种都让保存键回原样（SaveButton 的 原因在别处），改任何一格 / 再点保存，旧的当场收掉。
 * 只管「怎么说、写在哪」，不改什么能存、什么不能存；原因一字不改，用的就是服务端那一句。
 * 用法：const 拒 = useFormReject(form, 对照); …做 = 保存: if (!r.ok) 拒.落(r.error); …
 *       <SaveButton 原因在别处={(因) => 拒.原因在别处(因) || 是没填好话(因)} />；底栏最前放 {拒.总错行}；onValuesChange 里调 拒.清()
 */
import { useCallback, useRef, useState, type ReactNode } from "react";
import { 滚法 } from "@/lib/reduced-motion";
import { 滚到报错条 } from "@/lib/use-scroll-err";
import 失效复制钮 from "@/components/LoginExpiredCopy";

export type 字段对照 = ReadonlyArray<readonly [RegExp, (string | number)[]]>;

type 表 = {
  setFields: (f: { name: (string | number)[]; errors: string[] }[]) => void;
  scrollToField: (name: (string | number)[], o?: { block?: ScrollLogicalPosition; behavior?: ScrollBehavior }) => void;
  focusField: (name: (string | number)[]) => void;
  /** 这一格现在摆在表单上才有值（编辑时不摆的格、没挂上的格没有）：对到没摆出来的格，红字没处看，改写在按钮上方 */
  getFieldInstance: (name: (string | number)[]) => unknown;
};

/** 按顺序找第一条对得上的；对不上回 null（越具体的越靠前写） */
export function 找字段(原因: string, 对照: 字段对照, 摆着?: (名: (string | number)[]) => boolean): (string | number)[] | null {
  for (const [re, 名] of 对照) if (re.test(原因) && (!摆着 || 摆着(名))) return 名;
  return null;
}

/** 改动那包里有没有这一格：看键在不在，不看值——下拉清空时值就是 undefined，也算改了 */
function 有这格(改了: unknown, 格: (string | number)[]): boolean {
  let v = 改了;
  for (const k of 格) {
    if (typeof v !== "object" || v === null || !(k in v)) return false;
    v = (v as Record<string | number, unknown>)[k];
  }
  return true;
}

export function useFormReject(form: 表, 对照: 字段对照) {
  const [总错, set总错] = useState<string | null>(null);
  const 落过 = useRef<string | null>(null);
  const 条 = useRef<HTMLDivElement>(null);
  /** 上一次红字挂在哪一格：没挂规则的格再点保存时 antd 不会自己收，下一次落之前这里收 */
  const 上一格 = useRef<(string | number)[] | null>(null);

  /** 改了 = onValuesChange 给的那包：改到挂着红字的那一格就收它的红字（没挂规则的格 antd 不会自己收）；不给只收按钮上方那行 */
  const 清 = useCallback((改了?: Record<string, unknown>) => {
    const 格 = 上一格.current;
    if (改了 && 格 && 有这格(改了, 格)) {
      上一格.current = null;
      form.setFields([{ name: 格, errors: [] }]);
    }
    if (落过.current === null) return;
    落过.current = null;
    set总错(null);
  }, [form]);

  /** 指定 = 表单自己认出来的那一格（如号码几行里的第几行，对照表写不出来）；不给就查对照表 */
  const 落 = useCallback((原因: string | undefined | null, 指定?: (string | number)[] | null) => {
    if (!原因) return;
    落过.current = 原因;
    if (上一格.current && form.getFieldInstance(上一格.current)) form.setFields([{ name: 上一格.current, errors: [] }]);
    const 名 = 指定 && form.getFieldInstance(指定) ? 指定 : 找字段(原因, 对照, (n) => !!form.getFieldInstance(n));
    上一格.current = 名;
    if (名) {
      set总错(null);
      form.setFields([{ name: 名, errors: [原因] }]);
      form.scrollToField(名, { block: "center", behavior: 滚法() });
      window.setTimeout(() => form.focusField(名), 0);
    } else {
      set总错(原因);
      // 等这一拍画出来再滚
      window.setTimeout(() => 滚到报错条(条.current), 0);
    }
  }, [form, 对照]);

  const 总错行: ReactNode = 总错
    ? <div key="总错" ref={条} role="alert" className="csq-err fm-foot-err">{总错}<失效复制钮 话={总错} /></div>
    : null;

  return { 总错, 落, 清, 总错行, 原因在别处: (因: string) => 落过.current !== null && 因 === 落过.current };
}
