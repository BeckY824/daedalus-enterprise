"use client";

import { 看别人时收 } from "@/components/ViewAsContext";
import { useState } from "react";
import { Alert, Button, Card, Modal, Skeleton, Table, Tag } from "antd";
import EmptyBlock from "@/components/EmptyBlock";
import type { ColumnsType } from "antd/es/table";
import { PageHead } from "@/components/ui";
import PageBack from "@/components/PageBack";
import { dayjs } from "@/lib/utils";
import type { 我的挂靠 } from "@/lib/enterprise/attach-approval";
import type { 客户只读卡 } from "@/lib/enterprise/customer-readonly-card";
import { 卡内容 } from "../[id]/CustomerReadonlyCard";
import type { 待补建栏 } from "@/lib/enterprise/repeat-unbuilt";
import { 打开挂靠只读卡 } from "./actions";
import type { 重复咨询栏 } from "@/lib/enterprise/repeat-inquiry-v1-board";
import UnbuiltCard from "./UnbuiltCard";
import RepeatCards from "./RepeatCards";

const 时刻 = (d: Date | string | null) => (d ? dayjs(d).format("YYYY-MM-DD HH:mm") : "");
const 省略 = { ellipsis: true } as const;

/**
 * 重复客户处理：重复咨询待办 / 审批（RepeatCards）、我的查看记录、重复咨询待补建（UnbuiltCard）。
 * 查看申请（P-挂靠-02）已取消（E-850），审批卡没有了；申请过的人才有「我的查看记录」，已批准、没过期的点开只读卡。
 * 客户名、人名可能很长：表格固定列宽、单元格省略号，窄屏不横向溢出。
 * 下面接「重复咨询待补建」（UnbuiltCard，P-公海-15 后半）：不给看的人（销售等）整栏不出现
 */
function AttachView({ 我的, 待补建 = { 管: null, 我交的: [] }, 重复咨询 = { 待办: [], 候选: [], 待审: [] }, 只读天数 = 90 }: { 我的: 我的挂靠[]; 待补建?: 待补建栏; 重复咨询?: 重复咨询栏; 只读天数?: number }) {
  const [卡, set卡] = useState<{ 开着: boolean; 卡: 客户只读卡 | null; 错: string | null }>({ 开着: false, 卡: null, 错: null });

  const 开卡 = async (id: string) => {
    set卡({ 开着: true, 卡: null, 错: null });
    const r = await 打开挂靠只读卡(id).catch(() => ({ ok: false as const, error: "没打开，网络可能断了，再点一次" }));
    set卡({ 开着: true, 卡: r.ok ? r.卡 : null, 错: r.ok ? null : r.error });
  };

  /** 一条都没有时只给一句话，不留白页也不摆空卡（待补建那栏：管 = null 是不给看，空的是没有要处理的，T-0839；我交的空 = 没交过） */
  const 全空 = !我的.length && !重复咨询.待办.length && !重复咨询.待审.length && !待补建.管?.length && !待补建.我交的.length;
  const 我的列: ColumnsType<我的挂靠> = [
    { title: "客户", dataIndex: "客户名", width: 180, ...省略, render: (v: string | null) => v ?? "—" },
    { title: "撞的", dataIndex: "撞的", width: 180, ...省略 },
    { title: "状态", dataIndex: "状态", width: 120, render: (v: 我的挂靠["状态"]) => <Tag color={v === "已批准" ? "green" : v === "没批准" || v === "已失效" || v === "已关闭" ? "default" : v === "客户已进公海" ? "orange" : "blue"}>{v}</Tag> },
    { title: "申请时间", dataIndex: "申请时间", width: 150, render: 时刻 },
    { title: "", key: "op", width: 110, render: (_, r) => r.状态 === "已批准" && <Button size="small" onClick={() => void 开卡(r.id)}>打开只读卡</Button> },
  ];

  return (
    <div className="wmod-page wmod-ctl">
      <PageBack href="/projects" 文字="返回项目" testid="attach-back" />
      <PageHead title="重复客户处理" subtitle="重复咨询的待办和审批在这里处理" />
      <div className="wmod-stack">
        <RepeatCards 栏={重复咨询} />
        {!!我的.length && (
          <Card title="我的查看记录" className="wmod" size="small" extra={`批准起 ${只读天数} 天内可打开`}>
            <Table rowKey="id" size="small" columns={我的列} dataSource={我的} pagination={false} tableLayout="fixed" scroll={{ x: 710 }} />
          </Card>
        )}
        {全空 && <Card size="small" className="wmod"><EmptyBlock title="没有要处理的重复客户" /></Card>}
        <UnbuiltCard 栏={待补建} />
      </div>
      <Modal open={卡.开着} title="客户资料（只读）" footer={<Button onClick={() => set卡((x) => ({ ...x, 开着: false }))}>关闭</Button>} onCancel={() => set卡((x) => ({ ...x, 开着: false }))} destroyOnHidden>
        {卡.错 ? <Alert type="warning" showIcon title={卡.错} /> : 卡.卡 ? <卡内容 卡={卡.卡} 没给的说法="不在你自己的项目上，联系方式不显示" /> : <Skeleton active paragraph={{ rows: 4 }} />}
      </Modal>
    </div>
  );
}

/** 看别人视角：这个文件只有「打开只读卡」（只读不写），没有要收的；下面两栏的写入钮各自收 */
export default 看别人时收(AttachView, {});
