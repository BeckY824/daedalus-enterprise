"use client";
/** T-1214：号码下面那一行判定（代替原来的撞号面板大块）。一行 = 状态点 + 判定话 + 这个结果能按的键；要展开的（重复客户处理、写进现有项目）摆在下面 */
import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "antd";
import { LinkPending } from "@/components/NavProgress";
import CopyValue from "@/components/CopyValue";
import { 查重提示 } from "@/lib/enterprise/contact-format";
import { 退回公海提示 } from "@/lib/project-core/pool-rules";
import { 公海查重链接 } from "@/lib/customer-no";
import type { 查号码结果 } from "../../customers/number-actions";
import RescueKey from "@/components/customer/RescueKey";
import RestoreInvalidKey from "@/components/customer/RestoreInvalidKey";
import RequestRestoreKey from "../../customers/RequestRestoreKey";
import type { 表单态 } from "./new-form-state";

export default function NumberVerdict({ 色, 话, testid = "number-verdict", children, 下方 }: { 色: 表单态["色"]; 话: string; testid?: string; children?: ReactNode; 下方?: ReactNode }) {
  return (
    <div className="nv cr-rise" data-tone={色} data-testid={testid}>
      <div className="nv-line">
        {/* 圆点和话绑在一起：话折行时圆点对第一行，键再高也不带偏它 */}
        <span className="nv-say">
          <i className="nv-dot" aria-hidden />
          <span className="nv-text" role="status">{话}</span>
        </span>
        {children ? <span className="nv-keys">{children}</span> : null}
      </div>
      {下方 ? <div className="nv-more">{下方}</div> : null}
    </div>
  );
}

type 查到 = Extract<查号码结果, { ok: true }>;

/** 不走保存键的那些键：打开它、捞回、恢复、找谁。领取、重复咨询在 slots/ 里 */
export function 撞号键们({ 查, users, 类型, 捞回了, 恢复了 }: {
  查: 查到; users: { name: string; email?: string | null }[]; 类型: string; 捞回了: (查: 查号码结果) => void; 恢复了: (查: 查号码结果, 提示?: string, 已不在?: boolean) => void;
}) {
  const 撞 = 查.撞;
  if (查.状态 === "首次录入") return null;
  if (查.状态 === "回收站里有") return <RescueKey 类型={类型} 值={查.值} 捞回了={捞回了} />;
  if (查.状态 === "公海待捞" && 查.已标无效) {
    return 查.可恢复 ? <RestoreInvalidKey 类型={类型} 值={查.值} 恢复了={恢复了} /> : <><span className="cu-said">{查重提示.找管理员恢复}</span><RequestRestoreKey 类型={类型} 值={查.值} /></>;
  }
  const 在公海 = 查.状态 === "公海待捞";
  const 市场领 = 在公海 && !!查.市场可领;
  const 销售领 = 在公海 && !!查.销售可领;
  // 自己退回公海的：企业版原负责人看不到也领不回，「打开它」「去领取」都走不通，不摆（11-03 B7-3）
  const 我退的 = 在公海 && !!查.原负责人是我 && !市场领 && !销售领;
  const 负责人 = 撞?.salesOwnerName ?? "";
  const 离职找 = 撞?.负责人已离职找 ?? "";
  // 同名同事不止一位时不猜是谁；登录名像邮箱的才给复制键（11-03 A2-6）
  const 同名 = users.filter((u) => u.name === 负责人);
  const 邮箱 = 同名.length === 1 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(同名[0].email ?? "") ? 同名[0].email : "";
  const 能去领 = 在公海 && !撞?.别线公海 && !我退的 && !市场领 && !销售领 && !查.不能领;
  const 公海去 = 能去领 ? 公海查重链接(撞) : null;
  return (
    <>
      {撞?.id && !我退的 && <Link href={`/customers/${撞.id}`}><Button size="small">打开它</Button><LinkPending /></Link>}
      {我退的 && <span className="muted">{退回公海提示(查.代退)}</span>}
      {在公海 && !我退的 && !市场领 && !销售领 && 查.不能领 && <span className="muted" data-testid="claim-ask-others">{查重提示.请找领取}</span>}
      {能去领 && <><Link href={公海去 ?? "/pool"}><Button size="small">去领取</Button><LinkPending /></Link>{!公海去 && <span className="muted">在公海页勾选「显示历史导入」查找</span>}</>}
      {查.状态 === "重复" && 负责人 && !离职找 && 邮箱 && <span className="muted"><CopyValue 种类="邮箱" 叫法="负责人邮箱" value={邮箱} 文字="复制负责人邮箱" /></span>}
    </>
  );
}
