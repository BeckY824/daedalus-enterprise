"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { App, Button, Dropdown, Input, Modal, Tooltip } from "antd";
import { MoreOutlined, TagOutlined } from "@/components/icons";
import { useQuickChips } from "@/lib/user-pref-client";
import { 能用的, 看胶囊, 跳过话, 胶囊最多, 胶囊名最长, 胶囊键名, type 筛组, type 胶囊, type 胶囊页, type 认表 } from "@/lib/quick-chips";
import { 真回车 } from "@/lib/enter-key";
import InlineConfirm from "@/components/InlineConfirm";

/**
 * 常用筛选（T-0860）两块，读的是同一份账号偏好，存完那一行自己出来：
 * - QuickChips：筛选栏下面那一行胶囊，点一下套整组、再点取消；一颗没存过 = 整行不摆
 * - SaveChip：筛选行里「重置」后面的「存为常用」。位置一直占着，不能存时只是看不见（同 ResetFilters），筛的那一下表格不往下跳
 * 搜索词、手机号、排序不归它们管：套用、取消都不清。
 */
export type 胶囊料 = {
  页: 胶囊页;
  筛: Readonly<Record<string, string | undefined>>;
  /** 这一页现在有哪些筛选项、各认哪些值（页面按下拉现有的候选给）；认不出的跳过并说一句，只说筛选项的名字 */
  认: 认表;
  /** 停在这些值上不算在筛（客户页「范围」的默认）；取消、套用时没写到的回到它 */
  默认?: 筛组;
  套: (条件: 筛组) => void;
  /** 候选要点开才取的（项目标签）：套用前先取回来，回补上的那几项 */
  先取?: (筛: 筛组) => Promise<认表 | null>;
};

/** 起名框（存新的、改名共用）：做 回 null = 成了、关掉；否则那一句写在框里 */
function useNameModal() {
  const [框, set框] = useState<{ 题: string; 注?: string; 做: (名: string) => Promise<string | null> } | null>(null);
  const [名, set名] = useState("");
  const [错, set错] = useState("");
  const [忙, set忙] = useState(false);
  const 打开 = (x: NonNullable<typeof 框>, 初名 = "") => { set名(初名); set错(""); set框(x); };
  const 定 = async () => {
    if (!框 || 忙) return;
    if (!名.trim()) return set错("起个名字");
    set忙(true);
    const 没成 = await 框.做(名);
    set忙(false);
    if (没成) return set错(没成);
    set框(null);
  };
  const 元素 = (
    <Modal open={!!框} title={框?.题} okText="保存" cancelText="取消" width={360} confirmLoading={忙} onOk={() => void 定()} onCancel={() => set框(null)} destroyOnHidden>
      <Input autoFocus value={名} maxLength={胶囊名最长} showCount placeholder="起个名字，如「重点客户」" aria-label="常用筛选的名字" status={错 ? "error" : undefined}
        onChange={(e) => { set名(e.target.value); set错(""); }} onPressEnter={(e) => { if (真回车(e)) void 定(); }} />
      {错 && <div className="qc-err" role="alert">{错}</div>}
      {框?.注 && <div className="qc-note">{框.注}</div>}
    </Modal>
  );
  return [打开, 元素] as const;
}

export function SaveChip({ 页, 筛, 认, 默认 = {} }: 胶囊料) {
  const 常用 = useQuickChips(页);
  const { message } = App.useApp();
  const [起名, 框] = useNameModal();
  if (!常用?.能改) return null;
  const { 胶囊们, 改 } = 常用;
  const { 现在, 在筛, 亮着 } = 看胶囊(页, 筛, 认, 默认, 胶囊们);
  const 能存 = 在筛 && !亮着;
  const 开存 = () => {
    if (胶囊们.length >= 胶囊最多) return void message.info(`最多存 ${胶囊最多} 个，先删一个再存`);
    const r = 能用的(页, 现在, 认), 话 = 跳过话(r);
    if (!Object.keys(r.筛).length) return void message.info(`这组条件存不了：${话}`);
    起名({ 题: "存为常用", 注: `只存筛选条件，不存搜索词和手机号${话 ? `；${话}，不会存进去` : ""}。换设备登录也在。`, 做: (名) => 改({ 做: "存", 名, 筛: r.筛 }) });
  };
  return (
    <>
      <Tooltip title="把现在的筛选存成常用">
        <Button icon={<TagOutlined />} aria-label="存为常用" className={`qc-save list-reset${能存 ? "" : " is-off"}`} aria-hidden={!能存} tabIndex={能存 ? 0 : -1} onClick={开存}>
          <span className="qc-save-t">存为常用</span>
        </Button>
      </Tooltip>
      {框}
    </>
  );
}

