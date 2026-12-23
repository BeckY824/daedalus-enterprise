"use client";
import { useState, type ReactNode } from "react";
import { Button, Checkbox, Empty, Input, Popconfirm, Radio, Select, Space, Switch, Table, Tag, Typography } from "antd";
import { DownOutlined, ThunderboltOutlined, UpOutlined } from "@ant-design/icons";
import { SchemeAct, SchemeBar, type SchemeKind, WhyOff } from "@/components/SchemeC";
import { 列数上限 } from "@/lib/import/parse";
import { 字段表, 像表头, type 字段名 } from "@/lib/import/fields";
import { 改动键 } from "@/lib/import/plan";
import { 粘贴字数上限, type 编造格, type 粘贴结果 } from "@/lib/import/paste";
import { 样例行数 } from "@/lib/jev/columns";
import type { 预览, 导入方案, 撞已有 } from "./import-actions";
import { 外贸精简, type BusinessConfig } from "@/lib/business-config";
import AiWait from "@/components/AiWait";
import { AiRemaining, useAiOutOfCredits } from "@/components/AiCost"; import { AI用完话 } from "@/lib/disabled-why";

/**
 * 报第几行时怎么说（审查 D15）。行号按文件那条路算（1 是表头，第一条数据是 2，人照着去 Excel 里找）；
 * 可粘贴那条路没有人看得见的表头——上面写「读到了粘贴的文本（3 行）」，警告里却说「第 4 行」。
 * 粘贴的就按人看到的第几条说。
 */
export function 第几行(行号: number, 粘贴: boolean): string {
  return 粘贴 ? `第 ${行号 - 1} 条` : `第 ${行号} 行`;
}

/** 核对项：标题进摘要行，详情收进「展开核对」面板（方案 C，业务文案不改） */
export type 核对项 = { key: string; 标题: string; 详情?: ReactNode; testid?: string };

function 展开钮({ 开, set开, n }: { 开: boolean; set开: (v: boolean) => void; n?: number }) {
  return (
    <SchemeAct testid="import-check-toggle" onClick={() => set开(!开)}>
      {开 ? "收起核对" : n && n > 1 ? `展开核对 (${n})` : "展开核对"} {开 ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}
    </SchemeAct>
  );
}

function 核对面板({ 项, 带id }: { 项: 核对项[]; 带id: boolean }) {
  return (
    <div className="sc-panel">
      {项.map((x) => (
        <div key={x.key} className="sc-panel-row sc-panel-row-block" data-testid={带id ? x.testid : undefined}>
          <b>{x.标题}</b>
          {x.详情 ? <div className="sc-bar-sub-flush">{x.详情}</div> : null}
        </div>
      ))}
    </div>
  );
}

/**
 * 导入CheckBar：1 条单行 SchemeBar。只有 1 项时摘要是它的标题；同时命中多项（黄色核对项）聚合成「N 项需要核对」+「展开核对 ▾」。
 * 红色拦截传 kind="err"（单行玫红条）。testid 挂在外层，条和展开面板都在里面
 */
export function CheckBar({ kind = "warn", label, 项, testid, 外距 = 14, 默认开 = false }: { kind?: SchemeKind; label?: string; 项: 核对项[]; testid?: string; 外距?: number; 默认开?: boolean }) {
  const [开, set开] = useState(默认开);
  if (!项.length) return null;
  const 多 = 项.length > 1;
  const 摘要 = 多 ? `${项.length} 项需要核对：${项.map((x) => x.标题).join("；")}` : 项[0].标题;
  const 有详情 = 多 || !!项[0].详情;
  return (
    <div className={外距 === 0 ? "sc-check" : "sc-check sc-check-gap"} data-testid={testid ?? (多 ? "import-check-summary" : 项[0].testid)}>
      <SchemeBar
        kind={kind}
        label={label ?? (kind === "err" ? "进不来" : kind === "info" ? "提示" : "待核对")}
        role={kind === "err" ? "alert" : "status"}
        actions={有详情 ? <展开钮 开={开} set开={set开} n={多 ? 项.length : undefined} /> : undefined}
      >
        {摘要}
      </SchemeBar>
      {开 && <核对面板 项={项} 带id={多} />}
    </div>
  );
}

/** 导入抽屉（ImportDrawer.tsx）的各一步：粘贴、对列、复核、确认，外加页脚那排按钮。流程和状态在抽屉里 */

