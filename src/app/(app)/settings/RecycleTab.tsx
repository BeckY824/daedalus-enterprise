"use client";

/**
 * 设置 →「客户回收」（P-界面-19 ⑧，构想页 C16）：客户三态的总开关、三个天数（内贸、外贸各一套，M-公海-25）、有效沟通的占位词表。
 *
 * - 开关和天数存在组织规则的「三态」那一块，走现有的 改组织规则（谁能改同「各进程时限」：只有系统管理员，后台设置谁能改表）；
 *   打开是有后果的：打开后一分钟内夜扫就整库扫一遍（nightly.ts 每分钟看一眼，今天没扫过就扫），马上开始计时、给每位客户建状态；
 *   提醒按 tri-state-notice.ts 的 三态提醒时刻（北京 08:30）起一天一遍，过了 08:30 才打开的当天就发；到期自动收回。开关旁写明，打开时弹确认。默认关
 * - 占位词表走 三态存占位词（能改后台设置的人），整张换掉；服务端会去掉空白、标点、统一小写，存完按服务端回的显示
 * - 成交客户活跃段、继续持有、转让归零、冷项目这几块的数这里不摆（构想页只画了三个天数），照组织规则里存的 / 默认值
 */
import { CheckOutlined } from "@/components/icons";
import { useSaved } from "@/lib/settings-draft";
import { CardSave } from "@/components/settings/SaveBar";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Input, InputNumber, Select, Space, Switch, Tag } from "antd";
import { 按时段写, type 免打扰时段 } from "@/lib/biz-core/quiet-hours";
import { 改组织规则, 预览客户回收 } from "@/actions/project-rule-actions";
import { 三态存占位词, 三态存敷衍词, 三态开驻场暂缓, 三态撤驻场暂缓, 三态续驻场暂缓 } from "@/app/(app)/customers/tri-state-actions";
import { 三态预览填错撤销 } from "./onsite-preview-actions";
import type { 驻场暂缓行 } from "@/lib/enterprise/tri-state-onsite";
import type { 填错影响 } from "@/lib/enterprise/tri-state-onsite-past";
import { 进公海最小, type 三态规则, type 三态天数 } from "@/lib/project-core/org-rules";
import { 三态显示名 } from "@/lib/biz-core/tri-state-label";
import { dayjs } from "@/lib/utils";
import { 月日 } from "@/lib/settings-pack-words";
import { useConsequence } from "@/components/ConsequenceDialog";
import { showUndo } from "@/components/UndoBar";
import { useDirtyMark } from "@/lib/settings-dirty";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 动作出错话 } from "@/lib/stale-deploy";
import { WhyOff } from "@/components/SchemeC";
import { 没改话 } from "@/lib/disabled-why";
import { 真回车 } from "@/lib/enter-key";
import { LastLine } from "./SegExtras";
import { useFlip } from "@/components/settings/use-flip";

export type 客户回收设置 = {
  /** 免打扰现在的起止：说明里每天几点发提醒照它写；不给 = 按默认 08:30 写 */
  免打扰时段?: 免打扰时段;
  三态: 三态规则;
  /** 旧的「项目超时回收」开着没有：关客户回收时确认框要说清会改回按项目超时回收（db.ts 三态开着时超时回收不跑） */
  超时回收开?: boolean;
  /** 开关、天数这个人能不能改：null = 能改，否则是「只有……能改」那句 */
  挡: string | null;
  /** 占位词表；null = 这个人看不了（只有能改后台设置的人能看、能改，同 三态读占位词） */
  占位词: string[] | null;
  /** 敷衍短句词表（P-沟通-16 ②），规则同占位词；不传 = 不摆这一栏 */
  敷衍词?: string[] | null;
  /** 冷项目 21 / 43 天新口径开着时给：四个天数灰掉只读，旁边一句 说；关着 / 不传 = 不摆（设置页本来就没有这四个数的输入） */
  冷新口径?: { 说: string } | null;
  /** 驻场暂缓（E-671）：只有系统管理员给；null = 看不了 */
  驻场暂缓?: { 今天: string; 概览: 驻场暂缓行[]; 名们: Record<string, string>; 候选: { id: string; name: string }[] } | null;
};