export default function QuickChips(料: 胶囊料) {
  const { 页, 筛, 认, 默认 = {}, 先取 } = 料;
  const 常用 = useQuickChips(页);
  const { message } = App.useApp();
  const [起名, 框] = useNameModal();
  /** 等候选回来时人可能又改了筛选：回来后用最新这份套，不用点的那一刻的 */
  const 新 = useRef(料);
  useLayoutEffect(() => { 新.current = 料; });
  /** 点到第几次：等的时候又点了别的、离开了这一页，旧的那次作废 */
  const 序 = useRef(0);
  useEffect(() => () => { 序.current += 1; }, []);
  const [待删, set待删] = useState<string | null>(null);
  if (!常用?.胶囊们.length) return null;
  const { 胶囊们, 能改, 改 } = 常用;
  const { 亮着 } = 看胶囊(页, 筛, 认, 默认, 胶囊们);

  const 换成 = (组: 筛组) => {
    const { 筛: 现筛, 默认: 现默认, 套 } = 新.current;
    套({ ...Object.fromEntries(Object.keys(胶囊键名[页]).filter((k) => 现筛[k]).map((k) => [k, ""])), ...现默认, ...组 });
  };
  /** 胶囊管的那几项现在的值（搜索词、手机号、排序不在里面） */
  const 管的 = () => { const { 筛: 现筛 } = 新.current; return Object.keys(胶囊键名[页]).map((k) => 现筛[k] ?? "").join("\n"); };
  const 点 = async (c: 胶囊) => {
    const 点时 = 管的();
    const 号 = (序.current += 1);
    if (c.id === 亮着?.id) return 换成({});
    const 补 = await 先取?.(c.筛).catch(() => null);
    // 等的时候重置了、改了别的筛选项：以刚做的为准，这次不套
    if (号 !== 序.current || 管的() !== 点时) return;
    const r = 能用的(页, c.筛, { ...新.current.认, ...补 }), 话 = 跳过话(r);
    if (!Object.keys(r.筛).length) return void message.info(`「${c.名}」里的条件现在都用不了：${话}`);
    换成(r.筛);
    if (话) message.info(`${话}，已跳过`);
  };
  const 删 = async (c: 胶囊) => {
    const 没成 = await 改({ 做: "删", id: c.id });
    if (!没成) return;
    message.error(没成);
    return { ok: false, error: 没成 };
  };

  return (
    <div className="qc-row" role="group" aria-label="常用筛选">
      {胶囊们.map((c) => (
        <span key={c.id} className={`qc-chip${c.id === 亮着?.id ? " is-on" : ""}`}>
          <button type="button" className="qc-go" aria-pressed={c.id === 亮着?.id} onClick={() => void 点(c)}>{c.名}</button>
          {能改 && (
            <InlineConfirm 问={`删掉常用筛选「${c.名}」？`} 开={待删 === c.id} set开={(v) => set待删(v ? c.id : null)} 做={() => 删(c)}>
              <Dropdown trigger={["click"]} menu={{ items: [{ key: "改名", label: "改名" }, { key: "删", label: "删除", danger: true }],
                onClick: ({ key }) => (key === "删" ? set待删(c.id) : 起名({ 题: "改名", 做: (名) => 改({ 做: "改名", id: c.id, 名 }) }, c.名)) }}>
                <button type="button" className="qc-more" aria-label={`「${c.名}」改名或删除`}><MoreOutlined /></button>
              </Dropdown>
            </InlineConfirm>
          )}
        </span>
      ))}
      {框}
    </div>
  );
}
