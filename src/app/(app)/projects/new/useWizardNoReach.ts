"use client";

/** 向导「只记到现有项目」的接通 / 没接通（T-1383）：用法同项目页沟通框；只在带着通话记录时问，换了项目选过的还在 */
import { useEffect, useRef, useState } from "react";
import { useNoReach } from "@/components/NoReachField";
import { 附件of } from "@/lib/enterprise/follow-attach-kind";
import type { 没联系上须知 } from "@/lib/enterprise/no-reach-core";
import { 现看到的版, 存后换版 } from "@/lib/project-core/next-step-ver";
import { 项目沟通须知 } from "@/actions/project-followup-actions";

type 结果 = { ok: boolean; error?: string };
/** 同事刚改过下一步的那句（T-1472） */
const 撞上的 = (r: unknown) => (r && typeof r === "object" && "撞上话" in r && typeof r.撞上话 === "string" ? r.撞上话 : null);

export function useWizardNoReach(x: {
  /** 只记到现有项目时选中的那个；别的路不给 */
  项目id: string | undefined;
  附件们: File[];
  下一步: { 读: () => string; 写: (v: string) => void };
}) {
  const 附 = 附件of(x.附件们), 有通话记录 = !!x.项目id && !!附.通话记录;
  const [问到, set问到] = useState<{ id: string; 须知: 没联系上须知 | null } | null>(null);
  const [重问, set重问] = useState(0);
  const { 项目id } = x;
  useEffect(() => {
    if (!有通话记录 || !项目id) return;
    let 废 = false;
    void 项目沟通须知(项目id).then((r) => { if (!废) set问到({ id: 项目id, 须知: r.ok && r.能记 ? r.没联系上 ?? null : null }); }).catch(() => {});
    return () => { 废 = true; };
  }, [项目id, 有通话记录, 重问]);
  // 选中那一刻项目上的下一步（T-1472，只有指纹）：存请求本身，选完马上点保存也等得到；没取到 = 不带，照旧
  const 版请 = useRef<{ id: string; 版: Promise<string | null | undefined> } | null>(null);
  useEffect(() => {
    版请.current = 项目id ? { id: 项目id, 版: 项目沟通须知(项目id).then((r) => (r?.ok && r.能记 ? r.下一步版 : undefined)).catch(() => undefined) } : null;
  }, [项目id]);
  const 顺 = useNoReach({
    键: 项目id ? "向导" : undefined, 须知: 有通话记录 && 问到 && 问到.id === 项目id ? 问到.须知 : null,
    重读: () => set重问((n) => n + 1), 有凭据: !!(附.录音通话 || 附.图片), 有通话记录, 下一步: x.下一步,
  });
  // 通话记录换掉 / 删掉（或不再只记到现有项目）：选过的不带过去
  const 带过 = useRef(false);
  useEffect(() => {
    if (带过.current && !有通话记录) 顺.切(false);
    带过.current = 有通话记录;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在通话记录有无变了时清
  }, [有通话记录]);
  const 回来的 = useRef<unknown>(null);
  return {
    顺,
    /** 包住保存：带上选的；被拒的那句写在二选一 / 时间格下面了，回空串免得底栏再写一遍 */
    async 记<T extends 结果>(写: (入参: ReturnType<typeof 顺.入参>, 下一步版: string | undefined) => Promise<T>): Promise<T> {
      const 请 = 版请.current, 页面的 = await 请?.版;
      const r = await 写(顺.入参(), 请 ? 现看到的版(请.id, 页面的) : undefined);
      if (请 && r.ok) 存后换版(请.id, 页面的, r);
      回来的.current = r;
      return !r.ok && 顺.收错(r.error) ? { ...r, error: "" } : r;
    },
    /** 记上以后要说的那几句；附件没传上（传话）就不说「多给半小时」 */
    好话: (传话: string | null) => [传话, 撞上的(回来的.current), 顺.回执(回来的.current, !传话)].filter(Boolean).join("；") || null,
  };
}