/** 打开时说清后果（开关旁、确认框里同一句） */
const 打开后果 = "打开后立即开始按客户计时，几分钟内给每位客户建好状态：很久没有有效沟通的客户会进入沉睡待定、即将回收；系统每天 08:30（北京时间）起给负责人和上级发提醒，过了 08:30 才打开的当天就发第一遍；即将回收满期还没人处理的自动进客户公海。";
/** 关掉的后果（确认框里，PR10a）：关了夜扫整段不跑（三态夜扫 开着才扫），提醒、自动进公海都停 */
const 关掉后果 = "关掉后客户不再自动回收：不再按客户计时，不再发沉睡待定、即将回收的提醒，到期的客户也不会自动进客户公海。";

const 套们 = ["内贸", "外贸"] as const;
const 项们: { k: keyof 三态天数; 前: string; 后: string; 最小: number; 最大: number }[] = [
  { k: "沉睡", 前: "没有有效沟通满", 后: "天进入沉睡待定", 最小: 1, 最大: 3650 },
  { k: "待回收", 前: "没有有效沟通满", 后: "天进入即将回收", 最小: 2, 最大: 3650 },
  { k: "进公海", 前: "进入即将回收后再满", 后: "天自动进客户公海", 最小: 进公海最小, 最大: 365 },
];

/** 总开关、它的后果框和保存：原卡和「功能开关」页同一份（天数也走这个 存） */
export function useTriSwitch(value: 客户回收设置) {
  const router = useRouter();
  // 反馈都在原地（原型 g.save）：存成了保存键里写「✓ 已保存」，没成写在键旁边；不弹顶部提示
  const [刚存, set刚存] = useState(false);
  const [错, set错] = useState("");
  // 确认用 PR5a 后果框（PR9：设置各页签的 modal.confirm 都换成它），不确认不存
  const [问后果, 后果框] = useConsequence();
  // 打开成了照实说一句「已开始计时」（打开即计时），写在页签底部的就地提示条里（g.save，不弹顶部）
  const [提示, 提示条] = useSettingsNote();
  const [忙, set忙] = useState(false);
  const { 三态, 挡 } = value;

  /**
   * 存；回结果给后果框（没成原因写在框里、框不关）。不经后果框的（关着时改天数）没成写在保存键旁边。
   * 存天数成了保存键里亮「✓ 已保存」；关掉成了看开关本身，不另提示；打开成了在页签底部就地说一句「已开始计时」
   */
  const 存 = async (改: Parameters<typeof 改组织规则>[0], 是天数: boolean, 框里 = true): Promise<{ ok: boolean; error?: string }> => {
    set忙(true);
    set错("");
    try {
      const r = await 改组织规则(改);
      if (!r.ok) {
        const 话 = ("error" in r && r.error) || "没改成，请稍后再试";
        if (!框里) set错(话);
        return { ok: false, error: 话 };
      }
      if (是天数) {
        set刚存(true);
        setTimeout(() => set刚存(false), 1400);
      }
      router.refresh();
      return { ok: true };
    } catch (出错) {
      if (!框里) set错(动作出错话(出错, "没改成，请稍后再试"));
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      set忙(false);
    }
  };

  const [显, 先变] = useFlip();
  const 切开关 = (开: boolean) => {
    // 关也有后果（P-界面-40 组织规则开关 = 后果确认框），不确认不生效（PR10a）
    if (!开) {
      return void 问后果({
        题: "关掉客户回收？",
        后果: [
          { 标: "全员", 级: "警", 话: 关掉后果 },
          ...(value.超时回收开 ? [{ 标: "改回", 话: "「超时回收」开着：关掉后改回按项目超时回收，线索、商机阶段超时的项目回线索公海。" }] : []),
        ],
        是: "确认关掉",
        做: () => 先变(三态.开, false, () => 存({ 三态: { 开: false } }, false)),
      });
    }
    void 问后果({
      题: "打开客户回收？",
      后果: [{ 标: "全员", 级: "警", 话: 按时段写(打开后果, value.免打扰时段) }],
      是: "确认打开",
      危: false,
      做: async () => {
        const r = await 先变(三态.开, true, () => 存({ 三态: { 开: true } }, false));
        if (r.ok) 提示.success("已打开客户回收，已开始计时");
        return r;
      },
    });
  };

  const 开关 = <Switch data-set-id="recycle.switch" aria-label="客户回收（沉睡待定 → 即将回收 → 自动进公海）" checked={显(三态.开)} disabled={!!挡 || 忙} onChange={切开关} />;
  return { 刚存, 错, set错, 问后果, 后果框, 提示条, 忙, set忙, 存, 开关 };
}