export function 页脚({
  步, 忙, 认人列, 看, set步, 去预览, 落库, 撤, 重来, 完成, 这一批, 客户叫法, 认人叫法 = "手机号", 原文未确认 = false, 写入中 = false, 断了 = null,
}: {
  /** 正在一段一段写（2026-10-21）：只留一颗转圈的按钮，别的都不让点 */
  写入中?: boolean;
  /** 写到一半停下了。有批 = 已经写进去一些：只给「接着导」和「撤销已导入的」，不让退回去改了再导一份 */
  断了?: { 写进去: number; 有批: boolean } | null;
  步: number; 忙: boolean; 认人列: number; 看: 预览 | null;
  /** 第 1 步那个灰按钮上的「先指出 X 那一列」：外贸是「电话、WhatsApp、邮箱或微信」 */
  认人叫法?: string;
  原文未确认?: boolean;
  set步: (n: number) => void; 去预览: () => void; 落库: () => void; 撤: () => void; 重来: () => void;
  /** 点「完成」：收起抽屉，列表只显示这一批（审查 D10） */
  完成: () => void;
  /** 刚导进来的这一批：新建几条、补空几条。撤销的确认里要写清会动哪些 */
  这一批: { 新建: number; 补空: number } | null;
  /** 撤销确认里用工作区自己的叫法（第 2 期 2a）：原来写「条新建的记录」 */
  客户叫法: string;
}) {
  if (步 === 0) return null;
  if (步 === 4)
    return (
      <Space style={{ display: "flex", justifyContent: "space-between" }}>
        {/* 整批撤销一次动很多条，和「设置 → 导入记录」里同一个确认（审查 M15）。原来一点就删 */}
        {这一批 && 这一批.新建 + 这一批.补空 > 0 ? <Popconfirm
          title="撤销这一批导入？"
          description={`会删掉这一批新建的 ${这一批?.新建 ?? 0} 位${客户叫法}${这一批?.补空 ? `、还原 ${这一批.补空} 位补过空的` : ""}。导入之后改过档案、记过跟进的那几位会留着。`}
          okText="撤销"
          okButtonProps={{ danger: true }}
          cancelText="不了"
          onConfirm={撤}
        >
          <Button danger loading={忙}>撤销这一批</Button>
        </Popconfirm> : <Typography.Text type="secondary">本批无写入，无需撤销</Typography.Text>}
        <Space>
          <Button onClick={重来}>再导一份</Button>
          <Button type="primary" onClick={完成}>完成</Button>
        </Space>
      </Space>
    );
  if (步 === 3 && 写入中)
    return (
      <Space style={{ display: "flex", justifyContent: "flex-end" }}>
        <Button type="primary" loading>正在导入</Button>
      </Space>
    );
  if (步 === 3 && 断了?.有批)
    return (
      <Space style={{ display: "flex", justifyContent: "space-between" }}>
        {断了.写进去 > 0 ? <Popconfirm
          title="撤销已经导进去的这些？"
          description={`会删掉这一批新建的 ${这一批?.新建 ?? 0} 位${客户叫法}${这一批?.补空 ? `、还原 ${这一批.补空} 位补过空的` : ""}。导入之后改过档案、记过跟进的那几位会留着。`}
          okText="撤销"
          okButtonProps={{ danger: true }}
          cancelText="不了"
          onConfirm={撤}
        >
          <Button danger loading={忙}>撤销已导入的</Button>
        </Popconfirm> : <span />}
        <Button type="primary" onClick={落库} loading={忙}>接着导</Button>
      </Space>
    );
  return (
    <Space style={{ display: "flex", justifyContent: "flex-end" }}>
      <Button onClick={() => set步(步 - 1)} disabled={忙}>上一步</Button>
      {步 === 1 && (
        <WhyOff why={认人列 < 0 ? `先指出${认人叫法}那一列` : 原文未确认 && "先核对原文，确认了才能下一步"} placement="topRight"><Button type="primary" onClick={去预览} loading={忙} disabled={认人列 < 0 || 原文未确认}>
          {认人列 < 0 ? `先指出${认人叫法}那一列` : "下一步"}
        </Button></WhyOff>
      )}
      {步 === 2 && <Button type="primary" onClick={() => set步(3)} disabled={忙}>下一步</Button>}
      {步 === 3 && (
        <WhyOff why={!!看 && 看.新建 + (看.补空 ?? 0) === 0 && "没有能导入的行"} placement="topRight"><Button type="primary" onClick={落库} loading={忙} disabled={!看 || 看.新建 + (看.补空 ?? 0) === 0}>
          {断了 ? "再试一次" : "开始导入"}
        </Button></WhyOff>
      )}
    </Space>
  );
}

/**
 * 第一步的另一条路：粘一段文本。
 *
 * 输入框是哑的——`onChange` 只存字，不触发任何调用。要人按下那颗按钮才走一次模型
 * （见文件头「AI 不自动跑」）。按钮在没接模型、没粘东西、粘超了三种情况下都是灰的，
 * 每一种旁边都写着为什么，而不是灰在那儿让人猜。
 */
