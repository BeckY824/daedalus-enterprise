"use client";

import { useEffect, useState } from "react";
import { App, Button, Input, Table, Tag, Typography } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import { LongTable, 每页 } from "./LongTable";
import { smartTime } from "@/lib/utils";
import { useBusiness } from "@/lib/business-client";
import { 最近批次, 撤销批次 } from "@/app/(app)/customers/import-actions";
import { 可撤批数, 太早撤销话, type 批次 } from "@/app/(app)/customers/import-batch";
import { WhyOff } from "@/components/SchemeC";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 出错原话 } from "@/lib/stale-deploy";

/** 一次最多拉这么多批（分页和搜索都在拉回来的这些上做）；到顶了写明白 */
const 最多批 = 1000;

/**
 * 设置页的「导入记录」栏：最近几批导入，每批一颗撤销。
 *
 * **为什么撤销要在这儿而不只在导完那一屏。**
 * 导完那一屏的撤销只救得了「当场就发现导错了」的人。
 * 真实的情形是第二天翻客户列表才发现号码那一列错位了——
 * 那时候导入抽屉早就关了，而这批数据有几百条，手工删不现实。
 *
 * 撤销的分寸和那一屏完全一致（同一个 server action）：
 * 新建的删掉、补上的还原，**导入之后被人动过的那几位留着并说清是哪几位**。
 */
