"use client";

import BackToList from "@/components/BackToList";
import { 看别人时收 } from "@/components/ViewAsContext";
import { useListKeep } from "@/lib/list-keep";
import { 空显 } from "@/lib/empty-value";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { App, Button, Space, Avatar, Tag, Tooltip } from "antd";
import { PlusOutlined } from "@/components/icons";
import CopyValue from "@/components/CopyValue";
import ResetFilters from "@/components/ResetFilters";
import { 列表不问归属ID } from "@/lib/solo";
import { 关系候选 } from "@/lib/business-config";
import ListSearch from "@/components/ListSearch";
import { PageHead, CustomerLink, UserCell } from "@/components/ui";
import DataList, { type 列 } from "@/components/DataList";
import { 全列手机卡 } from "@/components/DataListCards";
import ContactForm from "../customers/[id]/ContactForm";
import { deleteUnassignedContact, restoreContact } from "../customers/[id]/actions";
import { 删完提示 } from "../customers/[id]/useContactRemoval";
import FlipRows from "@/components/FlipRows";
import { WhyOff } from "@/components/SchemeC";
import OrphanSidePanel from "./OrphanSidePanel";
import { avatarColor, initial, AVATAR_TEXT, 成员选项 } from "@/lib/utils";
import { useBusiness } from "@/lib/business-client";
import FilterSelect from "@/components/FilterSelect";

type Row = {
  id: string;
  name: string;
  position: string | null;
  phone: string | null;
  email: string | null;
  wechat: string | null;
  isPrimary: boolean;
  remark: string | null;
  updatedAt: string;
  /** 从客户上移出、人留着的（UnassignedContact）。没有所属客户，customerId 是空串 */
  未归属: boolean;
  /** 未归属的人原来是哪位客户的，鼠标停上去给人看 */
  原来: string | null;
  customerId: string;
  customerName: string;
  school: string | null;
  ownerName: string;
  ownerId: string;
  ownerEmail: string;
  /** 企业版联系人挂多位客户（P13）：主客户之外另外挂着的几位客户名（没有就不给） */
  也挂在?: string[];
};