function PastePanel({
  原文, set原文, 忙, aiEnabled, 整理, 进度, b,
}: {
  原文: string; set原文: (v: string) => void; 忙: boolean; aiEnabled: boolean; 整理: () => void;
  进度: { 起: number; 出错?: string } | null; b: BusinessConfig;
}) {
  const 称呼 = b.customer;
  const AI已用完 = useAiOutOfCredits();
  const 超了 = 原文.length > 粘贴字数上限;
  /**
   * 一段能直接点来用的例子。**空白页是第一次用的人最容易退出去的地方**——
   * 他手上不一定正好有一段聊天，而「粘一段」这件事光靠一句提示说不清楚。
   * 内容是编的、明显是样例（远山资本 / 平川科技），不会和真数据混。
   */
  const 例子 = [
    "老王 13800001111 远山资本，昨天见过面，说预算要等下个季度",
    "@李娜 138-0000-2222 平川科技 已经加微信，让我周三再联系一次",
    "还有个张总，手机 13700002222，他是老王介绍过来的，暂时只是了解",
  ].join("\n");
  return (
    <>
      <div style={{ background: "var(--brand-bg)", border: "1px solid var(--brand-line)", borderRadius: 10, padding: "12px 14px" }}>
        <Input.TextArea
          value={原文}
          onChange={(e) => set原文(e.target.value)}
          autoSize={{ minRows: 8, maxRows: 18 }}
          disabled={忙 || !aiEnabled}
          placeholder={`把${称呼}名单、群接龙、会议纪要，或者一段微信聊天记录粘进来。\n不用整理成表格，怎么来的就怎么粘。\n\n如：\n王强 13800001111 远山资本 下周三再聊\n李娜，手机 138-0000-2222，平川科技，已经加了微信`}
        />
        <div style={{ marginTop: 10, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          {!原文.trim() && aiEnabled && (
            <Button size="small" type="link" style={{ padding: 0 }} onClick={() => set原文(例子)}>
              没有现成的？先看个例子
            </Button>
          )}
          {进度 ? (
            <div style={{ flex: 1, minWidth: 0 }}>
              <AiWait
                在做={`把这 ${原文.length.toLocaleString()} 字切成一行一${称呼}，每一格都对回原文`}
                起={进度.起}
                出错={进度.出错}
              />
            </div>
          ) : (
            <Typography.Text type={超了 ? "danger" : "secondary"} style={{ fontSize: 12 }}>
              {超了
                ? `超了 ${(原文.length - 粘贴字数上限).toLocaleString()} 字。再多请存成 Excel 走「文件」那条路`
                : `${原文.length.toLocaleString()} / ${粘贴字数上限.toLocaleString()} 字`}
            </Typography.Text>
          )}
          {/* 跑着时不转圈：在做什么、过了几秒，左边那一行已经说了。按钮只负责「现在不能再点」 */}
          <WhyOff why={忙 ? null : !aiEnabled ? "还没配好 AI，整理不了" : AI已用完 ? AI用完话 : !原文.trim() ? "先把内容粘进来" : 超了 && "字数超了，删短些再整理"} placement="topRight"><Button
            type="primary"
            icon={<ThunderboltOutlined />}
            disabled={忙 || !aiEnabled || !原文.trim() || 超了 || AI已用完}
            onClick={整理}
          >
            {AI已用完 ? "AI 次数已用完" : "整理成表格"}
          </Button></WhyOff>
        </div>
      </div>

      {AI已用完 && <div style={{ marginTop: 12 }}><AiRemaining /></div>}
      {!aiEnabled ? (
        <CheckBar
          kind="info"
          label="提示"
          外距={0}
          默认开
          项={[{
            key: "未接模型",
            标题: "这条路要先接上模型",
            详情: (
              <span style={{ fontSize: 13 }}>
                到「设置 → AI 接入」填上接口地址和 API Key 就能用。
                在那之前，<b>从「文件」那条路导 Excel 或 CSV 一样能用</b>，而且不花钱、不走网络。
              </span>
            ),
          }]}
        />
      ) : (
        <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginTop: 14, marginBottom: 0 }}>
          AI 只做一件事：把这段文本<b>切成行和列</b>，每一格都是原文里的原字——不改写、不补全、
          不把「下周三」算成哪一天。切完先给你看，确认无误再往下走。
          长名单按原文行分批处理；失败会保留已完成批次，再点整理只继续剩余部分。修改原文则重新开始。
          <br />
          原文里找不到的格子会被清空并列给你；原文里有、表里没有的手机号也会列出来，
          那多半是有人被漏掉了。
          <br />
          <b>要按上面那颗按钮才跑</b>，一次花一次 AI 次数。文本会发给 AI 模型：默认经我们的模型网关转给模型商（网关不存内容），在设置里填了自己 Key 的直接发给你配的模型商。
        </Typography.Paragraph>
      )}
    </>
  );
}
export { PastePanel as 粘贴面板 };

