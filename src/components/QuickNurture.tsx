"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { Button } from "antd";
import type { 一键建结果, 能一键 } from "@/app/(app)/customers/[id]/project-actions";
import { 动作出错话 } from "@/lib/stale-deploy";

/**
 * 「建一个培育项目」（T-0763，Even E-1511 / E-1512）：客户名下没有在推项目、记不了沟通的提示处多这一颗，点一下建好、接着记，框里写的不丢。
 * 两个服务端动作由布局（app/(app)/layout.tsx）放进来，只企业版只用项目时给；没被 Provider 包住（别的版本、单测渲染）= 不摆。
 * 摆不摆问服务端（能一键建培育），不能又说得清的写一句原因和下一步；建不建得成以 一键建培育项目 为准（写入时重核没有在推项目、权限）
 */
type 动作 = { 能建: (customerId: string) => Promise<能一键>; 建: (customerId: string) => Promise<一键建结果> };
export type 建好的培育 = Extract<一键建结果, { ok: true }>;
const Ctx = createContext<动作 | null>(null);
export const QuickNurtureProvider = Ctx.Provider;

/** 建好后那一句：已有别人刚建的就说用已有的；几个要人选；有限时那句接在后面（不记会被收回） */
export function 建好话(r: 建好的培育): string {
  if (r.已有) return r.项目们.length > 1 ? "这位客户已经有在推的项目了，没有再建，请选一个" : "这位客户已经有在推的项目了，没有再建，直接记到它上面";
  return `已建好培育项目（${r.进程}），接着写完保存就行${r.提示 ? `；${r.提示}` : ""}`;
}

type 参数 = { customerId: string; on建好: (r: 建好的培育) => void; 样?: "钮" | "链接" };
/** 换了客户整颗重来（key），不带上一位的结果 */
export default function QuickNurture(p: 参数) {
  const 做 = useContext(Ctx);
  return 做 && p.customerId ? <NurtureButton key={p.customerId} {...p} 做={做} /> : null;
}

function NurtureButton({ customerId, on建好, 样 = "钮", 做 }: 参数 & { 做: 动作 }) {
  const [能, set能] = useState<能一键>({ 能: false });
  const [忙, set忙] = useState(false);
  const [错, set错] = useState<string | null>(null);
  /** 连点只发一次（状态要等下一次渲染才变，用 ref 挡） */
  const 在建 = useRef(false);
  const { 能建, 建 } = 做;
  useEffect(() => {
    let 作废 = false;
    能建(customerId).then((x) => { if (!作废) set能(x); }, () => undefined);
    return () => { 作废 = true; };
  }, [能建, customerId]);
  async function 点() {
    if (在建.current) return;
    在建.current = true;
    set忙(true);
    set错(null);
    try {
      const r = await 建(customerId);
      if (r.ok) on建好(r);
      else set错(r.error);
    } catch (e) {
      set错(动作出错话(e, "没建成，请重试"));
    } finally {
      在建.current = false;
      set忙(false);
    }
  }
  if (!能.能) return 能.原因 ? <span className="fu-np-ask">{能.原因}</span> : null;
  return (
    <>
      {样 === "链接"
        ? <button type="button" className="cli-link" disabled={忙} onClick={() => void 点()}>{忙 ? "正在建…" : "建一个培育项目"}</button>
        : <Button size="small" type="primary" ghost loading={忙} onClick={() => void 点()}>建一个培育项目</Button>}
      {错 && <div role="alert" className="csq-err">{错}</div>}
    </>
  );
}
