"use client";

import { useState } from "react";
import { App, Button, Dropdown, Input, Modal } from "antd";
import { MoreOutlined, PlusOutlined } from "@ant-design/icons";
import { useQuickChips } from "@/lib/user-pref-client";
import { 取筛组, 同一组, 能用的, 胶囊最多, 胶囊名最长, 胶囊键名, type 筛组, type 胶囊, type 胶囊页, type 认项 } from "@/lib/quick-chips";

type 认表 = Partial<Record<string, 认项>>;
const 跳过话 = (跳过: string[]) => `${跳过.join("、")}里有停用或看不到的`;

/**
 * 筛选栏下面那一行常用筛选（T-0860）：点一下套整组、再点取消；正筛着又不是已存的那几组时，行尾出「存为常用」。
 * 没存过也没在筛 = 整行不摆。搜索词、手机号、排序不归它管：套用、取消都不动。
 * 认 = 这一页现在有哪些筛选项、各认哪些值（页面按下拉现有的候选给）；认不出的跳过并说一句，只说筛选项的名字。
 */
export default function QuickChips({ 页, 筛, 认, 默认 = {}, 套, 先取 }: {
  页: 胶囊页;
  筛: Readonly<Record<string, string | undefined>>;
  认: 认表;
  /** 停在这些值上不算在筛（客户页「范围」的默认）；取消、套用时没写到的回到它 */
  默认?: 筛组;
  套: (条件: 筛组) => void;
  /** 候选要点开才取的（项目标签）：套用前先取回来，回补上的那几项 */
  先取?: (筛: 筛组) => Promise<认表 | null>;
}) {
  const 常用 = useQuickChips(页);
  const { message, modal } = App.useApp();
  /** 起名框：没 id = 存新的 */
  const [起名, set起名] = useState<{ id?: string; 筛?: 筛组; 跳过?: string[] } | null>(null);
  const [名, set名] = useState("");
  const [错, set错] = useState("");
  const [忙, set忙] = useState(false);
  if (!常用) return null;
  const { 胶囊们, 能改, 改 } = 常用;
  const 现在 = 取筛组(页, 筛, 默认);
  const 在筛 = Object.keys(现在).length > 0;
  const 亮着 = 在筛 ? 胶囊们.find((c) => 同一组(取筛组(页, 能用的(页, c.筛, 认).筛, 默认), 现在)) : undefined;
  const 能存 = 能改 && 在筛 && !亮着;
  if (!胶囊们.length && !能存) return null;

  const 换成 = (组: 筛组) => 套({ ...Object.fromEntries(Object.keys(胶囊键名[页]).filter((k) => 筛[k]).map((k) => [k, ""])), ...默认, ...组 });
  const 点 = async (c: 胶囊) => {
    if (c.id === 亮着?.id) return 换成({});
    const 补 = await 先取?.(c.筛).catch(() => null);
    const r = 能用的(页, c.筛, { ...认, ...补 });
    if (!Object.keys(r.筛).length) return void message.info(`「${c.名}」里的条件现在都用不了：${跳过话(r.跳过)}`);
    换成(r.筛);
    if (r.跳过.length) message.info(`${跳过话(r.跳过)}，已跳过`);
  };
  const 开存 = () => {
    if (胶囊们.length >= 胶囊最多) return void message.info(`最多存 ${胶囊最多} 个，先删一个再存`);
    const r = 能用的(页, 现在, 认);
    if (!Object.keys(r.筛).length) return void message.info(`这组条件存不了：${跳过话(r.跳过)}`);
    set名(""); set错(""); set起名(r);
  };
  const 定 = async () => {
    if (!起名 || 忙) return;
    if (!名.trim()) return set错("起个名字");
    set忙(true);
    const 没成 = await 改(起名.id ? { 做: "改名", id: 起名.id, 名 } : { 做: "存", 名, 筛: 起名.筛! });
    set忙(false);
    if (没成) return set错(没成);
    set起名(null);
  };
  const 删 = (c: 胶囊) => modal.confirm({
    title: `删掉常用筛选「${c.名}」？`, content: "只删这个快捷按钮，数据不受影响。", okText: "删除", okButtonProps: { danger: true }, cancelText: "取消",
    onOk: async () => { const 没成 = await 改({ 做: "删", id: c.id }); if (没成) message.error(没成); },
  });

  return (
    <div className="qc-row" role="group" aria-label="常用筛选">
      {胶囊们.map((c) => (
        <span key={c.id} className={`qc-chip${c.id === 亮着?.id ? " is-on" : ""}`}>
          <button type="button" className="qc-go" aria-pressed={c.id === 亮着?.id} title={c.id === 亮着?.id ? "再点一下取消" : undefined} onClick={() => void 点(c)}>{c.名}</button>
          {能改 && (
            <Dropdown trigger={["click"]} menu={{ items: [{ key: "改名", label: "改名" }, { key: "删", label: "删除", danger: true }],
              onClick: ({ key }) => { if (key === "删") return void 删(c); set名(c.名); set错(""); set起名({ id: c.id }); } }}>
              <button type="button" className="qc-more" aria-label={`「${c.名}」改名或删除`}><MoreOutlined /></button>
            </Dropdown>
          )}
        </span>
      ))}
      {能存 && <Button type="text" size="small" className="qc-save" icon={<PlusOutlined />} onClick={开存}>存为常用</Button>}
      <Modal open={!!起名} title={起名?.id ? "改名" : "存为常用"} okText="保存" cancelText="取消" width={360} confirmLoading={忙} onOk={() => void 定()} onCancel={() => set起名(null)} destroyOnHidden>
        <Input autoFocus value={名} maxLength={胶囊名最长} showCount placeholder="起个名字，如「重点客户」" aria-label="常用筛选的名字" status={错 ? "error" : undefined}
          onChange={(e) => { set名(e.target.value); set错(""); }} onPressEnter={(e) => { if (!e.nativeEvent.isComposing) void 定(); }} />
        {错 && <div className="qc-err" role="alert">{错}</div>}
        {!起名?.id && <div className="qc-note">只存筛选条件，不存搜索词和手机号{起名?.跳过?.length ? `；${跳过话(起名.跳过)}，不会存进去` : ""}。换设备登录也在。</div>}
      </Modal>
    </div>
  );
}