/** 第二步：每一列对到哪个字段。**认人那一列没指出来就不让走**，见下面那条提示 */
export function 对列({
  表头, 数据, 映射, set映射, 表, 认人列, 文件名, 截断了, b, 没对上的列, set没对上的列, 编造, 漏掉, AI认列, 原文复核,
}: {
  表头: string[]; 数据: string[][]; 映射: (字段名 | null)[]; set映射: (m: (字段名 | null)[]) => void;
  表: ReturnType<typeof 字段表>; 认人列: number; 文件名: string; 截断了?: { 行?: number; 列?: number }; b: BusinessConfig;
  没对上的列: 导入方案["没对上的列"]; set没对上的列: (v: 导入方案["没对上的列"]) => void;
  编造: 编造格[]; 漏掉: string[];
  原文复核?: Pick<粘贴结果, "关联" | "未覆盖"> & { 原文: string; 已确认: boolean; 确认: (v: boolean) => void };
  /**
   * 「让 AI 认一下」（L-076）。不给 = 这个部署没接判断模型、或管理员没打开「导入时让 AI 认列」，就不摆按钮。
   * 点了才发，按钮旁边一句话说清发什么
   */
  AI认列?: { 跑: () => void; 忙: boolean };
}) {
  const 选项 = [{ value: "", label: "没有对应字段" }, ...表.map((f) => ({ value: f.名, label: f.label + (f.必填 ? "（必填）" : "") }))];
  /*
    没对上任何字段的那几列。没表头、但数据里有值的也算，叫「第 N 列」——plan.ts 照这个出处并进备注（2026-10-04 J-056）；
    不列出来的话，人既不知道它们会进备注，也找不到「不导」那个开关
  */
  const 没对上 = 表头.flatMap((h, i) =>
    映射[i] ? [] : h.trim() ? [h.trim()] : 数据.some((r) => (r[i] ?? "").trim()) ? [`第 ${i + 1} 列`] : [],
  );
  const 没表头 = !像表头(表头);
  const 认人话 = {
    标题: 认人列 < 0 ? (外贸精简(b) ? "电话、WhatsApp、邮箱、微信、阿里 ID 至少指出一列" : "手机号那一列必须指出来") : 外贸精简(b) ? "电话是认人的那一列，没有电话拿 WhatsApp、再没有拿邮箱、微信、阿里 ID" : "手机号是认人的那一列",
    详情: 认人列 < 0
      ? `没有它就没法判断表里这些人是不是已经在库里了，导第二次同一份表就是一整份重复数据。`
      : 外贸精简(b)
        ? `同一个号码（或没有号码时同一个邮箱、微信号、阿里 ID）算同一个${b.customer}。按姓名认人我们不做——重名就是把客户挂到别人名下。`
        : `同一个手机号算同一个${b.customer}。按姓名认人我们不做——重名就是把客户挂到别人名下。`,
  };
  const 黄项: 核对项[] = [
    ...(截断了 ? [{
      key: "截断", 标题: "这份表太大，只取了前面一截",
      详情: [
        截断了.行 ? `检测到超过 ${数据.length.toLocaleString("en-US")} 行，本次只保留前 ${数据.length.toLocaleString("en-US")} 条数据。原文件总行数未统计；请拆成每份不超过 ${数据.length.toLocaleString("en-US")} 条后继续导入。` : "",
        截断了.列 ? `检测到超过 ${列数上限} 列，本次只保留前 ${列数上限} 列。原文件总列数未统计；请删除无用列或将需要的列移到前面。` : "",
      ].join(""),
    }] : []),
    ...(认人列 < 0 ? [{ key: "认人", 标题: 认人话.标题, 详情: 认人话.详情 }] : []),
    ...(没表头 ? [{
      key: "没表头", 标题: "这份表好像没有表头——第一行就是第一个人",
      详情: (
        <span>
          第一行里有像电话号码的格子，而表头那一行不该有。
          照现在这样导，<b>第一行那个人会被当成表头吃掉</b>。
          请在 Excel 里最上面插一行、写上每列叫什么，再回来重导。
        </span>
      ),
    }] : []),
    ...(编造.length > 0 ? [{
      key: "编造", 标题: `有 ${编造.length} 格是 AI 编的，已经清空`,
      详情: (
        <span>
          这些字在你粘的原文里找不到：
          {编造.slice(0, 5).map((x) => `${第几行(x.行号, true)}「${x.列名}」写的是「${x.值}」`).join("；")}
          {编造.length > 5 ? ` 等 ${编造.length} 格` : ""}。
          <b>已经按空着处理</b>，不会进库。原文里确实有的话，回上一步补进去再整理一次。
        </span>
      ),
    }] : []),
    ...(漏掉.length > 0 ? [{
      key: "漏掉", 标题: `原文里有 ${漏掉.length} 个手机号没进这张表`,
      详情: (
        <span>
          {漏掉.slice(0, 5).join("、")}
          {漏掉.length > 5 ? ` 等 ${漏掉.length} 个` : ""}。
          这几个人很可能被漏掉了——<b>照现在这样导，他们不会进来</b>。
          回上一步把他们那几行单独粘一次，或者存成 Excel 走文件那条路。
        </span>
      ),
    }] : []),
    ...(原文复核 ? [{
      key: "逐条", 标题: "逐条对照原文后再继续",
      详情: "文字在原文里出现过，不代表姓名、号码和公司属于同一人。下面的定位只是核对线索；跨行、同段多人及单字姓名会标为待核对。发现错配或遗漏，请回上一步分人分行修改原文后重新整理。",
    }] : []),
    ...(原文复核 && 原文复核.未覆盖.length > 0 ? [{
      key: "未覆盖", 标题: `有 ${原文复核.未覆盖.length} 段原文未完整关联到表格，请检查是否漏人`,
      详情: (
        <details open><summary>未覆盖的原文（也可能是标题或说明）</summary>
          {原文复核.未覆盖.map((p) => <div key={p.行号}>原文第 {p.行号} 行：{p.文本}</div>)}
        </details>
      ),
    }] : []),
  ];
  return (
    <>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        读到了 <b>{文件名}</b>：{数据.length} 行、{表头.length} 列。左边是你表里的列，右边选它是什么。
      </Typography.Paragraph>
      {/* 同时命中的黄色核对项聚合成 1 条摘要（方案 C）；认人列对上了是蓝色提示，单独一条 */}
      <CheckBar 项={黄项} />
      {认人列 >= 0 && (
        <CheckBar kind="info" label="认人" 项={[{ key: "认人", 标题: 认人话.标题, 详情: 认人话.详情 }]} />
      )}
      {/*
        粘贴那条路的两条核对（编造格、漏掉的手机号）在上面的黄色摘要里；摆在这一步、表格上面，
        因为这是人第一次看见模型切出来的东西——等到第三步「复核」再说就晚了：那一屏说的是「这一格读不懂」，
        而这两条说的是「这一格根本不该存在」和「这个人不见了」，不是一回事。
      */}
      {原文复核 && (
        <section aria-label="粘贴原文复核" style={{ marginBottom: 16 }}>
          <details style={{ margin: "12px 0" }}>
            <summary>查看完整原文</summary>
            <pre style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>{原文复核.原文}</pre>
          </details>
          <Table size="small" className="tbl-wrap" rowKey="行号" pagination={{ pageSize: 10, showSizeChanger: false }}
            dataSource={原文复核.关联} style={{ margin: "12px 0" }} columns={[
              { title: "整理结果", render: (_, r) => <div>第 {r.行号 - 1} 条：{数据[r.行号 - 2]?.filter(Boolean).join(" · ")}</div> },
              { title: "原文定位", render: (_, r) => <div>{r.待核对 && <Tag color="warning">关联待核对</Tag>}
                {r.原文.map((p) => <div key={p.行号}>第 {p.行号} 行：{p.文本}</div>)}
                {!r.原文.length && "没有找到同段原文，请核对"}</div> },
            ]} />
          <Checkbox checked={原文复核.已确认} onChange={(e) => 原文复核.确认(e.target.checked)}>
            我已逐条核对姓名、联系方式、公司及遗漏提示，确认继续导入这份结果
          </Checkbox>
        </section>
      )}
      {没对上.length > 0 && (
        <CheckBar
          kind="info"
          label="没对上"
          默认开
          项={[{
            key: "没对上",
            标题: `有 ${没对上.length} 列没有对应的字段：${没对上.slice(0, 6).join("、")}${没对上.length > 6 ? " 等" : ""}`,
            详情: (
              <div style={{ fontSize: 13 }}>
                <div style={{ marginBottom: 8 }}>
                  我们不做自定义字段。这几列可以并进<b>备注</b>（写成「表头：值」一行一条），
                  也可以直接不导——但那是看不见的损失：你会以为整份表都进来了。
                </div>
                <Space size={8}>
                  <Switch
                    size="small"
                    checked={没对上的列 !== "丢掉"}
                    onChange={(v) => set没对上的列(v ? "并进备注" : "丢掉")}
                  />
                  <span>{没对上的列 !== "丢掉" ? "并进备注" : "不导，直接丢掉"}</span>
                </Space>
                {AI认列 && (
                  <div style={{ marginTop: 10 }}>
                    <Button size="small" icon={<ThunderboltOutlined />} loading={AI认列.忙} onClick={AI认列.跑}>
                      让 AI 认一下这 {没对上.length} 列
                    </Button>
                    <Typography.Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
                      会把这几列的表头和前 {样例行数} 行发给 AI，其余行不发；认出来的只是下面的默认选项，你还要自己看一眼
                    </Typography.Text>
                  </div>
                )}
              </div>
            ),
          }]}
        />
      )}
      <Table
        size="small"
        className="tbl-wrap"
        pagination={false}
        rowKey="i"
        dataSource={表头.map((h, i) => ({ h, i }))}
        columns={[
          { title: "你表里的列", dataIndex: "h", width: 180, render: (h: string) => <b>{h || <Typography.Text type="secondary">（没有表头）</Typography.Text>}</b> },
          {
            title: "前三行长什么样",
            width: 280,
            render: (_: unknown, r: { i: number }) => (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {数据.slice(0, 3).map((d) => d[r.i]).filter(Boolean).join(" · ") || "（空）"}
              </Typography.Text>
            ),
          },
          {
            title: "导到哪个字段",
            width: 200,
            render: (_: unknown, r: { i: number }) => (
              <Select
                style={{ width: "100%" }}
                value={映射[r.i] ?? ""}
                options={选项.map((o) => ({
                  ...o,
                  // 一个字段只能有一列：已经被别的列占了的置灰，
                  // 两列都往同一个字段填的结果是后一列静悄悄覆盖前一列
                  disabled: o.value !== "" && 映射.some((m, j) => m === o.value && j !== r.i),
                }))}
                onChange={(v) => {
                  const m = [...映射];
                  m[r.i] = (v || null) as 字段名 | null;
                  set映射(m);
                }}
              />
            ),
          },
        ]}
      />
    </>
  );
}