/** 部分：回收 = 公海与回收段那几张；词 = 沟通质量段的占位词 + 敷衍词（合一张）；不给 = 全摆 */
export default function RecycleTab({ value, 部分 }: { value: 客户回收设置; 部分?: "回收" | "词" }) {
  const { 刚存, 错, set错, 问后果, 后果框, 提示条, 忙, set忙, 存, 开关 } = useTriSwitch(value);
  const { 三态, 挡 } = value;
  const [天, set天] = useState<Record<(typeof 套们)[number], 三态天数>>({ 内贸: { ...三态.内贸 }, 外贸: { ...三态.外贸 } });
  const [底, 记存] = useSaved<typeof 天>({ 内贸: { ...三态.内贸 }, 外贸: { ...三态.外贸 } });
  const 改了几项 = 套们.reduce((n, t) => n + 项们.filter(({ k }) => 天[t][k] !== 底[t][k]).length, 0);
  const 改了 = 改了几项 > 0;
  // 卡上的放弃和浮条的放弃同一个：退到最近存好的值（页面还没刷新时 三态 仍是旧的）
  const 弃 = () => { set天(底); set错(""); };
  // 没存就关先问（原型 st.dirty）：登记给设置浮层；改了就浮出保存条（贴底，不跟着滚走）
  useDirtyMark("recycle-days", 改了几项, 三态.开 ? "单独" : { 名: "自动回收", 存: () => 存天数().then((r) => r ?? { ok: true }), 弃 });

  /**
   * 存天数（PR10a）：客户回收开着时改了天数，今晚的夜扫按新天数对全员重算——先数一遍会变几位，确认了才存；
   * 数不出来（超时、出错）就不写数字。关着时改天数不重算任何人，一次存完不弹框（能一次做完的不加确认）
   */
  const 存天数 = async () => {
    const 改: Parameters<typeof 改组织规则>[0] = { 三态: { 内贸: 天.内贸, 外贸: 天.外贸 } };
    const 存并记 = async (框里?: boolean) => {
      const r = await 存(改, true, 框里);
      if (r.ok) 记存(天);
      return r;
    };
    if (!三态.开) return 存并记(false);
    set忙(true);
    // 预览要整库算一遍，客户多时可能慢：最多等 5 秒，过时就不写数字、照常弹确认
    const 看 = await Promise.race([
      预览客户回收(改).catch(() => null),
      new Promise<null>((ok) => setTimeout(() => ok(null), 5000)),
    ]);
    set忙(false);
    // 没权限、天数不对这类服务端明说不行的，直接说，不弹确认
    if (看 && !看.ok) return void set错(("error" in 看 && 看.error) || "没改成，请稍后再试");
    const 数 = 看?.ok ? 看.预览 : null;
    const 改了的 = 套们.flatMap((t) => 项们.filter(({ k }) => 天[t][k] !== 底[t][k]).map(({ k }) => `${t}客户${k === "进公海" ? `${三态显示名("待回收")}后进公海` : `进入${三态显示名(k)}`}：${底[t][k]} → ${天[t][k]} 天`));
    void 问后果({
      题: "改客户回收天数？",
      后果: [
        { 标: "改了", 话: `${改了的.join("；")}。` },
        { 标: "全员", 级: "警", 话: "今晚（北京时间 0 点后）起按新天数对全员重算，白天有人记了沟通的客户当场按新天数算。" },
        ...(数 ? [{ 标: "影响", 级: "警" as const, 话: 数.变 ? `按现在的数据，约 ${数.变} 位客户的状态会变${数.进公海 ? `，其中约 ${数.进公海} 位会到期自动进客户公海` : ""}。` : "按现在的数据，没有客户的状态会变。" }, ...(数.将收 ? [{ 标: "集中收回", 级: "警" as const, 话: `另有约 ${数.将收} 位已在即将回收中的客户，会在今晚或之后一两天集中进客户公海。` }] : [])] : []),
        { 标: "能改回", 话: "改回原来的天数，当晚再按原来的算一次；已经进公海的不会回来" },
      ],
      是: "确认修改",
      危: false,
      宽: 480,
      做: () => 存并记(),
    });
  };

  return (
    <div className="tri-recycle">
      {后果框}
      {部分 !== "词" && <>
      <Card
        title="自动回收"
        extra={
          <Space>
            {挡 && <span className="tri-muted">{挡}</span>}
            <span className="tri-muted">{三态.开 ? "开" : "关"}</span>
            {开关}
          </Space>
        }
      >
        <LastLine k="tri_state" 值={三态.开} />
        <div className="tri-set-note">
          沉睡待定 → 即将回收 → 自动进客户公海。{按时段写(打开后果, value.免打扰时段)}负责人是市场成员的客户不计时。默认关。
        </div>
        {套们.map((t) => (
          <div key={t} className="tri-set">
            <div className="tri-set-t">{t}客户</div>
            {项们.map(({ k, 前, 后, 最小, 最大 }) => (
              <div key={k} className="tri-set-row">
                <span className="nowrap">{三态显示名(k)}：{前}</span>
                <InputNumber data-set-id="recycle.days"
                  aria-label={`${t}客户${后.replace(/^天/, "")}的天数`}
                  min={最小} max={最大} precision={0} className="tri-num"
                  disabled={!!挡 || 忙}
                  value={天[t][k]}
                  onChange={(v) => typeof v === "number" && set天((m) => ({ ...m, [t]: { ...m[t], [k]: v } }))}
                />
                <span className="nowrap">{后}</span>
              </div>
            ))}
          </div>
        ))}
        <div className="tri-set-note">建议填 7 的倍数（一周）。</div>
        <details className="set-more">
          <summary>提醒和计时怎么算</summary>
          <p>「进入即将回收后再满 N 天自动进客户公海」可填 {进公海最小}–365 天，进公海前会提醒：21 天及以上分三次，间隔约为 N 的三分之一（默认 30 天就是第 0、10、20 天）；3–20 天三次，按天数平均分（如 9 天就在第 0、3、6 天）；1–2 天，每天提醒一次。提醒都发过、满 N 天还没处理，第 N 天凌晨自动进客户公海。</p>
          <p>客户名下内贸、外贸项目都有时取较长的一套；没有项目或项目都是「暂不分配」的按内贸。名下有订单阶段、没结束项目的客户不回收（一直算活跃），商机阶段照常计时。改了天数当晚按新的重算。</p>
        </details>
        {!挡 && (
          <div className={`tri-save${改了 ? " tri-dirty" : ""}`} data-own-save="recycle-days">
            {改了 && <span className="tri-dirty-t">改了 {改了几项} 项，还没保存</span>}
            {改了 && <Button data-set-id="recycle.act.recycletab1" disabled={忙} onClick={弃}>放弃</Button>}
            {(() => { const 钮 = <WhyOff why={!改了 && !刚存 && 没改话}><Button data-set-id="recycle.act.recycletab2" type="primary" disabled={(忙 || !改了) && !刚存} onClick={() => void 存天数()} className={刚存 ? "tri-saved" : undefined}>
              {刚存 ? <><CheckOutlined aria-hidden /> 已保存</> : "保存"}
            </Button></WhyOff>; return 三态.开 ? 钮 : <CardSave>{钮}</CardSave>; })()}
            {错 && <span className="tri-err" role="alert">{错}</span>}
          </div>
        )}
      </Card>
      {value.冷新口径 && (
        <Card title="冷项目天数">
          <div className="tri-set-note">{value.冷新口径.说}。</div>
          {(["标冷", "抄上级", "三选一", "推总管理"] as const).map((k) => (
            <div key={k} className="tri-set-row">
              <span className="nowrap">{k}</span>
              <InputNumber data-set-id="recycle.days" aria-label={`冷项目${k}天数（现在不用）`} precision={0} className="tri-num" disabled value={三态.冷项目[k]} />
              <span className="nowrap">天</span>
            </div>
          ))}
        </Card>
      )}
      {value.驻场暂缓 && <OnsiteCard 数据={value.驻场暂缓} />}
      </>}
      {部分 !== "回收" && (
        <Card title="不算有效沟通的词">
          <WordsCard 词们={value.占位词} />
          {value.敷衍词 !== undefined && (
            <WordsCard
              词们={value.敷衍词} 名="敷衍词表" 加标签="加一个敷衍词" 存动作={三态存敷衍词}
              说明="一条沟通整条只是这些词（好的、收到、了解这类敷衍短句）时，放行能存，但不算有效沟通，也不会重置超时计时。"
            />
          )}
          <div className="tri-set-note-top">
            其他不算有效沟通的情况（已定，不用设置）：中文去掉空白和标点后不足 4 个字；英文不足 2 个单词（启用了首条沟通新门槛的，启用以后写的中文、英文都按新门槛算）；只有素材没有文字。
          </div>
        </Card>
      )}
      {提示条}
    </div>
  );
}