function ContactsView({
  rows: 全部行,
  总数,
  keyword,
  学员们,
  有客户 = 学员们.length > 0,
  能新建客户 = true,
  只能看 = false,
  新建挡话,
  users,
  号码种类,
  职务选项,
}: {
  rows: Row[];
  /** 库里一共多少条。行只取了前 300，分页条不能拿行数冒充总数 */
  总数: number;
  keyword: string;
  /** 「添加联系人」时挑归属用的。联系人挂在某一位学员下面，没有归属的联系人没有意义 */
  /** label：重名的带公司和手机尾号（2026-10-04 J-016） */
  学员们: { id: string; name: string; label?: string }[];
  有客户?: boolean;
  /** 空态「去建第一位客户」摆不摆（服务端 能新建，1212A-71）；不能的没有这个钮 */
  能新建客户?: boolean;
  /** 只读管理员 / 纯销售教练（服务端写全拦，同 permissions.ts 只读角色）：不摆「添加联系人」，点了必被拒 */
  只能看?: boolean;
  /** 设了「只看某人」：「添加联系人」、未归属那位的保存 / 彻底删除灰着写这句（T-0957）；没设 = 不给 */
  新建挡话?: string;
  /** 负责人候选。只用来判断是不是只有一个人 */
  users: { id: string; name: string }[];
  /** 企业版：给了「添加联系人」就用企业版那套表单（同客户页）；未归属的人编辑照旧 */
  号码种类?: { 名: string; kind: string; active: boolean }[];
  职务选项?: string[];
}) {
  const b = useBusiness();
  const router = useRouter();
  const [kw, setKw] = useState(keyword);
  const [pending, startTransition] = useTransition();
  const [表单开着, set表单开着] = useState(false);
  /** 点开的那位未归属联系人（编辑、挂回某位客户、彻底删除都在这个框里） */
  const [在改, set在改] = useState<Row | null>(null);
  /**
   * ls.ct.orphan：未归属的人在编辑框里「彻底删除」，就地确认一次；删成了关框、能恢复的顶部撤销条可撤（撤销 = 照快照恢复），不能的写明不能找回（未归属是真删，不进回收站）。
   * 没删成：问句留着，原因由框里就地确认那一行带回（不弹顶部提示）
   */
  const { message } = App.useApp();
  async function 彻底删(r: Row) {
    const res = await deleteUnassignedContact(r.id);
    if (!res.ok) return res;
    set在改(null);
    router.refresh();
    删完提示(message, res, `已删除「${空显(r.name)}」`, async () => {
      const u = await restoreContact(res.快照);
      if (u.ok) router.refresh();
      return u;
    });
    return { ok: true };
  }

  /*
    关系和负责人两个筛选在本地做：这一页一次最多取 300 行，已经全在手上了，
    为两个下拉再跑一趟服务端不值当。关键词那个仍然走服务端——它要搜的是全库（在地址栏里）。
    这三个记在这个标签页里（29R 推广，11-20）：点进客户详情再回来、刷新，筛的还在
  */
  const [关系, set关系] = useListKeep("list-keep:contacts:position", "");
  const [负责人, set负责人] = useListKeep("list-keep:contacts:owner", "");
  const [归属, set归属] = useListKeep<"" | "有" | "无">("list-keep:contacts:owned", "");
  const 有未归属 = 全部行.some((r) => r.未归属);
  const 关系选项 = useMemo(
    () => [...new Set(全部行.map((r) => r.position).filter(Boolean))].map((v) => ({ value: v as string, label: v as string })),
    [全部行],
  );
  const 负责人选项 = useMemo(
    () => 成员选项([...new Map(全部行.filter((r) => !r.未归属).map((r) => [r.ownerId, { id: r.ownerId, name: r.ownerName, email: r.ownerEmail }])).values()]),
    [全部行],
  );
  /** 只有一个人：负责人列和筛选都不摆（审查 D2），见 lib/solo.ts */
  const 不问归属 = !负责人 && 列表不问归属ID(users, 全部行.filter((r) => !r.未归属).map((r) => r.ownerId));
  /**
   * 边打字边筛（ls.ct.search）：框里的字和服务端已经搜过的不一样时，先在手上这一批里按字筛掉对不上的，
   * 不等停顿和服务端；服务端那一趟回来（keyword 跟上了）就以它为准、不再本地筛（它搜的是全库，字段也更全）。
   * 只会筛少、不会多出来：手上这批没有的人要等服务端
   */
  const 先筛 = kw.trim() !== keyword ? kw.trim().toLowerCase() : "";
  const rows = useMemo(
    () =>
      全部行.filter(
        (r) =>
          (!关系 || r.position === 关系) &&
          (!负责人 || (!r.未归属 && r.ownerId === 负责人)) &&
          (!归属 || (归属 === "无") === r.未归属) &&
          (!先筛 || [r.name, r.phone, r.wechat, r.email, r.customerName, r.school, r.position].some((v) => v?.toLowerCase().includes(先筛))),
      ),
    [全部行, 关系, 负责人, 归属, 先筛],
  );

  const 列表: 列<Row>[] = [
    {
      title: "联系人", key: "name", dataIndex: "name", width: 200, 常驻: true,
      render: (v, r) => (
        <Space size={8}>
          <Avatar size={24} style={{ background: avatarColor(v), color: AVATAR_TEXT, fontSize: 12 }}>{initial(空显(v))}</Avatar>
          {/* 姓名可以空（11-17）：没填显示「—」 */}
          <span style={{ fontWeight: 600 }}>{空显(v)}</span>
          {r.isPrimary && (
            <Tag className="tag-key" style={{ margin: 0 }}>
              关键
            </Tag>
          )}
        </Space>
      ),
    },
    {
      title: `所属${b.customer}`, 列名: `所属${b.customer}`, key: "customerName", dataIndex: "customerName", width: 240,
      render: (v, r) =>
        r.未归属 ? (
          <span className="muted" title={r.原来 ? `原来在「${r.原来}」下面` : undefined}>
            未归属
          </span>
        ) : (
          <span style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <span style={{ minWidth: 0, flex: "0 1 auto", overflow: "hidden" }}>
              <CustomerLink id={r.customerId} name={v} company={r.school} />
            </span>
            {r.也挂在 && r.也挂在.length > 0 && (
              <Tooltip title={`也挂在：${r.也挂在.join("、")}`}>
                <span className="muted nowrap" style={{ flex: "none" }} aria-label={`另外挂在 ${r.也挂在.length} 位${b.customer}上`}>+{r.也挂在.length}</span>
              </Tooltip>
            )}
          </span>
        ),
    },
    // 他在客户那边是什么人（本人、采购、财务；教培里是母亲、父亲），候选跟着业务配置走。列名原叫「关系」，看不出指什么（交互方案 P2，10-30）
    { title: "职位 / 角色", key: "position", dataIndex: "position", width: 120, render: (v) => v ?? <span className="muted">—</span> },
    {
      title: "电话 · 微信", 列名: "电话 · 微信", key: "phone", width: 220,
      render: (_, r) =>
        r.phone || r.wechat ? (
          <span className="copy-val-row" style={{ maxWidth: 200 }}>
            {r.phone ? <CopyValue 叫法="电话" value={r.phone} /> : "—"}
            {r.wechat && <span className="muted copy-val-t"> · {r.wechat}</span>}
          </span>
        ) : (
          <span className="muted">—</span>
        ),
    },
    ...(不问归属 ? [] : [{ title: "负责人", 列名: "负责人", key: "ownerName", dataIndex: "ownerName", width: 140, render: (v: string, r: Row) => (r.未归属 ? <span className="muted">—</span> : <UserCell name={v} size={24} />) }]),

    { title: b.fields.school, key: "school", dataIndex: "school", width: 180, 默认: false, render: (v, r) => <span className="muted">{(!r.未归属 && v) || "—"}</span> },
    { title: "邮箱", key: "email", dataIndex: "email", width: 220, 默认: false, render: (v) => (v ? <CopyValue 种类="邮箱" 叫法="邮箱" value={v} style={{ maxWidth: 200 }} /> : <span className="muted">—</span>) },
  ];

  function search(v: string) {
    startTransition(() => router.push(v ? `/contacts?keyword=${encodeURIComponent(v)}` : "/contacts"));
  }

  return (
    <div className="wmod-page">
      {/*
        「添加联系人」在这儿也给一个（设计稿 14/PAGE）。
        它和页面规则「优先从记录页添加」不矛盾：规则说的是**填得对**——
        联系人必须挂在某一位学员下面，所以这条路的第一格就是选人，
        选完之后用的是记录页那张同一个表单（components 只有一份）。
      */}
      <PageHead
        返回={<BackToList 不看最近 />}
        title="联系人"
        subtitle="档案里的联系人"
        extra={
          只能看 ? undefined : (
            <WhyOff why={新建挡话} placement="topRight"><Button type="primary" icon={<PlusOutlined />} onClick={() => set表单开着(true)} disabled={!有客户 || !!新建挡话}>
              添加联系人
            </Button></WhyOff>
          )
        }
      />

      {/* 服务端那一趟在路上：表不转圈（行已经按字先筛好了），表格淡一点说明还在核对（搜索框不淡，人还在打字） */}
      <div className={`ct-list${pending ? " ct-wait" : ""}`} aria-busy={pending || undefined}>
      {/* ls.ct.search「改后」：边打字边筛，留下的行从原位置滑到新位置（FLIP），不是整表一跳；减弱动态 / 行多直接换 */}
      <FlipRows>
      <DataList<Row>
        // 关系、负责人、归属是在本地筛的：拿取回来的行数比，筛完行变少不算截断（J-015）
        截断={{ 总数, 取回: 全部行.length }}
        页="contacts"
        白底
        // 进客户详情再回来、刷新：第几页、横滚还原（29R 推广）
        回来还原
        空库={全部行.length === 0 && !keyword}
        列={列表}
        行={rows}
        // 手机一人一张卡：姓名和「关键」同一行，名字长了省略名字、标签不掉下去
        手机卡={全列手机卡(列表, {
          空不画: true,
          名: (r) => (
            <span className="ct-card-name">
              <span>{空显(r.name)}</span>
              {r.isPrimary && <Tag className="tag-key">关键</Tag>}
            </span>
          ),
        }, ["name"])}
        // 未归属的人没有「他的客户」可去：点开就地编辑，在框里挂回某位或彻底删除；只读角色不给点（框里全是写，点了必被拒）
        行链接={(r) => (r.未归属 ? "" : `/customers/${r.customerId}`)}
        行点击={只能看 ? undefined : (r) => set在改(r)}
        空态={{
          title: "还没有联系人",
          hint: `联系人是${b.customer}那边真正在对话的人：${关系候选(b).slice(0, 3).join("、")}。他挂在某一位${b.customer}下面，所以要先有${b.customer}。`,
          primary: 只能看 || 新建挡话
            ? undefined
            : 有客户
              ? { label: "添加第一位联系人", onClick: () => set表单开着(true) }
              : 能新建客户 ? { label: `去建第一位${b.customer}`, onClick: () => router.push("/customers?new=1") } : undefined,
        }}
        筛选={
          <Space wrap size={[10, 10]}>
            <ListSearch placeholder={`姓名 / 电话 / 微信 / ${b.customer} / ${b.fields.school}`} value={kw} onChange={setKw} onSearch={search} />
            <FilterSelect
              style={{ width: 140 }}
              placeholder="全部职位 / 角色"
              allowClear
              value={关系 || undefined}
              onChange={(v) => set关系(v ?? "")}
              options={关系选项}
            />
            {!不问归属 && (
              <FilterSelect
                style={{ width: 150 }}
                placeholder="全部负责人"
                allowClear
                value={负责人 || undefined}
                onChange={(v) => set负责人(v ?? "")}
                options={负责人选项}
              />
            )}
            {(有未归属 || 归属) && (
              <FilterSelect
                style={{ width: 140 }}
                placeholder="全部归属"
                allowClear
                value={归属 || undefined}
                onChange={(v) => set归属(v ?? "")}
                options={[
                  { value: "有", label: `挂在${b.customer}下` },
                  { value: "无", label: "未归属" },
                ]}
              />
            )}
            <ResetFilters
              显示={Boolean(keyword || 关系 || 负责人 || 归属)}
              onClick={() => {
                setKw("");
                set关系("");
                set负责人("");
                set归属("");
                startTransition(() => router.push("/contacts"));
              }}
            />
          </Space>
        }
      />
      </FlipRows>
      </div>

      <ContactForm
        open={表单开着}
        onClose={() => set表单开着(false)}
        onSaved={() => {
          set表单开着(false);
          router.refresh();
        }}
        学员们={学员们}
        record={null}
        号码种类={号码种类}
        职务选项={职务选项}
      />

      {/* ls.ct.orphan：未归属的人在右侧浮起的面板里改、挂回、彻底删除 */}
      <OrphanSidePanel>
      <ContactForm
        open={在改 !== null}
        onClose={() => set在改(null)}
        onSaved={() => {
          set在改(null);
          router.refresh();
        }}
        学员们={学员们}
        record={在改}
        未归属 只看挡话={新建挡话}
        onDelete={
          在改
            ? () => 彻底删(在改)
            : undefined
        }
      />
      </OrphanSidePanel>
    </div>
  );
}

/** 看别人视角时收起写入钮（只读管理员同一套收法） */
export default 看别人时收(ContactsView, { 只能看: true });