/** 第三步：只列有问题的格子。**一列里同一个写法只让人改一次** */
export function 复核({
  看, 改过, set改过, 表, 粘贴 = false,
}: {
  看: 预览; 改过: Record<string, string>; set改过: (v: Record<string, string>) => void;
  表: ReturnType<typeof 字段表>;
  /** 这张表是粘贴的文本整理出来的：报行号时按第几条说 */
  粘贴?: boolean;
}) {
  const 规格 = new Map(表.map((f) => [f.名, f]));
  if (看.待复核.length === 0 && 看.挡下.length === 0) {
    return <Empty description="每一格都读得懂，没有要你确认的" />;
  }
  return (
    <>
      <Typography.Paragraph type="secondary" style={{ fontSize: 13 }}>
        只列读不懂的格子。<b>一格读不懂不会让整行进不来</b>——那一格留空，其余照进。
        同一列里同一个写法改一次，那一列里所有这么写的行一起生效。
      </Typography.Paragraph>

      {看.挡下.length > 0 && (
        <CheckBar
          kind="err"
          项={[{
            key: "挡下",
            标题: `有 ${看.进不了} 行进不来`,
            详情: (
              <span style={{ fontSize: 13 }}>
                {看.挡下.slice(0, 5).map((x) => `${第几行(x.行号, 粘贴)}：${x.原因}`).join("；")}
                {看.挡下.length > 5 ? ` 等 ${看.进不了} 行` : ""}
              </span>
            ),
          }]}
        />
      )}

      {看.待复核.length > 0 && (
        /* 导入提示表一行显示，放不下「…」，悬停看全文（11-04 用户：待定第 5 点按优化来） */
        <Table
          size="small"
          tableLayout="fixed"
          // 超过 50 行 antd 自己摆出「条/页」：写 pageSize 是受控值、换了不生效，只给默认值（11-17 同渠道页那条）
          pagination={{ defaultPageSize: 8, size: "small" }}
          rowKey={(r) => `${r.列}|${r.原值}`}
          dataSource={看.待复核}
          columns={[
            { title: "哪一列", dataIndex: "列名", width: 120, ellipsis: true },
            {
              title: "表里写的",
              dataIndex: "原值",
              width: 140,
              ellipsis: true,
              render: (v: string) => <Typography.Text code>{v}</Typography.Text>,
            },
            { title: "几行", dataIndex: "几行", width: 60 },
            {
              title: "会怎么处理",
              ellipsis: true,
              render: (_: unknown, r: 预览["待复核"][number]) => (
                <span className="imp-hint-one">
                  {/* 「照收」不是问题是提示：值不在选项里，但这个字段开放，原样写进去。
                      漏了这一档的话它会掉进兜底，显示成「用默认值」——正好说反 */}
                  <Tag color={r.严重 === "拦行" ? "error" : r.严重 === "留空" ? "warning" : r.严重 === "照收" ? "blue" : "default"}>
                    {r.严重 === "拦行" ? "这一行进不来" : r.严重 === "留空" ? "这一格留空" : r.严重 === "照收" ? "按原样导入" : "用默认值 · 原文进备注"}
                  </Tag>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>{r.说法}</Typography.Text>
                </span>
              ),
            },
            {
              title: "改成",
              width: 160,
              render: (_: unknown, r: 预览["待复核"][number]) => {
                const f = 规格.get(r.字段);
                if (f?.kind !== "enum") return <Typography.Text type="secondary" style={{ fontSize: 12 }}>回 Excel 里改</Typography.Text>;
                return (
                  <Select
                    style={{ width: "100%" }}
                    size="small"
                    allowClear
                    placeholder="用默认值"
                    value={改过[改动键(r.列, r.原值)]}
                    options={(f.values ?? []).map((v) => ({ value: v, label: v }))}
                    onChange={(v) => {
                      const next = { ...改过 };
                      if (v) next[改动键(r.列, r.原值)] = v;
                      else delete next[改动键(r.列, r.原值)];
                      set改过(next);
                    }}
                  />
                );
              },
            },
          ]}
        />
      )}
    </>
  );
}

