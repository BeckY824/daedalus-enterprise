"use client";

/**
 * 项目页「关联客户」「关联联系人」两张卡（企业版 P17）。主客户 / 主联系人排第一、标「主」，只能勾身份 / 角色 / 立场、解除不了
 * （换主的在「编辑项目」里）；其余的能就地改、能解除。看不到的那家 / 那位只写「同事的客户 / 联系人」，不给链接。
 * 下拉选了就存（同项目画像卡）：存失败提示原因、回到存之前的样子。读写在 lib/project/relate.ts，动作在 ../relate-actions.ts
 */
import { useEffect, useRef, useState } from "react";
import { useCardName } from "@/components/project/card-names";
import { 计数题, useUnfold } from "@/components/project/ProjectFold";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { Button, Card, Select, Space, Tag } from "antd";
import { DeleteOutlined, PlusOutlined } from "@/components/icons";
import InlineConfirm from "@/components/InlineConfirm";
import type { 项目关联, 关联客户行, 关联联系人行 } from "@/lib/project/relate";
import { 未选占位, 不填项, 去不填, 去多选不填 } from "@/lib/enterprise/dict-kinds";
import { 搜客户, type 可挑客户 } from "../../customers/[id]/pick";
import {
  加关联客户Action, 改客户身份Action, 解除关联客户Action,
  加关联联系人Action, 改联系人角色立场Action, 解除关联联系人Action,
  搜项目联系人, type 可挑联系人,
} from "../relate-actions";
import { 动作出错话 } from "@/lib/stale-deploy";

type 结果 = { ok: true } | { ok: false; error: string };
/** 没填的身份 / 角色 / 立场写灰字「—」（10-31 改成「暂未确认」，11-04 用户又统一回「—」），只是显示，库里还是空 */
const 空 = <span className="unconfirmed" style={{ color: "var(--empty-fg)" }}>{未选占位}</span>;
/** 下拉选项 = 启用着的 + 这一行已经存着、后来停用的（不然下拉里显示不出来） */
const 并上 = (启用: string[], 存着: readonly (string | null)[]) => [...启用, ...存着.filter((x): x is string => !!x && !启用.includes(x))].map((x) => ({ value: x, label: x }));

/**
 * 跑一个动作：失败回退、原因写在这张卡底下（错，role=alert，原型 g.notice 不弹顶部提示）；成了刷新——
 * 新关联的一行出现 / 解除的一行收起就是回执，不再弹「关联好了」「已解除」
 */
function useRelateRun() {
  const router = useRouter();
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  const 跑 = async (做: () => Promise<结果>, 回退?: () => void) => {
    set忙(true);
    set错("");
    try {
      const r = await 做();
      if (!r.ok) {
        set错(r.error);
        回退?.();
        return false;
      }
      router.refresh();
      return true;
    } catch (出错) {
      set错(动作出错话(出错, "没存上，请稍后再试"));
      回退?.();
      return false;
    } finally {
      set忙(false);
    }
  };
  return { 忙, 跑, 错 };
}

/** 防抖搜：最后一次输入 250ms 后才发，旧的回来晚了不覆盖新的 */
function useRelateSearch<T>(搜: (词: string) => Promise<T[]>) {
  const [候选, set候选] = useState<T[]>([]);
  const [搜着, set搜着] = useState(false);
  const 次 = useRef(0);
  const 计时 = useRef<ReturnType<typeof setTimeout> | null>(null);
  const 现在搜 = (词: string) => {
    const n = ++次.current;
    set搜着(true);
    void 搜(词).then((rows) => { if (n === 次.current) set候选(rows); }).finally(() => { if (n === 次.current) set搜着(false); });
  };
  const 输入 = (词: string) => {
    if (计时.current) clearTimeout(计时.current);
    计时.current = setTimeout(() => 现在搜(词), 250);
  };
  return { 候选, 搜着, 现在搜, 输入 };
}

/**
 * 只：只摆一张（项目页头「关联客户」「关联联系人」弹框，10-31 R6）；起手：一打开就是「关联一家 / 一位」那一格（同点卡上的「关联」）。
 * 不摆加：右栏卡上不摆「关联」（10-31 页头放过；11-01 页头只留转让项目 / 退回公海，卡上照摆，目前没人传）
 */