/** 有效沟通的占位词表（T2）：一条沟通整条只是这些词时，不算有效沟通 */
function WordsCard({ 词们, 名 = "占位词表", 加标签 = "加一个占位词", 存动作 = 三态存占位词, 说明 = "一条沟通整条只是这些词时，不算有效沟通，不会重置回收倒计时。" }: {
  词们: string[] | null; 名?: string; 加标签?: string; 说明?: string;
  存动作?: (词们: string[]) => Promise<{ ok: true; 词们: string[] } | { ok: false; error: string }>;
}) {
  const router = useRouter();
  const [表, set表] = useState<string[]>(词们 ?? []);
  // 就地提示（不弹顶部）：已在表里 / 没改成
  const [提示, set提示] = useState("");
  const [新, set新] = useState("");
  const [忙, set忙] = useState(false);
  if (!词们) {
    return (
      <div className="tri-words-block">
        <div className="tri-words-head"><b>{名}</b></div>
        <div className="tri-muted">只有系统管理员能看、能改{名}。</div>
      </div>
    );
  }
  const 存 = async (下一版: string[]): Promise<{ ok: boolean; error?: string }> => {
    set忙(true);
    set提示("");
    try {
      const r = await 存动作(下一版);
      if (!r.ok) {
        set提示(r.error);
        return r;
      }
      set表(r.词们);
      router.refresh();
      return { ok: true };
    } catch (出错) {
      set提示(动作出错话(出错, "没改成，请稍后再试"));
      return { ok: false, error: 动作出错话(出错, "没改成，请稍后再试") };
    } finally {
      set忙(false);
    }
  };
  const 加 = () => {
    const w = 新.trim();
    if (!w) return;
    if (表.includes(w)) return void set提示(`「${w}」已经在表里`);
    set新("");
    void 存([...表, w]);
  };
  // 删一个词：一步做完，顶部撤销条可撤（P-界面-40 一步完成 + 撤销 = 反着做）
  const 删 = async (w: string) => {
    const 原 = 表;
    if ((await 存(表.filter((x) => x !== w))).ok) showUndo({ 话: `已删「${w}」`, 撤销: () => 存(原) });
  };
  return (
    <div className="tri-words-block">
      <div className="tri-words-head"><b>{名}</b><span className="tri-muted">{表.length} 个</span></div>
      <div className="tri-set-note">{说明}</div>
      <div className="tri-words">
        {表.length ? 表.map((w) => (
          <Tag key={w} closable={!忙} onClose={(e) => { e.preventDefault(); void 删(w); }} className="tri-word">
            <span className="clamp-1 tri-word-t" title={w}>{w}</span>
          </Tag>
        )) : <span className="tri-muted">一个都没有：只按下面那几条判</span>}
      </div>
      <Space.Compact className="tri-word-add">
        <Input data-set-id="recycle.label" aria-label={加标签} placeholder="加一个词" maxLength={20} value={新} onChange={(e) => set新(e.target.value)} onPressEnter={(e) => 真回车(e) && 加()} disabled={忙} />
        <WhyOff why={!新.trim() && "先写要加的词"}><Button data-set-id="recycle.act.recycletab3" onClick={加} disabled={忙 || !新.trim()}>添加</Button></WhyOff>
      </Space.Compact>
      {提示 && <div className="tri-err" role="status">{提示}</div>}
    </div>
  );
}