/**
 * 按眼下选的「重复行」处置重算 补空 / 跳过。预览只在第 2 步算一次（当时默认「跳过」），
 * 人到第 4 步改成「只补空」不重算的话：界面写「补空 0」，表里的人全在库里时「开始导入」一直是灰的（2026-10-02 排查）
 */
export function 按处置(看: 预览, 重复行: 导入方案["重复行"]): 预览 {
  // 企业版撞上已有客户一律跳过（M-导入-29），处置选什么都不补空
  const 补空 = 重复行 === "补空" && !看.只跳过 ? (看.可补空 ?? 0) : 0;
  return { ...看, 补空, 跳过: 看.已在库里 - 补空 + 看.说不清 + (看.回收站里 ?? 0) + (看.撞号名 ?? 0) };
}

/**
 * 撞上已有客户的那几行（企业版，M-导入-29）：确认那一步和导完那一步列行号和撞的号或名，最多 20 条
 */
export function 撞已有清单({ 撞, 共, 粘贴 = false, b, 导完 = false }: { 撞?: 撞已有[]; 共: number; 粘贴?: boolean; b: BusinessConfig; 导完?: boolean }) {
  if (!撞?.length) return null;
  return (
    <CheckBar
      kind="info"
      label="撞已有"
      testid="import-hit-existing"
      项={[{
        key: "撞已有",
        标题: 导完 ? `这些行撞上了已有${b.customer}，跳过了` : `撞上已有${b.customer}的行整条跳过，不新建、不补空`,
        详情: (
          <>
            <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
              电话 / WhatsApp（号码、用户名）/ 座机（含联系人和联系方式里的号）或{b.customer}名称撞上就算；号码不看 +86、空格、横杠，不到 10 位的不比，名称不看空格、全半角、大小写
            </div>
            {撞.map((x) => (
              <div key={x.行号}>{第几行(x.行号, 粘贴)}：{x.原因}</div>
            ))}
            {共 > 撞.length && <div>……只列前 {撞.length} 条</div>}
          </>
        ),
      }]}
    />
  );
}

