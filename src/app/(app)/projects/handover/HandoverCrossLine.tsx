"use client";
/**
 * T-1752 离职交接单条交给另一条线的人：弹框里逐处选业务线（用客户转让框那块 CrossLineConfirm），可换接手人。
 * 要不要确认听预看的 需确认；预看不到 = 照原路发起，由服务端拦。发起没成框不关、写服务端的话并重新预看。
 */
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button, Modal, Typography } from "antd";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";
import CrossLineConfirm, { type 线确认结果 } from "@/components/CrossLineConfirm";
import type { 交接平均预看, 交接跨线预看 } from "./cross-line-preview";

export type 交接预看函数 = typeof 交接跨线预看;
export type 平均预看函数 = typeof 交接平均预看;
type 分法 = Awaited<ReturnType<平均预看函数>>["分法"];
/** 分法只有平均交给才有：看到的分法原样带回发起，名单变了服务端会拒 */
type 预看结果 = Awaited<ReturnType<交接预看函数>> & { 分法?: 分法 };
type 对象 = Parameters<交接预看函数>[2];
type 发起结果 = { ok: boolean; error?: string };

/** 点「交这行」时递给框的一笔 */
export type 跨线单 = {
  对象: 对象;
  to: string;
  看: 预看结果;
  人们: { id: string; name: string; 暂停话?: string }[];
  话?: string;
  发: (给: string, 确认?: 线确认[], 分法?: 分法) => Promise<发起结果>;
  /** 平均交给：接手人有几位、在上一个框里勾好了，这里不能换；重新预看走它 */
  平均?: { 预看: () => Promise<预看结果>; 钮: string };
  /** 框里换了接手人：行里的下拉跟着换 */
  选: (给: string) => void;
  /** 「全部交给」整批：框标题和后果几条（跟着框里换的接手人变） */
  整批?: (给: string, 看: 预看结果) => { 题: string; 后果: { 标: string; 级?: "警"; 话: string }[] };
};

/** 没有要人选的：需确认却处处和接手人同线时，按原线带上 */
function 自动确认(看: 预看结果): 线确认[] | undefined {
  const 清 = 看.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线: o.原线 as 线确认["新线"] })));
  return 清.length ? 清 : undefined;
}

const 要弹 = (看: 预看结果) => !看.能发起 || 看.位们.some((x) => x.需确认 && x.对象.some((o) => o.原线 === null || o.原线 !== x.四样.接手人线));

/** 平均交给发起前：问不到 = 原样发起、由服务端拦；处处同线的不弹，按原线带上 */
export async function 平均前看(预看: () => Promise<预看结果>): Promise<{ 弹?: 预看结果; 确认?: 线确认[]; 分法?: 分法 }> {
  const 看 = await 预看().catch(() => null);
  if (!看) return {};
  if (要弹(看)) return { 弹: 看 };
  const 确认 = 自动确认(看);
  return 确认 ? { 确认, 分法: 看.分法 } : {};
}

/** 按接手人排：同一位接手人的客户挨着 */
function 排好(果: 预看结果): 预看结果["位们"] {
  if (!果.分法) return 果.位们;
  const 序 = new Map(果.分法.flatMap((g, i) => g.客户.map((id) => [id, i] as const)));
  return [...果.位们].sort((a, b) => (序.get(a.客户id) ?? 0) - (序.get(b.客户id) ?? 0));
}

/** 连点只认第一下：上一次预看没回来时回 null，什么都不做 */
export function useCrossAsk() {
  const 在问 = useRef(false);
  return async (...x: Parameters<typeof 交前看>) => {
    if (在问.current) return null;
    在问.current = true;
    try { return await 交前看(...x); } finally { 在问.current = false; }
  };
}

export async function 交前看(预看: 交接预看函数 | undefined, fromId: string, to: string, 对象: 对象): Promise<{ 弹?: 预看结果; 确认?: 线确认[] }> {
  const 看 = 预看 ? await 预看(fromId, to, 对象).catch(() => null) : null;
  if (!看) return {};
  return 要弹(看) ? { 弹: 看 } : { 确认: 自动确认(看) };
}

