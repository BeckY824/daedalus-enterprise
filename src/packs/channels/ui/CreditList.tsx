"use client";

/** 渠道页「渠道归属」钮和抽屉里的名单（T-1629 癸）：名单本身不在这里改；取数和谁能看在服务端动作。动作由页面传进来，客户端包不直接引它 */
import { useState } from "react";
import { useViewAs } from "@/components/ViewAsContext";
import Link from "next/link";
import { Button, Pagination, Skeleton, Space } from "antd";
import { LinkPending } from "@/components/NavProgress";
import FilterSelect from "@/components/FilterSelect";
import SideDrawer from "@/components/kit/SideDrawer";
import { beijingDay } from "@/lib/business-clock";
import { 合计文字 } from "@/lib/currency";
import CreditPayBox, { type 奖励动作 } from "@/packs/channels/ui/CreditPayBox";
import CreditAssistOk, { type 定动作 } from "@/packs/channels/ui/CreditAssistOk";
import CreditExport, { type 导动作 } from "@/packs/channels/ui/CreditExport";
import type { 归属名单结果 } from "@/packs/channels/ui/credit-actions";
import type { 归属显示行 } from "@/packs/channels/lib/credit-list";

const 每页 = 50;
const 日 = (r: 归属显示行) => beijingDay(new Date(r.时刻));
const 归谁 = (r: 归属显示行) => r.给名 ?? "由部门分配";
const 选项 = (值们: string[]) => 值们.map((v) => ({ value: v, label: v }));

export default function CreditList({ 取, 钱, 定, 导 }: { 取: () => Promise<归属名单结果>; 钱?: 奖励动作; 定?: 定动作; 导?: 导动作 }) {
  const 视图中 = useViewAs();
  const [开, set开] = useState(false);
  const [行, set行] = useState<归属显示行[] | null>(null);
  const [错, set错] = useState(false);
  const [种类, set种类] = useState<string>();
  const [给, set给] = useState<string>(); // 按人 id 筛（同名的两个人分得开）；"" = 由部门分配
  const [月, set月] = useState<string>();
  const [页, set页] = useState(1);

  // 留旧：存完比例和金额重算时旧名单留到新的回来，筛选和页码不动
  const 读 = async (留旧 = false) => {
    set错(false);
    if (!留旧) set行(null);
    try {
      const r = await 取();
      if (r.ok) set行(r.行);
      else set错(true);
    } catch {
      set错(true);
    }
  };
  const 选 = (set: (v?: string) => void) => (v?: string) => { set(v); set页(1); };

  const 全 = 行 ?? [];
  const 中 = 全.filter((r) => (!种类 || r.种类 === 种类) && (给 === undefined || (r.给 ?? "") === 给) && (!月 || 日(r).startsWith(月)));
  const 人们 = [...new Map(全.map((r) => [r.给 ?? "", 归谁(r)]))].map(([value, label]) => ({ value, label }));

  return (
    <>
      <Button onClick={() => { set开(true); set页(1); void 读(); }}>渠道归属</Button>
      <SideDrawer open={开} 宽={640} title="渠道归属" onClose={() => set开(false)} destroyOnHidden>
        {钱 && <CreditPayBox {...钱} 存了={() => void 读(true)} />}
        {错 ? (
          <Space size={8}><span>没读出来</span><Button size="small" onClick={() => void 读()}>重试</Button></Space>
        ) : !行 ? (
          <Skeleton active />
        ) : !全.length ? (
          <span className="muted">还没有</span>
        ) : (
          <>
            <Space size={8} wrap className="chan-credit-filters">
              <FilterSelect aria-label="哪一种" placeholder="全部种类" allowClear className="chan-credit-kind" value={种类} onChange={选(set种类)} options={选项([...new Set(全.map((r) => r.种类))])} />
              <FilterSelect aria-label="归谁" placeholder="归谁" allowClear popupMatchSelectWidth={false} className="chan-credit-who" value={给} onChange={选(set给)} options={人们} />
              <FilterSelect aria-label="月份" placeholder="全部月份" allowClear className="chan-credit-month" value={月} onChange={选(set月)} options={选项([...new Set(全.map((r) => 日(r).slice(0, 7)))].sort().reverse())} />
              {导 && !!中.length && <CreditExport 键们={中.map((r) => r.键)} 导={导} 视图中={视图中} />}
            </Space>
            {!中.length && <div className="muted">没有符合筛选的</div>}
            {中.slice((页 - 1) * 每页, 页 * 每页).map((r) => (
              <div key={r.键} data-credit-row className="chan-credit-row">
                <div>
                  {r.customerId ? <Link href={`/customers/${r.customerId}`}>{r.客户名}<LinkPending /></Link> : <span className="muted">你看不到这位客户</span>}
                  {r.customerId && <> · {r.项目名 ?? "—"}</>}
                  {!!r.金额?.length && r.种类 === "渠道提成" && <> · <span className="nowrap">{合计文字(r.金额.map((x) => ({ 币种: x.币种, 合计: x.数 })))}</span></>}
                  {!!r.该给?.length && <> · <span className="nowrap">该给 {合计文字(r.该给.map((x) => ({ 币种: x.币种, 合计: x.数 })))}{r.要市场管理确认 && " 待确认"}</span></>}
                </div>
                <div className="muted">
                  {r.种类} · {归谁(r)} · <span className="nowrap">{日(r)}</span> · {r.理由}
                  {r.提示 && ` · ${r.提示}`}
                  {r.要市场管理确认 && (r.customerId ? " · 待市场管理确认" : " · 待确认，由看得到这位客户的市场管理或系统管理员定")}
                </div>
                {r.种类 === "协助奖" && r.customerId && r.项目Id && r.来访Id && (
                  <CreditAssistOk key={`${r.项目Id}:${r.来访Id}`} 确认={r.确认} 项目Id={r.项目Id} 来访Id={r.来访Id} 定={视图中 ? undefined : 定} 定了={() => 读(true)} />
                )}
              </div>
            ))}
            {中.length > 每页 && <Pagination size="small" current={页} pageSize={每页} total={中.length} onChange={set页} showSizeChanger={false} className="chan-credit-page" />}
          </>
        )}
      </SideDrawer>
    </>
  );
}