export default function ProjectRelate({ projectId, 关联, 能改, 只, 起手 = false, 不摆加 = false }: { projectId: string; 关联: 项目关联; 能改: boolean; 只?: "客户" | "联系人"; 起手?: boolean; 不摆加?: boolean }) {
  return (
    <>
      {只 !== "联系人" && <RelateCustomers projectId={projectId} 关联={关联} 能改={能改} 起手={起手} 不摆加={不摆加} />}
      {只 !== "客户" && <RelateContacts projectId={projectId} 关联={关联} 能改={能改} 起手={起手} 不摆加={不摆加} />}
    </>
  );
}

/** 起手：挂上时跑一次「开加」，和点「关联」一样（够不上限、不能改就不开） */
function useOpenOnMount(起手: boolean, 能开: boolean, 开加: () => void) {
  const 开过 = useRef(false);
  useEffect(() => {
    if (!起手 || !能开 || 开过.current) return;
    开过.current = true;
    开加();
  });
}

function 名字({ 名, 全称, href, 主, 主叫 }: { 名: string; 全称: string; href: string | null; 主: boolean; 主叫: string }) {
  return (
    <span className="proj-rel-name">
      <span className="proj-rel-n" title={全称 && 全称 !== 名 ? `${名}（${全称}）` : 名}>
        {href ? <Link href={href}>{名}<LinkPending /></Link> : 名}
      </span>
      {主 && <Tag color="blue" style={{ margin: 0, flex: "none" }}>{主叫}</Tag>}
    </span>
  );
}

function RelateCustomers({ projectId, 关联, 能改, 起手, 不摆加 }: { projectId: string; 关联: 项目关联; 能改: boolean; 起手: boolean; 不摆加: boolean }) {
  const 卡名 = useCardName();
  const { 忙, 跑, 错 } = useRelateRun();
  const [加着, set加着] = useState(false);
  const [挑中, set挑中] = useState<string | undefined>();
  const [身份, set身份] = useState<string[]>([]);
  const 已有 = new Set(关联.客户们.map((x) => x.customerId));
  const 搜 = useRelateSearch<可挑客户>(async (词) => (await 搜客户(词)).filter((c) => !已有.has(c.id)));
  const 非主 = 关联.客户们.filter((x) => !x.主).length;

  const 展开 = useUnfold();
  const 开加 = () => {
    展开();
    set加着(true);
    set挑中(undefined);
    set身份([]);
    搜.现在搜("");
  };
  useOpenOnMount(起手, 能改 && 非主 < 关联.上限, 开加);

  return (
    <Card
      title={计数题(卡名("关联客户"), 关联.客户们.length)}
      extra={能改 && !加着 && !不摆加 && 非主 < 关联.上限 ? <Button type="text" size="small" icon={<PlusOutlined />} onClick={开加} className="rel-add" aria-label="关联一家客户">关联</Button> : null}
    >
      <div className="proj-rel">
        {关联.客户们.length === 0 && !加着 && <div className="rec-empty">还没有关联客户</div>}
        {关联.客户们.map((x) => <CustomerRow key={x.customerId} projectId={projectId} x={x} 选项={关联.选项.身份} 能改={能改} 忙={忙} 跑={跑} />)}
        {加着 && (
          <div className="proj-rel-add">
            <Select
              showSearch
              autoFocus
              placeholder="搜客户名称 / 公司 / 电话"
              value={挑中}
              onChange={set挑中}
              filterOption={false}
              loading={搜.搜着}
              notFoundContent={搜.搜着 ? "搜索中…" : "没搜到（已关联的不再列出）"}
              onSearch={搜.输入}
              options={搜.候选.map((c) => ({ value: c.id, label: c.附注 ? `${c.name}（${c.附注}）` : c.name }))}
              aria-label="挑一家要关联的客户"
              style={{ width: "100%" }}
            />
            <Select mode="multiple" allowClear placeholder="项目身份（可多选）" value={身份} onChange={set身份} options={并上(关联.选项.身份, [])} aria-label="项目身份" style={{ width: "100%" }} />
            <Space size={6}>
              <Button size="small" onClick={() => set加着(false)}>取消</Button>
              <Button size="small" type="primary" disabled={!挑中} loading={忙} onClick={() => void 跑(() => 加关联客户Action(projectId, 挑中!, 身份)).then((ok) => ok && set加着(false))}>关联</Button>
            </Space>
          </div>
        )}
      </div>
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </Card>
  );
}

