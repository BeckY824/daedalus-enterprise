import type { 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";
import type { 附件 } from "@/lib/attachment-rules";

export type FollowUpRow = {
  id: string;
  type: string;
  /** 企业版沟通方式（10-31），没有就按类型显示 */
  method?: string | null;
  /** 企业版发起主体（11-01），老记录没有 */
  initiator?: string | null;
  /** 售后回访（11-25，交付结清项目上记的）：方式后面带「售后回访」小标 */
  afterSale?: boolean;
  title: string;
  content: string;
  status: string;
  duration: number | null;
  occurredAt: string;
  dueAt: string | null;
  dueHasTime?: boolean | null;
  participants: string | null;
  /** 速记解析时的原始聊天记录，只有 AI 起草过的记录才有 */
  sourceText: string | null;
  /** 稳定身份用于区分同名历史成员；旧调用方未知时保留姓名展示。 */
  ownerId?: string;
  ownerName: string;
  contactName: string | null;
  /** 选过的联系人后来删了 */
  contactGone?: true;
  contactPosition: string | null;
  contactId: string | null;
  opportunityId: string | null;
  opportunity?: { id: string; name: string } | null;
  /** 记下的时间（服务器时间） */
  createdAt?: string;
  /** 编辑框的版本号（2026-10-04 J-105） */
  updatedAt: string;
  /** 企业版客户页「沟通记录」汇总时：这条属于哪个项目（null = 客户本身挂的老跟进；2026-10-29 P14） */
  项目?: { id: string; 名: string } | null;
  /** 汇总里记这条时项目在哪个节点（有「项目」才给）：和项目页同一枚阶段小块 */
  node?: string;
  /** 企业版：提交后改过（操作日志里有「改了沟通」，11-19）——列表上标「已修改」 */
  已修改?: boolean;
  /** 企业版有效沟通二期（P-沟通-16）：这条不算有效沟通（二期三条和一期几条都算，上线以后写入的），列表上标「未计入」、悬停说原因 */
  未计入?: 无效沟通原因;
  /** AI 复核后改判有效的（T-0532）：列表上挂「AI 复核」小标，悬浮写「AI 复核：算有效」 */
  AI算有效?: boolean;
  /** 太短送了 AI 却没看成（T-1384）：「未计入」的悬浮另说一句 */
  AI没看成?: boolean;
  /**
   * 企业版客户页「沟通记录」汇总时：这条沟通上的截图、录音（F-047）。只给挂在我看得到的项目上的沟通（同 api/attachments/access.ts 认沟通），
   * 没附件的不带这个字段；汇总里只看、看大图、下载，传和删回项目详情
   */
  附件?: 附件[];
  /**
   * 企业版客户页「沟通记录」汇总时（11-25 售后回访审查）：这条是我记的售后回访、挂在我看不到的交付结清项目上（我是客户负责人，补进来的那批）——
   * 项目页我进不去：这条在客户页能传截图 / 录音（服务端 认沟通 本人售后回访那一道），项目名不做链接
   */
  本人售后?: true;
  /** 本人记的且沟通录音开着（T-1427） */
  可挂录音?: true;
  /** 同上那几条：本人限时改能改到几点（ISO，写入 + 30 分钟）；客户页这条摆「修改」，过了收起（服务端 本人限时改挡 照核） */
  本人可改到?: string;
};
