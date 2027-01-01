"use client";

import { useEffect, useState } from "react";
import { Button, Dropdown, Input, Pagination, Select, Table, Tag, Typography } from "antd";
import { EllipsisOutlined } from "@/components/icons";
import { LongTable, 每页 } from "./LongTable";
import DataListCards, { 全列手机卡 } from "@/components/DataListCards";
import type { 列 } from "@/components/DataList";
import { useNarrow } from "@/lib/roster";
import { smartTime } from "@/lib/utils";
import { useBusiness } from "@/lib/business-client";
import { useViewAs } from "@/components/ViewAsContext";
import { 回收站列表动作, 恢复回收站, 彻底删除回收站 } from "./trash-actions";
import { 撤回验证Action } from "@/actions/project-verify-actions";
import type { 回收站条目 } from "@/lib/enterprise/soft-delete";
import { useConsequence } from "@/components/ConsequenceDialog";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 已并入沉底 } from "./trash-order";
import { WhyOff } from "@/components/SchemeC";

/**
 * 设置 → 回收站（企业版，P9 2026-10-29）：近 30 天删的客户、项目、联系人、沟通记录。
 * 随客户一起删的不单列，算在客户那一行的「连带」里，恢复客户时一起回来。
 * 系统管理员、回收站副手能看能恢复；彻底删除只有系统管理员，点了还要再确认一次。
 * 宽度：设置正文 1024 宽时 494、开着 AI 栏时 370 上下，只给时间、按钮两列定宽（合计 196），名称列分剩下的
 */