function CustomerRow({ projectId, x, 选项, 能改, 忙, 跑 }: { projectId: string; x: 关联客户行; 选项: string[]; 能改: boolean; 忙: boolean; 跑: ReturnType<typeof useRelateRun>["跑"] }) {
  const [值, set值] = useState(x.身份);
  // 服务端刷新后跟着新值走；渲染时比上一次的，不用 effect（同项目画像卡）
  const [上次, set上次] = useState(x.身份);
  if (x.身份 !== 上次) {
    set上次(x.身份);
    set值(x.身份);
  }
  return (
    <div className="proj-rel-row">
      <div className="proj-rel-head">
        <名字 名={x.名} 全称={x.全称} href={x.能进详情 ? `/customers/${encodeURIComponent(x.customerId)}` : null} 主={x.主} 主叫="主客户" />
        {能改 && !x.主 && (
          <InlineConfirm 问="解除这家关联？" 是="解除" 做={async () => void (await 跑(() => 解除关联客户Action(projectId, x.customerId)))}>
            <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`解除和 ${x.名} 的关联`} />
          </InlineConfirm>
        )}
      </div>
      <div className="proj-rel-field">
        <span className="proj-rel-key">身份</span>
        <div className="proj-rel-val">
          {能改 ? (
            <Select
              mode="multiple"
              size="small"
              allowClear
              placeholder={未选占位}
              disabled={忙}
              value={值}
              // 第一项「—」：勾了就全清空（11-04，同 allowClear 的叉）
              options={[不填项, ...并上(选项, x.身份)]}
              aria-label={`${x.名} 的项目身份`}
              style={{ width: "100%" }}
              onChange={(选: string[]) => {
                const v = 去多选不填(选);
                const 原 = 值;
                if (!v.length && !原.length) return;
                set值(v);
                void 跑(() => 改客户身份Action(projectId, x.customerId, v), () => set值(原));
              }}
            />
          ) : 值.length ? <span className="proj-rel-text" title={值.join("、")}>{值.join("、")}</span> : 空}
        </div>
      </div>
    </div>
  );
}

function RelateContacts({ projectId, 关联, 能改, 起手, 不摆加 }: { projectId: string; 关联: 项目关联; 能改: boolean; 起手: boolean; 不摆加: boolean }) {
  const 卡名 = useCardName();
  const { 忙, 跑, 错 } = useRelateRun();
  const [加着, set加着] = useState(false);
  const [挑中, set挑中] = useState<string | undefined>();
  const [角色, set角色] = useState<string[]>([]);
  const [立场, set立场] = useState<string | undefined>();
  const 搜 = useRelateSearch<可挑联系人>((词) => 搜项目联系人(projectId, 词));
  const 非主 = 关联.联系人们.filter((x) => !x.主).length;

  const 展开 = useUnfold();
  const 开加 = () => {
    展开();
    set加着(true);
    set挑中(undefined);
    set角色([]);
    set立场(undefined);
    搜.现在搜("");
  };
  useOpenOnMount(起手, 能改 && 非主 < 关联.上限, 开加);

  return (
    <Card
      title={计数题(卡名("关联联系人"), 关联.联系人们.length)}
      extra={能改 && !加着 && !不摆加 && 非主 < 关联.上限 ? <Button type="text" size="small" icon={<PlusOutlined />} onClick={开加} className="rel-add" aria-label="关联一位联系人">关联</Button> : null}
    >
      <div className="proj-rel">
        {关联.联系人们.length === 0 && !加着 && <div className="rec-empty">还没有关联联系人</div>}
        {关联.联系人们.map((x) => <ContactRow key={x.contactId} projectId={projectId} x={x} 选项={关联.选项} 能改={能改} 忙={忙} 跑={跑} />)}
        {加着 && (
          <div className="proj-rel-add">
            <Select
              showSearch
              autoFocus
              placeholder="搜联系人姓名 / 客户名称"
              value={挑中}
              onChange={set挑中}
              filterOption={false}
              loading={搜.搜着}
              notFoundContent={搜.搜着 ? "搜索中…" : "没搜到（已关联的不再列出）"}
              onSearch={搜.输入}
              options={搜.候选.map((c) => ({ value: c.id, label: c.附注 ? `${c.名}（${c.附注}）` : c.名 }))}
              aria-label="挑一位要关联的联系人"
              style={{ width: "100%" }}
            />
            <Select mode="multiple" allowClear placeholder="项目角色（可多选）" value={角色} onChange={set角色} options={并上(关联.选项.角色, [])} aria-label="项目角色" style={{ width: "100%" }} />
            <Select allowClear placeholder="项目立场" value={立场} onChange={set立场} options={并上(关联.选项.立场, [])} aria-label="项目立场" style={{ width: "100%" }} />
            <Space size={6}>
              <Button size="small" onClick={() => set加着(false)}>取消</Button>
              <Button size="small" type="primary" disabled={!挑中} loading={忙} onClick={() => void 跑(() => 加关联联系人Action(projectId, 挑中!, { roles: 角色, stance: 立场 ?? null })).then((ok) => ok && set加着(false))}>关联</Button>
            </Space>
          </div>
        )}
      </div>
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </Card>
  );
}