/**
 * 驻场暂缓（E-671 / E-675 / E-1103）：给负责人暂停回收计时，可同时多位（每人一行，各自起止，能逐个撤销 / 续），同一个人同一时间只能一条，每次最多 14 天；
 * 开始日可以补设过去的日子（从那天起算，到期 = 开始 + 14 天）；到期自动恢复计时并提醒系统管理员，要续再点「续 14 天」。
 * 暂缓期间他名下客户状态写「驻场暂缓」，不进沉睡待定 / 即将回收、不发提醒、不自动收回；回岗（撤销）后接着原来的天数走，暂缓那段天数不算。
 * 谁能点、同一人只能一条都在服务端判（lib/enterprise/tri-state-onsite.ts），这里只摆
 */
function OnsiteCard({ 数据 }: { 数据: NonNullable<客户回收设置["驻场暂缓"]> }) {
  const router = useRouter();
  const [选, set选] = useState<string | undefined>();
  const [起日, set起日] = useState("");
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  // 办成后先用动作带回的几行，整页在后台刷新一次（T-1005）：刷新回来、换了新数据，就照页面的
  const [刷新中, 开始刷新] = useTransition();
  const [新的, set新的] = useState<{ 底: 驻场暂缓行[]; 行们: 驻场暂缓行[] } | null>(null);
  const 行们 = 新的 && (刷新中 || 新的.底 === 数据.概览) ? 新的.行们 : 数据.概览;
  const 办成了 = (概览?: 驻场暂缓行[]) => {
    set新的(概览 ? { 底: 数据.概览, 行们: 概览 } : null);
    开始刷新(() => router.refresh());
  };
  // 灰掉要等下一次渲染，同一瞬间连点两下靠它挡
  const 占着 = useRef(false);
  const 在暂缓数 = 行们.filter((x) => x.态 === "暂缓中").length;
  const 占用们 = new Set(行们.filter((x) => x.态 !== "已到期" && x.态 !== "已撤销").map((x) => x.userId));
  const 名 = (id: string) => 数据.名们[id] || "（未知成员）";
  const [问后果, 后果框] = useConsequence();
  /** 撤销：已经过了开始日的先问是回岗还是填错了（T-0857：两种算法不同）；当天开始的、还没开始的没有过去的天数，直接撤 */
  const 点撤 = async (概: 驻场暂缓行) => {
    // 已到期 / 已回岗的那一段（T-0892）：只剩「填错了」这一种
    const 已结束 = 概.态 === "已到期" || 概.态 === "已撤销";
    if (!已结束 && (概.态 !== "暂缓中" || (概.起日 >= 数据.今天 && !概.旧段))) return void 做(() => 三态撤驻场暂缓(概.userId));
    if (占着.current) return;
    占着.current = true;
    set忙(true);
    set错("");
    // 先数「填错了」会让几位进公海；最多等 5 秒，数不出来就不写数字、照常弹框（同改天数那个框）
    const 看 = await Promise.race([
      三态预览填错撤销(概.userId, 概.起日, 已结束).catch(() => null),
      new Promise<null>((ok) => setTimeout(() => ok(null), 5000)),
    ]);
    占着.current = false;
    set忙(false);
    if (看 && !看.ok) return void set错(看.error);
    // 重新设置 / 续期过的（T-0971）：前一段在历史里，能选着一起去掉；到期日变成哪天没算出来就不给选
    const 旧 = 看?.连旧段 ?? null;
    const 会进of = (影: 填错影响 | null) => 影 && !影.总数 ? "按现在的数据，没有客户因此马上要进公海；有的客户以后可能更早到期"
      : `冻结期间本该到期的客户，今晚起就可能进公海${影 ? `（按现在的数据 ${影.总数} 位，最早 ${影.最早日} 凌晨 ${影.最早数} 位，撤销后会通知负责人）` : ""}`;
    const 会进 = 会进of(看?.影响 ?? null);
    const 变话 = 旧 && (旧.变化.length ? `客户的到期日：${旧.变化.slice(0, 3).map((x) => `${x.数} 位从 ${x.原} 变成 ${x.新}`).join("，")}${旧.变化.length > 3 ? `，另有 ${旧.变化.slice(3).reduce((n, x) => n + x.数, 0)} 位也提前` : ""}` : "客户的到期日没有变化");
    const 段of = (x: { 起日: string; 止日: string }) => `${月日(x.起日)} – ${月日(x.止日)}（离这段 ${dayjs(概.起日).diff(x.止日, "day")} 天）`;
    const 连选 = 旧 ? [`${已结束 ? "" : "填错了，"}前一段也去掉。前一段：${段of(旧)}`] : [];
    const 选项 = [...(已结束 ? ["只去掉这一段"] : ["已回岗", "填错了"]), ...连选];
    void 问后果({
      题: `${已结束 ? "去掉" : "撤销"} ${名(概.userId)} 从 ${概.起日} 起的驻场暂缓`,
      后果: [
        ...(已结束 ? [] : [{ 标: "已回岗", 话: `${概.起日} 到今天的天数算暂缓，今天起接着原来的天数走` }]),
        { 标: "填错了", 话: `人或日期填错：这一段当没设过，${已结束 ? "暂缓过的天数" : "这几天"}补算回来；${会进}`, 级: "警" },
        ...(旧 ? [{ 标: "前一段", 话: `${段of(旧)}，选「前一段也去掉」就和这一段都当没设过。${变话}；${会进of(旧.影响)}`, 级: "警" as const }]
          : 概.旧段 ? [{ 标: "前一段", 话: `${段of(概.旧段)}，这次没算出客户的到期日会变成哪天，先不能一起去掉；要去掉请先取消，再点一次` }] : []),
        { 标: "改日期", 话: 已结束 ? "去掉后当天就重新设置，别隔夜" : "选「填错了」，撤销后当天就重新设置，别隔夜" },
        { 标: "注意", 话: 已结束 ? "去掉以后不能恢复；真的驻过场的别点" : "选了以后不能改", 级: "警" },
      ],
      是: 已结束 ? (旧 ? "填错了，去掉" : "填错了，去掉这一段") : "撤销暂缓",
      危: false,
      ...(已结束 && !旧 ? {} : { 原因: { 叫: 已结束 ? "去掉哪些" : "撤销原因", 选项, 折行: true } }),
      做: async (因) => {
        const r = await 三态撤驻场暂缓(概.userId, 已结束 || 因 !== "已回岗" ? "填错了" : "已回岗", 概.起日, 已结束, ...(旧 && 因 === 连选[0] ? [{ 起日: 旧.起日, 止日: 旧.止日 }] : []));
        if (r.ok) {
          // 撤成了但没能通知到负责人：框关掉以后这句留在卡片里
          if (r.提示) set错(r.提示);
          办成了(r.概览);
        }
        return r.ok ? { ok: true } : { ok: false, error: r.error };
      },
    });
  };
  const 做 = async (动作: () => Promise<{ ok: boolean; error?: string; 概览?: 驻场暂缓行[] }>) => {
    if (占着.current) return;
    占着.current = true;
    set忙(true);
    set错("");
    try {
      const r = await 动作();
      if (!r.ok) set错(r.error ?? "没办成，请稍后再试");
      else { set选(undefined); set起日(""); 办成了(r.概览); }
    } catch (出错) {
      set错(动作出错话(出错, "没办成，请稍后再试"));
    } finally {
      占着.current = false;
      set忙(false);
    }
  };
  return (
    <Card title="驻场暂缓" extra={<span className="tri-muted">{在暂缓数 ? `${在暂缓数} 位暂缓中` : 行们.some((x) => x.态 === "待开始") ? "已排好，未开始" : "未启用"}</span>}>
      <div className="tri-set-note">给负责人冻结回收计时：他名下客户显示「驻场暂缓」，不发回收提醒，也不会自动进公海。一次最多 14 天，到期自动恢复。</div>
      <details className="set-more">
        <summary>开始日、撤销和到期怎么算</summary>
        <p>可以同时设多位，同一个人同一时间只能一条。开始日手填，不填不生效，上线后不会自动给任何人打。暂缓期间不进沉睡待定、即将回收；开始那天已经到期的客户不受影响。</p>
        <p>开始日可以补设过去的日子：从那天起算暂缓，到期 = 开始 + 14 天，到期日已过的不用补设；补设不会补发提醒。</p>
        <p>回岗（撤销）后接着冻结时的位置走；冻结期间有有效沟通的，计时归零，但冻结期内仍不走，冻结结束后从 0 开始。人或日期填错了，撤销时选「填错了」：那一段当没设过，过去的天数补算回来，名下客户可能撤销当天夜里就进公海。已经到期或已选「已回岗」的，点那一行的「填错了」，算法一样。已经重新设置或续期过的，点「填错了」时可以选把前一段也去掉。</p>
        <p>到期前 2 天和到期当天会提醒系统管理员，并写清恢复后会放掉多少位客户；要继续请再点一次「续 14 天」。</p>
      </details>
      {行们.map((概) => (
        <div className="tri-set-row" key={概.userId}>
          {/* 整句不 nowrap（390 宽约 450px 会溢出）：句子可折行，只把两个日期各包一层 nowrap，日期不被拦腰折断 */}
          <span data-testid="onsite-status">
            {名(概.userId)}：{概.态 === "待开始"
              ? <><span className="nowrap">{概.起日}</span> 开始，<span className="nowrap">{概.到期日}</span> 到期</>
              : <><span className="nowrap">{概.起日}</span> 起{概.态 === "暂缓中" ? <>，<span className="nowrap">{概.到期日}</span> 到期自动恢复计时</> : 概.态 === "已撤销" ? <>，<span className="nowrap">{概.撤销日}</span> 已回岗，已恢复计时</> : <>，已于 <span className="nowrap">{概.到期日}</span> 到期，已恢复计时</>}</>}
          </span>
          {(概.态 === "暂缓中" || 概.态 === "待开始") && <Button data-set-id="recycle.act.recycletab4" disabled={忙} onClick={() => void 点撤(概)}>{概.态 === "待开始" ? "取消" : 概.起日 < 数据.今天 || 概.旧段 ? "撤销" : "撤销（回岗）"}</Button>}
          {(概.态 === "已到期" || 概.态 === "已撤销") && <Button data-set-id="recycle.act.recycletab4" disabled={忙} onClick={() => void 点撤(概)}>填错了</Button>}
          {概.态 !== "待开始" && 概.态 !== "已撤销" && <Button data-set-id="recycle.act.recycletab4" disabled={忙} onClick={() => void 做(() => 三态续驻场暂缓(概.userId))}>续 14 天</Button>}
        </div>
      ))}
      <div className="tri-set-row">
        <Select data-set-id="recycle.onsite_owner"
          aria-label="选择驻场暂缓的负责人" placeholder="选一位负责人" showSearch optionFilterProp="label" className="tri-onsite-select"
          value={选} onChange={set选} disabled={忙} options={数据.候选.filter((u) => !占用们.has(u.id)).map((u) => ({ value: u.id, label: u.name }))}
        />
        <Input data-set-id="recycle.onsite_date" type="date" aria-label="驻场暂缓开始日期" className="tri-onsite-date" value={起日} onChange={(e) => set起日(e.target.value)} disabled={忙} />
        <WhyOff why={!选 ? "先选一位负责人" : !起日 && "先选开始日期"}><Button data-set-id="recycle.act.recycletab5" type="primary" disabled={忙 || !选 || !起日} onClick={() => 选 && void 做(() => 三态开驻场暂缓(选, 起日))}>{起日 && 起日 < 数据.今天 ? "补设 14 天暂缓" : "排上 14 天暂缓"}</Button></WhyOff>
      </div>
      {忙 && <div className="tri-muted" role="status">正在处理…</div>}
      {错 && <div className="tri-err" role="alert">{错}</div>}
      {后果框}
    </Card>
  );
}