/** 没进来的行先列 200 行，其余只写总数 */
const 没进先列 = 200;
export function 没进明细({ 行, 粘贴 = false }: { 行: 撞已有[]; 粘贴?: boolean }) {
  return (
    <div style={{ maxHeight: 240, overflowY: "auto" }}>
      {行.slice(0, 没进先列).map((x) => <div key={x.行号}>{第几行(x.行号, 粘贴)}：{x.原因}</div>)}
      {行.length > 没进先列 && <div>{`只列前 ${没进先列} 行，还有 ${行.length - 没进先列} 行没列出来`}</div>}
    </div>
  );
}

/** 导完以后没进来的行：逐行写第几行、什么原因（T-0950），长了在框里滚 */
export function 没进清单({ 行, 粘贴 = false }: { 行?: 撞已有[]; 粘贴?: boolean }) {
  if (!行?.length) return null;
  return (
    <CheckBar
      kind="warn"
      label="没进来"
      testid="import-not-in"
      项={[{ key: "没进来", 标题: `有 ${行.length} 行没进来`, 详情: <没进明细 行={行} 粘贴={粘贴} /> }]}
    />
  );
}

/**
 * 同一份表里名字很像、号不同的几行（企业版，M-导入-29，同 #207 的「疑似重名」）：只提醒，照写两条
 */
export function 疑似重名项({ 像, 粘贴 = false, b }: { 像?: 预览["疑似重名"]; 粘贴?: boolean; b: BusinessConfig }): 核对项 | null {
  if (!像?.length) return null;
  return {
    key: "疑似重名",
    testid: "import-similar-name",
    标题: `表里有几行${b.customer}名称很像、电话不同，照写成几条，请人看一眼`,
    详情: (
      <>
        <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 6 }}>
          名称不看空格、全半角、大小写、括号、标点和「有限公司」这类尾巴；是同一家的话，导完后合并或删掉多的那条
        </div>
        {像.map((x) => (
          <div key={x.行号}>{第几行(x.行号, 粘贴)}：和{第几行(x.像行号, 粘贴)}{x.原因.replace(/^和/, "")}</div>
        ))}
        {像.length >= 20 && <div>……只列前 20 条</div>}
      </>
    ),
  };
}
export function 疑似重名清单(p: { 像?: 预览["疑似重名"]; 粘贴?: boolean; b: BusinessConfig }) {
  const 项 = 疑似重名项(p);
  return 项 ? <CheckBar 项={[项]} /> : null;
}

/**
 * 号码撞上回收站里那位的几行（企业版，P-删-08 续）：确认那一步列行号，导完那一步报条数。
 * 不做逐行捞回键：导入的号码可能带分机、外国号写法，过不了查重的格式；捞回后这份预览也就过期了。
 * 指去建档 / 查重那颗「从回收站捞回」——那里只认号码、服务端重查一遍
 */