function ContactRow({ projectId, x, 选项, 能改, 忙, 跑 }: { projectId: string; x: 关联联系人行; 选项: 项目关联["选项"]; 能改: boolean; 忙: boolean; 跑: ReturnType<typeof useRelateRun>["跑"] }) {
  const [值, set值] = useState({ 角色: x.角色, 立场: x.立场 });
  const [上次, set上次] = useState(x);
  if (x !== 上次) {
    set上次(x);
    set值({ 角色: x.角色, 立场: x.立场 });
  }
  return (
    <div className="proj-rel-row">
      <div className="proj-rel-head">
        <名字 名={x.名} 全称={x.姓名} href={x.customerId ? `/customers/${encodeURIComponent(x.customerId)}` : null} 主={x.主} 主叫="主联系人" />
        {能改 && !x.主 && (
          <InlineConfirm 问="解除这位关联？" 是="解除" 做={async () => void (await 跑(() => 解除关联联系人Action(projectId, x.contactId)))}>
            <Button type="text" size="small" danger icon={<DeleteOutlined />} aria-label={`解除和 ${x.名} 的关联`} />
          </InlineConfirm>
        )}
      </div>
      <div className="proj-rel-field">
        <span className="proj-rel-key">角色</span>
        <div className="proj-rel-val">
          {能改 ? (
            <Select
              mode="multiple"
              size="small"
              allowClear
              placeholder={未选占位}
              disabled={忙}
              value={值.角色}
              // 第一项「—」：勾了就全清空（11-04，同 allowClear 的叉）
              options={[不填项, ...并上(选项.角色, x.角色)]}
              aria-label={`${x.名} 的项目角色`}
              style={{ width: "100%" }}
              onChange={(选: string[]) => {
                const v = 去多选不填(选);
                const 原 = 值.角色;
                if (!v.length && !原.length) return;
                set值((s) => ({ ...s, 角色: v }));
                void 跑(() => 改联系人角色立场Action(projectId, x.contactId, { roles: v }), () => set值((s) => ({ ...s, 角色: 原 })));
              }}
            />
          ) : 值.角色.length ? <span className="proj-rel-text" title={值.角色.join("、")}>{值.角色.join("、")}</span> : 空}
        </div>
      </div>
      <div className="proj-rel-field">
        <span className="proj-rel-key">立场</span>
        <div className="proj-rel-val">
          {能改 ? (
            <Select
              size="small"
              allowClear
              placeholder={未选占位}
              disabled={忙}
              value={值.立场 || undefined}
              // 第一项「—」：选了就清空（同 allowClear 的叉）
              options={[不填项, ...并上(选项.立场, [x.立场])]}
              aria-label={`${x.名} 的项目立场`}
              style={{ width: "100%" }}
              onChange={(选?: string) => {
                const v = 去不填(选);
                const 原 = 值.立场;
                if (v === 原) return;
                set值((s) => ({ ...s, 立场: v }));
                void 跑(() => 改联系人角色立场Action(projectId, x.contactId, { stance: v }), () => set值((s) => ({ ...s, 立场: 原 })));
              }}
            />
          ) : 值.立场 ? <span className="proj-rel-text">{值.立场}</span> : 空}
        </div>
      </div>
    </div>
  );
}