export default function ImportsTab({ 上面还有 }: { /** 同一页上面还有一张企业版批次表：空着时说清那边导的不在这里（T-1552） */ 上面还有?: boolean }) {
  // 撤销没成的原因写在这一页签底部的就地小条（原型 g.notice，不弹顶部提示）；撤完的结果框留着（要读没动的是哪几位）
  const { modal } = App.useApp();
  const [问后果, 后果框] = useConsequence();
  const [就地, 提示条] = useSettingsNote();
  const 叫法 = useBusiness();
  const [行, set行] = useState<批次[] | null>(null);
  const [忙, set忙] = useState<string | null>(null);
  /** 读失败了。原来失败也当成空列表，显示「还没有导入过」——人会以为导入记录丢了（排查 D8） */
  const [读不到, set读不到] = useState(false);

  const [词, set词] = useState("");
  const [页, set页] = useState(1);
  const 搜词 = 词.trim().toLowerCase();
  const 列出 = (行 ?? []).filter((b) => !搜词 || `${b.fileName} ${b.userName}`.toLowerCase().includes(搜词));

  // 按拉回来的整份顺序数，不受搜索、翻页影响
  const 近 = new Set((行 ?? []).slice(0, 可撤批数).map((b) => b.id));
  const 挡话 = (b: 批次) => b.撤挡话 ?? (近.has(b.id) ? undefined : 太早撤销话);

  const 拉 = () =>
    最近批次(最多批)
      .then((r) => {
        if (!Array.isArray(r)) throw new Error("导入记录返回的形状不对");
        set读不到(false);
        set行(r);
      })
      .catch(() => {
        set读不到(true);
        set行([]);
      });
  useEffect(() => {
    void 拉();
  }, []);

  async function 撤(b: 批次) {
    set忙(b.id);
    try {
      const r = await 撤销批次(b.id).catch((e: unknown) => ({ ok: false as const, error: 出错原话(e, "撤销没能完成，请重试") }));
      if (!r.ok) return r; // 原因写在后果框里，框不关
      const 尾 = r.没动.length
        ? `。有 ${r.没动.length} 位没动：${r.没动.slice(0, 5).map((x) => `${x.name}（${x.原因}）`).join("、")}${r.没动.length > 5 ? " 等" : ""}`
        : "";
      modal.success({ title: "已撤销这一批", content: `删掉 ${r.删掉} 条，还原 ${r.还原} 条${尾}` });
      await 拉();
    } finally {
      set忙(null);
    }
  }

  return (
    <>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 14 }}>
        {上面还有 ? "这里只列在首页或 AI 对话框里导入的，和早先从客户列表导入的。" : ""}每一次导入都是一个批次，整批可以撤销。撤销会删掉这一批新建的记录、还原这一批补上的空字段。导入之后你已经改过、或者已经有跟进记录的那几位会留着，撤销时会告诉你是哪几位。
      </Typography.Paragraph>
      <LongTable 条={<>
        <Input.Search data-set-id="imports.search" aria-label="按文件名、导入人搜" className="ml-search" placeholder="文件名 / 导入人" allowClear value={词} onChange={(e) => { set词(e.target.value); set页(1); }} />
        {行 && !读不到 && <span className="ml-count" role="status">共 {列出.length} 批{行.length >= 最多批 ? `（只列了最近 ${最多批} 批）` : ""}</span>}
      </>}>
      <Table<批次> data-set-id="imports.table"
        rowKey="id"
        size="middle"
        loading={行 === null}
        dataSource={列出}
        pagination={{ pageSize: 每页, current: 页, onChange: set页, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{
          emptyText: 读不到 ? (
            <span>
              导入记录没读出来。
              <Button data-set-id="imports.act.importstab1" type="link" size="small" onClick={() => { set行(null); void 拉(); }}>
                再读一次
              </Button>
            </span>
          ) : 搜词 ? "没有匹配的批次" : (
            上面还有 ? "还没有在首页或 AI 对话框里导入过。在上面导入的，记录和撤回也在上面那张表里" : "还没有导入过"
          ),
        }}
        /*
          定宽列加起来不能超过设置页正文：1024 宽时只有 494，原来 140 + 100 + 170 + 110 = 520，
          连空表都多出一条 26px 的横滚，文件名那列被挤到没有（10-22 排版普查 #13）。
          「谁导的」并进时间下面一行。开着 AI 栏时正文只剩 370 上下，所以只给时间、撤销两列定宽（合计 188），
          文件名、结果两列分剩下的；结果、「无需撤销」那几个字窄了就折行
        */
        columns={[
          { title: "文件", dataIndex: "fileName", ellipsis: true },
          {
            title: "什么时候",
            dataIndex: "at",
            width: 100,
            render: (v: string, r) => (
              <>
                {smartTime(new Date(v))}
                <Typography.Text type="secondary" ellipsis={{ tooltip: r.userName }} style={{ display: "block", fontSize: 12 }}>
                  {r.userName}
                </Typography.Text>
              </>
            ),
          },
          {
            title: "结果",
            render: (_, r) => (
              <Typography.Text type="secondary" style={{ fontSize: 13 }}>
                新建 {r.created} 条{r.updated ? `，补空 ${r.updated} 条` : ""}
                {r.recordedRows > r.created + r.updated && <div>计数未完成，已记录 {r.recordedRows} 条写入，可撤销</div>}
                {r.没导完 && <div>没导完。如果没人正在导，先撤销这一批，再把整张表重新导一次</div>}
              </Typography.Text>
            ),
          },
          {
            title: "",
            width: 88,
            align: "right",
            render: (_, r) =>
              r.revertedAt ? (
                <Tag>已撤销</Tag>
              ) : r.recordedRows === 0 ? (
                <Typography.Text type="secondary">无写入，无需撤销</Typography.Text>
              ) : !r.能撤 ? (
                <Typography.Text type="secondary">只能看</Typography.Text>
              ) : (
                <WhyOff why={挡话(r)}>
                  <Button data-set-id="imports.table" className="lt-hit" danger disabled={!!挡话(r)} loading={忙 === r.id} onClick={() => void 问后果({
                    题: "撤销这一批导入？",
                    后果: [
                      { 标: "会删掉", 级: "危", 话: r.recordedRows > r.created + r.updated
                        ? `这批计数未完成，将按 ${r.recordedRows} 条写入记录删除新建${叫法.customer}、还原补空字段`
                        : `这一批新建的 ${r.created} 位${叫法.customer}${r.updated ? `、还原 ${r.updated} 位补过空的` : ""}` },
                      { 标: "不动", 话: "导入之后改过档案、记过跟进、建了项目的那几位会留着" },
                    ],
                    是: "撤销", 否: "不了", 做: () => 撤(r),
                  })}>撤销</Button>
                </WhyOff>
              ),
          },
        ]}
      />
      </LongTable>
      {提示条}
      {后果框}
    </>
  );
}