export function 回收站项({ 几行, 行号们, 粘贴 = false, b, 导完 = false }: { 几行: number; 行号们?: number[]; 粘贴?: boolean; b: BusinessConfig; 导完?: boolean }): 核对项 | null {
  if (!几行) return null;
  const 列 = 行号们?.length ? `${行号们.map((n) => 第几行(n, 粘贴)).join("、")}${几行 > 行号们.length ? " 等" : ""}。` : "";
  return {
    key: "回收站",
    testid: "import-in-trash",
    标题: 导完 ? `${几行} 条的号码在回收站里，没有新建` : `有 ${几行} 行的号码在回收站里，这几行不新建`,
    详情: `${列}回收站里的${b.customer}不补空、不改。要用回，在「新增${b.customer}」或首页「查重」里录这个号码，点「从回收站捞回」（连同联系人、项目、跟进一起回来）。`,
  };
}
export function 回收站提示(p: { 几行: number; 行号们?: number[]; 粘贴?: boolean; b: BusinessConfig; 导完?: boolean }) {
  const 项 = 回收站项(p);
  return 项 ? <CheckBar 项={[项]} /> : null;
}

/** 第四步：当前快照中的处置数量及重复行策略 */
export function 确认({
  看, 重复行, set重复行, b, 粘贴 = false,
}: {
  看: 预览; 重复行: 导入方案["重复行"]; set重复行: (v: 导入方案["重复行"]) => void; b: BusinessConfig; 粘贴?: boolean;
}) {
  /**
   * 表里的号码有几位已经在库里。两种处置下 跳过 + 补空 都是这个数（见 import-actions 的 预览）。
   * 一位都没有时，「跳过 / 只补空」这道题和那段解释整块不出现（审查 D10）——问一个不存在的情况只是添堵
   */
  // 号码在回收站的几行也算在 跳过 里（服务端一个数），这里单拎出来另报
  const 回收 = 看.回收站里 ?? 0;
  const 已有 = 看.跳过 - 回收 + 看.补空;
  // 企业版只跳过（M-导入-29）：不出「补空」那道题
  const 补空题 = !看.只跳过;
  const 补 = 重复行 === "补空" && 补空题;
  return (
    <>
      <Typography.Paragraph type="secondary">以下按当前数据和权限预览；执行前数据变化时，以完成结果为准。</Typography.Paragraph>
      <Space size={24} wrap style={{ marginBottom: 18 }}>
        {([
          ["新建", 看.新建],
          ...(已有 > 0 ? [[补 ? "补空字段" : "跳过（已有）", 补 ? 看.补空 : 看.跳过 - 回收], ...(补 ? [["跳过（无需补空/不可修改）", 看.跳过 - 回收]] : [])] : []),
          ...(回收 > 0 ? [["号码在回收站", 回收]] : []),
          ["进不来", 看.进不了],
        ] as [string, number][]).map(([k, v]) => (
          <div key={String(k)}>
            <div style={{ fontSize: 26, fontWeight: 600, lineHeight: 1.2 }}>{v as number}</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{k as string}</div>
          </div>
        ))}
      </Space>

      {看.合掉几行 > 0 && (
        <CheckBar
          kind="info"
          label="已合并"
          项={[{
            key: "合掉",
            标题: `表里有 ${看.合掉几行} 行和前面的行是同一个${外贸精简(b) ? "人（号码或邮箱一样）" : "手机号"}，已经合成一条`,
            详情: "后面那几行只补前面没填的格子，不覆盖；备注不丢，添在后面。上面这几个数已经是合并之后的，不是估计。",
          }]}
        />
      )}

      {看.新建被拦 && <CheckBar kind="err" 项={[{ key: "新建被拦", 标题: `有 ${看.新建被拦.行} 行是新增，因你的接收关着或被暂停，不会建`, 详情: <span>{看.新建被拦.话}。补空 / 跳过的行照常处理。</span> }]} />}
      {/* 黄色核对项（回收站、疑似重名）同时命中时聚合成 1 条摘要 */}
      <CheckBar 项={[回收站项({ 几行: 回收, 行号们: 看.回收站行号, 粘贴, b }), 疑似重名项({ 像: 看.疑似重名, 粘贴, b })].filter((x): x is 核对项 => !!x)} />
      <撞已有清单 撞={看.撞已有} 共={看.跳过 - 回收} 粘贴={粘贴} b={b} />

      {已有 > 0 && 补空题 && (<>
      <Typography.Title level={5} style={{ fontSize: 14, marginBottom: 8 }}>
        {外贸精简(b) ? "已经在库里的那些行怎么办" : "手机号已经在库里的那些行怎么办"}
      </Typography.Title>
      {/* 竖排靠 Group 的 flex，不给 Radio 设 display:block——那会把圆点和字拆成两行、说明文字冲出抽屉（核对教程时看到的） */}
      <Radio.Group className="import-dup-policy" value={重复行} onChange={(e) => set重复行(e.target.value)} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <Radio value="跳过">
          <b>跳过</b>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>一个字都不动。不确定表里哪一份新时选它</div>
        </Radio>
        <Radio value="补空">
          <b>只补空着的字段</b>
          <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
            库里那格是空的才填，已经有值的一律不动；表里我们没有的列（比如微信号）添在备注后面。没有「覆盖」这个选项——
            人录过的东西不该被一份表刷掉。来源渠道也不动：那会让一位{b.customer}静默换主
          </div>
        </Radio>
      </Radio.Group>
      </>)}
    </>
  );
}
