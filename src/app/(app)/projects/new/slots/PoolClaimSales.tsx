"use client";
/**
 * T-1214 槽：公海，销售 / 销售管理领取。什么都没填 = 只领取；填了项目 / 沟通 = 「领取并保存」一次存完（服务端一个事务，不成客户还在公海）。
 * 判定行只写客户在公海，不另摆「领取」键：底栏那一颗办完。
 */
import { useImperativeHandle, useRef, useState, type Ref } from "react";
import { 领取 } from "../../../customers/pool-actions";
import { 向导查号码 } from "../../../customers/number-actions";
import { 动作出错话 } from "@/lib/stale-deploy";
import type { 槽句柄 } from "../new-form-state";

type 填的 = { 项目: { name: string; remark?: string; amount?: number | null; 渠道?: string | null; 所在地?: object | null; 指定回复开始?: string | null; 指定回复结束?: string | null }; 跟进: { content: string; 下一步?: string | null } };
/** 表里有没有要跟着领取一起存的项目 / 沟通（时间、节点这些带默认值的不算；没开项目时项目那几格不算） */
export function 有要存的(d: 填的, 附件数: number, 带项目: boolean): boolean {
  const p = d.项目;
  return 附件数 > 0 || [d.跟进.content, d.跟进.下一步].some((x) => !!x?.trim())
    || 带项目 && ([p.name, p.remark, p.渠道, p.指定回复开始, p.指定回复结束, ...Object.values(p.所在地 ?? {})].some((x) => typeof x === "string" && !!x.trim()) || p.amount != null);
}

export default function PoolClaimSales({ ref, 客户, 类型, 值, 要存, 缺, 存, 走开, 忙 }: {
  ref?: Ref<槽句柄>;
  /** 要领的那位（服务端 销售可领 给的 id） */
  客户: { id: string; name: string };
  类型: string;
  值: string;
  /** 填了字：领取并保存 */
  要存: boolean;
  /** 要存的那几格缺不缺；缺 = 就地标红，先不领 */
  缺: () => boolean;
  /** 领取并保存（走向导的 给老客户建）；没成它自己就地写原因 */
  存: (客: { id: string; name: string; 附注: null }) => Promise<unknown>;
  /** 只领取、没别的要存：收掉表单去这位客户 */
  走开: (限时话: string | null) => Promise<void>;
  忙: (v: boolean) => void;
}) {
  const 在办 = useRef(false);
  const [错, set错] = useState("");
  const 只领 = async () => {
    let 领到 = false, 可能已领 = false, 不成 = "", 限时: string | undefined;
    try {
      const r = await 领取([客户.id]);
      if (!r.ok) 不成 = r.error;
      else if (!r.updated) { 不成 = "这位客户刚被别人领走了，没领到"; 可能已领 = true; }
      else { 领到 = true; 限时 = r.沟通限时; }
    } catch (e) {
      不成 = 动作出错话(e, "没领成，可以再点一次");
      可能已领 = true;
    }
    // 断网丢了回包：服务端可能已经领给我了，按号码再认一次，免得重试时说「被别人领走了」
    if (可能已领) 领到 = await 向导查号码(类型, 值).then((r) => r.ok && r.状态 === "我的通讯录已有" && r.撞?.id === 客户.id, () => false);
    if (!领到) return set错(不成);
    await 走开(限时 ? `已领取，归你；${限时}` : null);
  };
  const 提交 = async () => {
    if (在办.current || (要存 && 缺())) return;
    在办.current = true;
    忙(true);
    set错("");
    try {
      await (要存 ? 存({ ...客户, 附注: null }) : 只领());
    } finally {
      在办.current = false;
      忙(false);
    }
  };
  useImperativeHandle(ref, () => ({ 提交 }));
  return 错 ? <span role="alert" className="cu-said cu-said-err">{错}</span> : null;
}