export default function TrashTab() {
  // 不弹顶部提示（原型 g.save / g.notice）：成没成写在页签底部的就地小条；两处确认换后果框（P-界面-40）
  const [就地, 提示条] = useSettingsNote();
  const [问后果, 后果框] = useConsequence();
  const b = useBusiness();
  const [行, set行] = useState<回收站条目[] | null>(null);
  const [能真删, set能真删] = useState(false);
  const [读不到, set读不到] = useState<string | null>(null);
  const [忙, set忙] = useState<string | null>(null);
  const 视图中 = useViewAs(); // 看别人时照常翻页，恢复、彻底删除灰着

  const [词, set词] = useState("");
  const [类, set类] = useState<回收站条目["表"] | "">("");
  const [页, set页] = useState(1);
  const 窄 = useNarrow("(max-width: 767px)");
  const 叫 = (t: 回收站条目["表"]) => ({ Customer: b.customer, Project: "项目", Contact: "联系人", FollowUp: "沟通记录" })[t];
  const 连带话 = (c: NonNullable<回收站条目["连带"]>) =>
    [c.联系人 && `${c.联系人} 位联系人`, c.项目 && `${c.项目} 个项目`, c.沟通记录 && `${c.沟通记录} 条沟通记录`].filter(Boolean).join("、");

  const 拉 = () =>
    回收站列表动作()
      .then((r) => {
        if (!r.ok) { set读不到(r.error); set行([]); return; }
        set读不到(null);
        set能真删(r.能彻底删除);
        set行(r.条目);
      })
      .catch(() => { set读不到("回收站没读出来。"); set行([]); });
  useEffect(() => { void 拉(); }, []);

  /** 项目恢复要换负责人、线索在验证中（X-77）：问一句，撤回验证再恢复（撤回只有提交验证的人和系统管理员能做，后台再核） */
  function 撤了再恢(r: 回收站条目, 原因: string) {
    void 问后果({
      题: "撤回验证再恢复？",
      危: false,
      后果: [
        { 标: "验证中", 级: "警", 话: 原因 },
        { 标: "之后", 话: "撤回后线索回到提交验证前（暂未判定），留一行痕" },
      ],
      是: "撤回验证并恢复",
      做: async () => {
        const w = await 撤回验证Action(r.id).catch(() => ({ ok: false as const, error: "撤回没能完成，请重试" }));
        if (!w.ok) return w;
        void 恢(r);
        return { ok: true };
      },
    });
  }

  async function 恢(r: 回收站条目) {
    set忙(r.id);
    try {
      const x = await 恢复回收站(r.表, r.id).catch(() => ({ ok: false as const, error: "恢复没能完成，请重试" }));
      if (!x.ok && r.表 === "Project" && x.error.includes("先撤回验证")) return 撤了再恢(r, x.error);
      if (!x.ok) return void 就地.error(x.error);
      // 1212A-70g：别线项目不跟客户走时，服务端回了原因（说明），原样写在提示里（提醒调，多停几秒）
      const 说明 = "说明" in x && typeof x.说明 === "string" ? x.说明 : "";
      (说明 ? 就地.warning : 就地.success)(`已恢复${叫(r.表)}「${r.名称}」${x.连带 ? `，连同 ${x.连带} 条一起` : ""}${说明 ? `；${说明}` : ""}`);
      await 拉();
    } finally {
      set忙(null);
    }
  }

  function 真删(r: 回收站条目) {
    const 连 = r.连带 ? 连带话(r.连带) : "";
    // 客户真删会把名下的一起级联删掉，早些时候单独删、还在回收站里能恢复的也在内：点名写出来（11-03 C2-3）
    const 单删的 = r.表 === "Customer" ? (行 ?? []).filter((x) => x.客户?.id === r.id) : [];
    const 单删话 = 单删的.length
      ? `另外单独删的${单删的.slice(0, 3).map((x) => `${叫(x.表)}「${x.名称}」`).join("、")}${单删的.length > 3 ? ` 等 ${单删的.length} 条` : ""}也会一起彻底删掉，不能再恢复。`
      : "";
    void 问后果({
      题: `彻底删除${叫(r.表)}「${r.名称}」？`,
      后果: [
        { 标: "找不回", 级: "危", 话: `删了就找不回来了${连 ? `，${连}一起删掉` : ""}${r.表 === "Customer" ? "；名下的待办、计划、合同也一起删" : ""}` },
        ...(单删话 ? [{ 标: "一起删", 级: "危" as const, 话: 单删话 }] : []),
        // 有交易记录、进了平台批次的到期也留着，和行上「不会自动清」说一样的话
        ...(r.有已确认回款 || r.进了批次 || r.有低价记录 ? [] : [{ 标: "不急", 级: "常" as const, 话: `放着就好，还剩 ${r.剩几天} 天，到了会自动清掉` }]),
      ],
      是: "彻底删除",
      做: async () => {
        set忙(r.id);
        try {
          const x = await 彻底删除回收站(r.表, r.id).catch((出错) => ({ ok: false as const, error: 动作出错话(出错, "没能删掉，请重试") }));
          if (!x.ok) return x;
          就地.success(`已彻底删除${叫(r.表)}「${r.名称}」`);
          await 拉();
          return { ok: true };
        } finally {
          set忙(null);
        }
      },
    });
  }

  // 筛选在拉回来的整份清单上做（服务端按类型各取近 30 天的，不分页）；彻底删除的「一起删」仍照整份 行 算
  const 搜词 = 词.trim().toLowerCase();
  const 列出 = (行 ?? []).filter((r) => (!类 || r.表 === 类) && (!搜词 || `${r.名称} ${r.客户?.name ?? ""}`.toLowerCase().includes(搜词)));
  const 更多钮 = (r: 回收站条目, 灰: boolean) => (
    <Dropdown trigger={["click"]} disabled={灰} menu={{ items: [{ key: "purge", danger: true, label: "彻底删除", onClick: () => 真删(r) }] }}>
      <Button data-set-id="trash.act.trashtab3" type="text" className="lt-hit" aria-label={`「${r.名称}」更多操作`} disabled={灰} icon={<EllipsisOutlined />} />
    </Dropdown>
  );

  const 时间格 = (v: string, r: 回收站条目) => (
    <>
      {smartTime(new Date(v))}
      <Typography.Text type={!r.有已确认回款 && !r.进了批次 && !r.有低价记录 && r.剩几天 <= 3 ? "danger" : "secondary"} style={{ display: "block", fontSize: 12 }}>
        {r.有已确认回款 ? <><span className="set-trash-nobr">已有交易记录，</span><span className="set-trash-nobr">不会自动清</span></> : r.进了批次 ? <><span className="set-trash-nobr">进了平台结算批次，</span><span className="set-trash-nobr">不会自动清</span></> : r.有低价记录 ? <><span className="set-trash-nobr">有低价成交记录，</span><span className="set-trash-nobr">不会自动清</span></> : `还剩 ${r.剩几天} 天`}
      </Typography.Text>
    </>
  );
  const 操作格 = (r: 回收站条目) => r.已并入 ? (
    // 已并入的：两颗都灰着，悬停 / 点一下说只能在 A 上撤回
    <WhyOff why={r.表 === "Contact" ? `已合成进「${r.已并入.名}」，只能在「${r.已并入.名}」所在的客户上撤回合成` : `只能在「${r.已并入.名}」上撤回合并`} placement="topRight" className="mrg-trash-acts mrg-trash-off" testid="trash-merged-acts">
      <Button className="lt-hit" disabled>恢复</Button>
      {能真删 && <span className="mrg-trash-x">{更多钮(r, true)}</span>}
    </WhyOff>
  ) : (
    <span className="set-trash-acts">
      <WhyOff why={r.客户?.也删了 && `先恢复${b.customer}「${r.客户.name}」`}><Button data-set-id="trash.act.trashtab2"
        className="lt-hit"
        loading={忙 === r.id}
        disabled={视图中 || !!r.客户?.也删了}
        onClick={() => 恢(r)}
      >
        恢复
      </Button></WhyOff>
      {能真删 && 更多钮(r, !!视图中 || 忙 === r.id)}
    </span>
  );
  // 手机：一条一张卡（列表页同一套手机卡），名字占一整行、写全
  const 卡列: 列<回收站条目>[] = [
    { key: "name", title: "名称", render: (_, r) => <span>{r.名称 || "（没写内容）"}</span> },
    { key: "type", title: "类型", render: (_, r) => <Tag style={{ marginInlineEnd: 0 }}>{叫(r.表)}</Tag> },
    { key: "cust", title: b.customer, render: (_, r) => r.客户 ? `${r.客户.name}${r.客户.也删了 ? "（也在回收站里）" : ""}` : null },
    { key: "merged", title: "已并入", render: (_, r) => r.已并入 ? <span data-testid="trash-merged">→ {r.已并入.名}</span> : null },
    { key: "with", title: "连带", render: (_, r) => (r.连带 && 连带话(r.连带)) || null },
    { key: "deletedAt", title: "删除时间", render: (_, r) => <span>{时间格(r.deletedAt, r)}</span> },
    { key: "act", title: "", render: (_, r) => 操作格(r) },
  ];
  const 排好 = 已并入沉底(列出);
  const 出卡 = 窄 && 行 !== null && 排好.length > 0;
  const 页内 = Math.min(页, Math.max(1, Math.ceil(排好.length / 每页)));

  return (
    <>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 14 }}>
        删了的{b.customer}、项目、联系人、沟通记录先放这里，30 天内能恢复，过了自动清掉。删{b.customer}时连带的那些跟着{b.customer}一起回来。
      </Typography.Paragraph>
      <LongTable 条={<>
        <Select data-set-id="trash.type" aria-label="按类型筛回收站" className="ml-type" value={类} onChange={(v) => { set类(v); set页(1); }}
          options={[{ value: "", label: "全部类型" }, ...(["Customer", "Project", "Contact", "FollowUp"] as const).map((t) => ({ value: t, label: 叫(t) }))]} />
        <Input.Search data-set-id="trash.search" aria-label="按名称搜回收站" className="ml-search" placeholder={`名称 / ${b.customer}`} allowClear value={词} onChange={(e) => { set词(e.target.value); set页(1); }} />
        {行 && !读不到 && <span className="ml-count" role="status">共 {列出.length} 条</span>}
      </>}>
      {出卡 ? (
        <div className="set-trash-cards">
          <DataListCards<回收站条目> 行={排好.slice((页内 - 1) * 每页, 页内 * 每页)} 卡={全列手机卡(卡列, { 名: "name", 空不画: true })} 列={卡列} 亮={[]} 去={() => {}} />
          <Pagination className="set-trash-page" current={页内} pageSize={每页} total={排好.length} onChange={set页} showSizeChanger={false} hideOnSinglePage />
        </div>
      ) : (
      <Table<回收站条目> data-set-id="trash.table"
        className="set-trash-table"
        rowClassName={(r) => (r.已并入 ? "set-trash-merged" : "")}
        rowKey={(r) => `${r.表}:${r.id}`}
        size="middle"
        // K6（设计语言 E4，29K⑧）：按列宽排（同成员表）。原来自动排，长客户名的省略号量的是整串，名称列按全长撑开，
        // 1024 宽（正文 494）表格伸出正文 42px、长名字 64px。现在名称列分剩下的宽、放不下省略号。是 bug 修复，所有主题都生效
        tableLayout="fixed"
        loading={行 === null}
        dataSource={排好}
        pagination={{ pageSize: 每页, current: 页, onChange: set页, showSizeChanger: false, hideOnSinglePage: true }}
        locale={{
          emptyText: 读不到 ? (
            <span>
              {读不到}
              <Button data-set-id="trash.act.trashtab1" type="link" size="small" onClick={() => { set行(null); void 拉(); }}>再读一次</Button>
            </span>
          ) : 搜词 || 类 ? "没有匹配的记录" : "回收站是空的",
        }}
        columns={[
          {
            title: "删了什么",
            render: (_, r) => (
              <>
                <span style={{ display: "flex", gap: 6, alignItems: "baseline", minWidth: 0 }}>
                  <Tag style={{ marginInlineEnd: 0, flex: "none" }}>{叫(r.表)}</Tag>
                  <Typography.Text ellipsis={{ tooltip: r.名称 }} style={{ minWidth: 0 }}>{r.名称 || "（没写内容）"}</Typography.Text>
                </span>
                {r.客户 && (
                  <Typography.Text type="secondary" ellipsis={{ tooltip: r.客户.name }} style={{ display: "block", fontSize: 12 }}>
                    {b.customer}：{r.客户.name}{r.客户.也删了 ? "（也在回收站里）" : ""}
                  </Typography.Text>
                )}
                {/* 合并客户第一批（11-25）：并掉的客户、合成掉的联系人「已并入 → A」，只能在 A 上撤回 */}
                {r.已并入 && <span className="mrg-trash-into" title={`已并入 → ${r.已并入.名}`} data-testid="trash-merged">已并入 → {r.已并入.名}</span>}
                {r.连带 && 连带话(r.连带) && (
                  <Typography.Text type="secondary" style={{ display: "block", fontSize: 12 }}>连带 {连带话(r.连带)}</Typography.Text>
                )}
              </>
            ),
          },
          {
            title: "删除时间",
            dataIndex: "deletedAt",
            // 132：「有已确认的回款，」一整句放得下（两行、第二行「不会自动清」），不会折成三行 / 孤字
            width: 132,
            render: (v: string, r) => 时间格(v, r),
          },
          {
            title: "",
            width: 96,
            align: "right",
            render: (_, r) => 操作格(r),
          },
        ]}
      />
      )}
      </LongTable>
      {提示条}
      {后果框}
    </>
  );
}