export default function HandoverCrossLine({ 单, fromId, 预看, 名, 问留, 选人, 关 }: {
  单: 跨线单;
  fromId: string;
  预看: 交接预看函数;
  名: (id: string) => string;
  问留: (给: string) => Promise<{ 话: string } | null>;
  选人: (值: string, on变: (给: string) => void) => ReactNode;
  关: () => void;
}) {
  const [to, set给] = useState(单.to);
  const [次, set次] = useState(0);
  const 键 = `${to}:${次}`;
  /** 最近一次到了的预看；果 = null 是没问到。换人 / 重查期间仍摆旧的那份（灰着），已选的才留得住 */
  const [记, set记] = useState<{ 键: string; 果: 预看结果 | null }>({ 键: `${单.to}:0`, 果: 单.看 });
  const [位们, set位们] = useState(() => 排好(单.看));
  /** 最近一次问到的预看：换人、重查期间仍是旧的那份，和 位们 同进退 */
  const [近, set近] = useState(单.看);
  const [选, set选] = useState<(线确认结果 & { 位们: 预看结果["位们"] }) | null>(null);
  const [留, set留] = useState<{ 给: string; 话: string } | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [办, set办] = useState(false);
  const 函 = useRef({ 预看, 问留 });
  useEffect(() => { 函.current = { 预看, 问留 }; });
  useEffect(() => {
    if (!次) return; // 头一份用点「交这行」时取到的
    let 作废 = false;
    (单.平均 ? 单.平均.预看() : 函.current.预看(fromId, to, 单.对象)).then(
      (果) => { if (!作废) { set记({ 键, 果 }); if (果) { set位们(排好(果)); set近(果); } } },
      () => { if (!作废) set记({ 键, 果: null }); },
    );
    return () => { 作废 = true; };
  }, [键, 次, to, fromId, 单]);
  useEffect(() => {
    if (单.平均) return; // 上一个框里已经说过
    let 作废 = false;
    函.current.问留(to).then((x) => { if (!作废) set留(x ? { 给: to, 话: x.话 } : null); }, () => {});
    return () => { 作废 = true; };
  }, [to, 单]);

  const 到了 = 记.键 === 键;
  const 果 = 到了 ? 记.果 : null;
  const 缺话 = !到了 ? "正在核对业务线"
    : !果 ? "业务线没核对上"
    : !果.能发起 ? 果.拒
    : 选?.位们 !== 位们 ? "正在核对业务线"
    : 选.还差 ? `业务线还差 ${选.还差} 处没选` : null;
  const 换 = (给: string) => { set给(给); set次((n) => n + 1); set错(null); 单.选(给); };
  const 交 = async () => {
    set办(true);
    set错(null);
    const r = await 单.发(to, 选?.确认?.length ? 选.确认 : undefined, 果?.分法);
    set办(false);
    if (r.ok) return 关();
    set错(r.error ?? "没交成，刷新再试");
    set次((n) => n + 1);
  };

  const 整批 = 单.整批?.(to, 近);
  const 归 = new Map((近.分法 ?? []).flatMap((g) => g.客户.map((id) => [id, g.接手人] as const)));
  const 钮 = 单.平均?.钮 ?? `${整批 ? "全部交给" : "交给"} ${名(to)}`;
  return (
    <Modal open centered title={整批?.题 ?? `交给「${名(to)}」`} onCancel={办 ? undefined : 关} width={520} className="ho-xl" destroyOnHidden
      footer={<>
        <Button disabled={办} onClick={关}>取消</Button>
        <Button type="primary" loading={办} disabled={!!缺话} onClick={交}>{钮}</Button>
      </>}>
      <div className="ho-xl-body">
        {!单.平均 && <div className="ho-xl-who"><span>接手人</span>{选人(to, 换)}</div>}
        {整批 && <ul className="csq-list">{整批.后果.map((x) => <li key={x.标} className="csq-row"><span className="csq-tag" data-level={x.级 ?? "常"}>{x.标}</span><span className="csq-t">{x.话}</span></li>)}</ul>}
        {留?.给 === to && <Typography.Text type="warning">{留.话}</Typography.Text>}
        <CrossLineConfirm 位们={位们} 忙={办 || !果} 交接 归={(id) => 归.get(id) ?? to} 组名={单.平均 && 近.分法 && ((id) => 名(归.get(id) ?? ""))} on变={(r) => set选({ ...r, 位们 })} />
      </div>
      {/* 原因、还差几处不跟着滚：客户多时也一直看得见 */}
      <div className="ho-xl-foot">
        {错 && <div className="csq-err" role="alert">{错}</div>}
        {缺话 && <div className={到了 && 果 && !果.能发起 ? "csq-err" : "ho-xl-miss"} role="status">{缺话}</div>}
        {到了 && !果 && <button type="button" className="csq-chip" onClick={() => set次((n) => n + 1)}>重试</button>}
      </div>
    </Modal>
  );
}
