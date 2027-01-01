"use client";

import { CheckOutlined } from "@/components/icons";
import { useViewAs } from "@/components/ViewAsContext";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Grid, Select, Space, Tag } from "antd";
import CardTable from "./CardTable";
import type { ColumnsType } from "antd/es/table";
import InlineConfirm from "@/components/InlineConfirm";
import RejectReason from "./RejectReason";
import ApproveNote from "@/components/ApproveNote";
import { fmtDateTime } from "@/lib/utils";
import type { 重复咨询栏, 重复咨询待办行, 二次新建审批行 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import { 选待办, 审二次新建申请 } from "./repeat-actions";
import { WhyOff } from "@/components/SchemeC";
import { 行选 } from "@/lib/flash";
import { useFocusFlash } from "@/lib/use-focus-flash";

const 时刻 = (d: Date | string | null) => (d ? fmtDateTime(d) : "");
const 省略 = { ellipsis: true } as const;
const 断网 = { ok: false as const, error: "没办成，网络可能断了，再点一次" };

/**
 * 重复咨询两张卡（E-850）：上面「待我选」（客户有一条重复咨询：自己继续跟 / 邀请项目组员协同，90 分钟没选默认把直属上级加进项目组），
 * 下面「二次新建待审」（同一号码 30 天内第二次新建：批准 / 拒绝）。没有内容整栏不出现。表格固定列宽、单元格省略号。
 */
export default function RepeatCards({ 栏 }: { 栏: 重复咨询栏 }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  // 窄屏（<768）操作列不 sticky：340px 的固定列在 375 手机上比容器还宽，会盖住客户 / 项目列；窄屏改随表格横向滚动
  const 宽屏 = !!Grid.useBreakpoint().md;
  const 固定右 = 宽屏 ? ("right" as const) : undefined;
  const [忙, set忙] = useState<string | null>(null);
  const [行错, set行错] = useState<{ id: string; 话: string } | null>(null);
  const [忙哪颗, set忙哪颗] = useState<"自己" | "邀请" | null>(null);
  const [成了, set成了] = useState<string | null>(null);
  const 在跑 = useRef(false);
  const [邀请选, set邀请选] = useState<Record<string, string | undefined>>({});
  const [附言, set附言] = useState<Record<string, string>>({});
  useFocusFlash((v) => (栏.待办.some((r) => r.id === v) || 栏.待审.some((r) => r.id === v) ? 行选(v) : null));
  if (!栏.待办.length && !栏.待审.length && !成了) return null;

  // 点一下就提交（在跑锁防连点）；成功后留一句话，刷新后这一行消失也看得见
  const 跑 = async (id: string, 哪颗: "自己" | "邀请" | null, 成话: string | null, 做: () => Promise<{ ok: true } | { ok: false; error: string }>) => {
    if (在跑.current) return { ok: false as const, error: "" };
    在跑.current = true;
    set忙(id);
    set忙哪颗(哪颗);
    set行错(null);
    const r = await 做().catch(() => 断网);
    在跑.current = false;
    set忙(null);
    set忙哪颗(null);
    if (r.ok) { if (成话) set成了(成话); router.refresh(); return { ok: true }; }
    set行错({ id, 话: r.error });
    return r;
  };

  const 待办列: ColumnsType<重复咨询待办行> = [
    { title: "客户", dataIndex: "客户名", width: 120, ...省略 },
    { title: "项目", dataIndex: "项目名", width: 120, ...省略 },
    { title: "录入的人", dataIndex: "触发人", width: 80, ...省略 },
    { title: "收到时间", dataIndex: "收到时间", width: 136, render: 时刻 },
    { title: "默认协同时间", dataIndex: "到期时间", width: 136, render: 时刻 },
    {
      title: "", key: "op", hidden: 视图中, width: 340, fixed: 固定右, render: (_, r) => (
        <div className="ls-at-op">
          <Space size={4} wrap={false}>
            <Select
              size="small" showSearch optionFilterProp="label" placeholder="邀请组员协同" className="rc-invite-sel" value={邀请选[r.id]}
              options={栏.候选.map((u) => ({ value: u.id, label: u.name }))} onChange={(v: string) => set邀请选((x) => ({ ...x, [r.id]: v }))}
            />
            <WhyOff why={!邀请选[r.id] && "先选要邀请的同事"} placement="topRight"><Button size="small" disabled={!邀请选[r.id] || (!!忙 && 忙 !== r.id)} loading={忙 === r.id && 忙哪颗 === "邀请"} onClick={() => void 跑(r.id, "邀请", `已邀请${栏.候选.find((u) => u.id === 邀请选[r.id])?.name ?? "同事"}协同（${r.客户名}）`, () => 选待办(r.id, 邀请选[r.id]))}>邀请协同</Button></WhyOff>
            <Button size="small" type="primary" disabled={!!忙 && 忙 !== r.id} loading={忙 === r.id && 忙哪颗 === "自己"} onClick={() => void 跑(r.id, "自己", `已选：自己继续跟（${r.客户名}）`, () => 选待办(r.id))}>我自己继续跟</Button>
          </Space>
          {行错?.id === r.id && <div className="ls-row-err" role="alert">{行错.话}</div>}
        </div>
      ),
    },
  ];
  const 待审列: ColumnsType<二次新建审批行> = [
    { title: "申请人", dataIndex: "申请人", width: 110, ...省略, render: (v: string, r) => <>{v}{r.转来的 && <Tag className="rc-tag-gap">超时转来</Tag>}</> },
    { title: "号码", dataIndex: "号码", width: 150, ...省略 },
    { title: "新客户名", dataIndex: "新客户名", width: 160 },
    { title: "不是同一客户的理由", dataIndex: "理由", width: 200, render: (v: string, r) => <>{v}{r.上次被拒 && <div>{r.上次被拒}</div>}</> },
    { title: "上次新建", dataIndex: "上次新建", width: 150, render: 时刻 },
    { title: "提交时间", dataIndex: "提交时间", width: 150, render: 时刻 },
    {
      title: "", key: "op", hidden: 视图中, width: 300, fixed: 固定右, render: (_, r) => (
        <div className="ls-at-op">
          <Space size={4} wrap>
            <ApproveNote 值={附言[r.id] ?? ""} 改={(v) => set附言((x) => ({ ...x, [r.id]: v }))} 忙={!!忙} />
            <RejectReason 禁={!!忙 && 忙 !== r.id} 忙={忙 === r.id} 做={(因) => void 跑(r.id, null, null, () => 审二次新建申请(r.id, false, 因))} />
            <InlineConfirm 问="对方可以重新提交新建" 是="批准" 中性 做={() => 跑(r.id, null, null, () => 审二次新建申请(r.id, true, undefined, 附言[r.id]))}>
              <Button size="small" type="primary" disabled={!!忙 && 忙 !== r.id}>批准</Button>
            </InlineConfirm>
          </Space>
          {行错?.id === r.id && <div className="ls-row-err" role="alert">{行错.话}</div>}
        </div>
      ),
    },
  ];

  return (
    <>
      {成了 && <div role="status" className="cu-said wmod wmod-bar"><CheckOutlined aria-hidden /> {成了}</div>}
      {!!栏.待办.length && (
        <Card title="重复咨询：待我选" size="small" className="wmod">
          <CardTable rowKey="id" 列={待办列} 行={栏.待办} 名="客户名" x={932} />
        </Card>
      )}
      {!!栏.待审.length && (
        <Card title="同一号码 30 天内再次新建：等我审批" size="small" className="wmod">
          <CardTable rowKey="id" 列={待审列} 行={栏.待审} 名="申请人" x={1220} />
        </Card>
      )}
    </>
  );
}
