/**
 * 企业版「超时未跟进自动转」（11-17，客户确认的规则；指定回复时间的后续）：线索阶段、分给销售的项目，负责人一直没记有效沟通，
 * 先提醒、再自动收回分给下一位销售，接手人同样计时，同一项目最多自动转 3 次（P-转-48），转满留在最后一位、只提醒建线索人的直属上级（销售建的）或直属市场管理（市场建的）。
 * 两种起算（11-20 用户定「选1」：没填指定回复时间的，从分配给销售那一刻起算 1.5 小时）：
 *   - 填了指定回复时间的 = 按指定回复时间（按时）：下面规则 1 原样
 *   - 没填指定回复时间、市场分给销售的 = 按分配时刻（按分配）：分给现负责人那一刻 + 1 小时没记有效沟通 = 超时提醒，再 30 分钟 = 自动转，
 *     后面和按时的一样（接手人同样计时、夜里顺延、一遍只走一步）
 *
 * 规则（客户原意）：
 *   1. 时间线：指定回复时间前 30 分钟提醒（已有，reply-notice.ts）→ 过了 1 小时还没记有效沟通 = 超时提醒（站内 + 飞书 + 首页待办）
 *      → 再过 30 分钟还没记 = 自动转给下一位销售。接手人同样：接手 1 小时提醒，再 30 分钟没记再转；每人最多 1.5 小时。
 *      北京时间 22:00–08:30 什么都不执行；周末和法定节假日整天和夜里一样不执行，调休上班的周六周日照常计时（客户 11-21 选方案 B）。
 *      哪天上班见 cn-workday.ts（按年录国务院办公厅通知，没录的年份按周一到周五）。
 *      E-570（4 个工作小时自助链）已作废：E-842 / E-848（12-04，Even 原话「新建立的第一条沟通…无效就 30 分钟提醒、60 再提醒、90 收回，只用这一条」「时限维持 30/60/90」）
 *      取代，自建、自领和分配、转来的同一把尺子（首条步后 / 首条该做），没有自助分支。
 *      顺延后重新计时（客户 11-22「需要重新计时」，P-转-43）：链上任何一步（超时提醒、自动转）该发的时刻落在不执行时段，
 *      就在下一个工作日 08:30 发超时提醒（E-978 更正，5B）、09:00 还没记才转：
 *        · 周六上午分来（起点在不执行时段）→ 下周一 08:30 起算 → 09:30 提醒 → 10:00 转；周五 21:30 分来 → 下周一 08:30 提醒 → 09:00 转
 *        · 周五 21:45 已发提醒、22:15 该转 → 下周一 08:30 再发一次超时提醒（注明顺延后重新计时）→ 09:00 转
 *        · 工作时段内没被顺延的照旧：1 小时提醒、再 30 分钟转
 *      见 超时提醒到期 / 超时转出安排 / 该做。
 *   2. 原负责人收一条「超时未跟进已自动收回并分配给其他成员」（站内 + 飞书）。
 *   3. 客户跟着线索给接手人。唯一例外：原负责人手上还有这位客户别的进行中项目 → 客户留在原负责人名下，接手人在项目页看到「该客户在 XXX 名下」。
 *      这是 P-转-04（项目层动作不动客户）的例外，只在这条自动转里。
 *
 * 生效范围（11-20 事故后用户定「只对上线后新分配的计时、之前的跟进也算」）：
 *   - 生效时刻 = Setting 超时转生效key（ISO 时刻）：开关从关拨到开时记成打开那一刻（超时转重新起算）；从没记过的（新装、默认开着上线），
 *     开着时第一遍扫记成那一刻（= 上线时刻）；有这一行但值坏了不覆盖（只记日志、按现在算）。超时基准早于生效时刻的一律不起链；
 *     还在走的、基准早于生效时刻的停掉。
 *     按分配 = 分配基准（被分配 / 销售自建 / 销售自领那一刻）在生效时刻以后；
 *     按时 = 指定回复时间（结束，没填用开始）在生效时刻以后，且分配基准（同按分配的取法）也在生效时刻以后——老分配的线索新填了指定回复时间
 *     也不计时（11-20 Even「只计之后新分配、销售自己新建、从公海领取的」）；还在走的按时链只在分配基准算得出、且早于生效时刻时停
 *     （11-20 21:06 一批把 11-14 管理从客户公海分的、往回 7 天里的老分配一口气转走 77 条）
 *   - 之前的跟进也算（按时、按分配、历史三种都是）：负责人本人在这位客户上记过的有效沟通（任何时候、挂哪条项目都算、没挂项目的也算），
 *     就算已沟通——不是首次沟通，不起链、在走的停下，改了指定回复时间也不重开（负责人以前在这位客户身上跟过：导入的历史跟进、报过价的，
 *     不是「分来没人理」）。不算：跟进任务 / 跟进提醒（TASK / REMIND）、同号留痕、空的占位的、别人记的（市场建档那条照旧不算）
 *   - 生效时刻可以先设成将来（Even 11-20「两步走」第一步：北京 11-21 09:30 起只对新分配的）：开关先开着，到那一刻之前一律不计时；
 *     开关从关拨到开时，已经设了将来的生效时刻就留着它（不改成打开那一刻）
 *   - 计时范围（用户 11-20「包括」，覆盖 P-转-28 里销售自持只提醒那半句；Even「销售进行新增」）：别人分给他的、
 *     销售（业务角色有 sales）自己新建的、自己从公海领取的都计时、到点照转。总管理、系统管理员、销售管理、市场成员自己建给自己 / 自己领的
 *     不计时（别人分给他们的照常按分配算）；导入 / 同步建的（创建人记成负责人）不算自建、不从建档起算（P-转-41「导入不起算」）。
 *     只管「首次沟通」：负责人接手（被分配、新建、领取、超时转来）后记下第一条有效沟通，这条链就停下，之后不再计时
 *   - 历史数据起算（Even 11-20「两步走」第二步；用户 11-20 定北京 12-01 00:00 = 2026-11-30T16:00:00Z，夜里照旧不执行 → 08:30 起算，30 分钟 09:00 首提醒、60 分钟 09:30 再提醒、90 分钟 10:00 转；起算后 1 小时落夜里的 = 次日 08:30 提醒、09:00 转）：
 *     Setting 历史起算key（ISO 时刻），没设 = 不启用。到了这一刻，基准算不出或早于生效时刻的线索（导入的、生效前分的、销售自建的、领取的、
 *     指定回复时间早就过了的），只要不是自留不计的（市场成员自留、非销售自建给自己）、负责人在这位客户上一条有效沟通都没记过
 *     （同「之前的跟进也算」），也进链，
 *     计时起点 = 历史起算时刻（项目比它晚建的按建的那一刻；早于生效时刻的按生效时刻），按分配那一套走（提醒、30 分钟后转），不受往回 7 天的窗口限制。
 *     一遍最多新起 历史一批 条（第一遍几千条分几分钟起，不一口气读进内存）
 *
 * 周末白天计时（1213A-69，E-1244 二选 A；组织规则「周末白天计时」，默认关）：只管首次跟进这一条链（首条* 那一组：按分配、自建、自领、历史起算、驳回重计）。
 *   接收设置里「周末、节假日也接收」开着的人，休息日 08:30–22:00 照常计 30 / 60 / 90 分钟，22:00–08:30 照旧不计；没开的人整天照旧不计。
 *   钟口径（谁照常、起点从哪起算）在 首条口径 + weekend-clock.ts，全部现算、不写库。约了回复时间的链（该做 / 超时转出安排）、线索验证、重复咨询验证不动。
 *
 * 规则没说、按默认做的（集中在本文件，改口径只改这里）：
 *   - 超时基准：按时 = 指定回复时间的结束，没填结束用开始（一个时间点就是它；一段时间按段尾）；
 *     按分配 = 分配基准()：最近一次「别人把这条线索分给他」的时刻。起算的只有这几种留痕（算起算()）：
 *     只有「别人把这条项目分给他」起算，靠留痕原因的开头认（carry-tasks.ts 那几句，写痕的入口各自带上），不靠时间：
 *       · 分配入口（自动分配、指定分配、定时分配到点，assign-actions.ts 分项目给；市场新增客户时指定分配，new-cust-assign.ts；批量自动分配同一客户也勾选了的几条，market-transfer.ts）：转让留痕，原因以「分配方式：」开头
 *       · 手动转让（改项目，含改公海里项目的负责人）：转让留痕，原因是 待办痕（「原负责人没做完的待办…」），没碰待办的记「手动转让」
 *       · 管理从线索公海分项目（分配公海项目，pool-assign-projects.ts）：pool-claim，原因以「从线索公海分配」开头
 *         （客户还在市场手里、跟着市场转给他的也算，P-公海-11）
 *       · 管理从客户公海分客户带出的线索公海项目（客户公海分配、分项目时整包出公海）：pool-claim，原因以「从客户公海分配」开头
 *       · 市场新建时直接给销售（没有转让留痕，只有一条分配记录；含查重领取新建的那条）：按那条分配记录的时刻
 *     不起算（总控 11-20 定，P-转-28「只转市场分给销售的」：跟着客户带过去的、自己拿的不是「分给他」）：
 *       · 操作人就是接手人的（ProjectNodeLog.userId = toOwnerId；分配记录 byUserId = toUserId）：自己去公海领、自己分给自己、
 *         从客户公海领客户顺带过来的公海项目、导入出公海
 *       · 跟着客户带过去的：客户转让、管理分客户、查重领取（含带出线索公海的旧项目），原因「跟着客户转过来」开头；
 *         离职交接（交客户、只交项目、全部交给里的其余和同事两组），原因「离职交接」开头；市场转客户带项目，原因「随客户转走」开头
 *       · 原因空的转让留痕（没带开头的转项目调用、改项目没碰待办）、别的原因：从回收站恢复跟客户现负责人（「从回收站恢复…」，
 *         已停的链也不重启）、数据脚本（如「客户合并：随…并入」）
 *       · 11-20 以前写的老留痕没有这几个开头：pool-claim 按同一个客户、相差不到 随客户秒 秒、换给同一人的客户换负责人记录认——
 *         那行是管理分客户公海（kind pool-assign）= 起算（11-14 那批），别的种类（转让、离职、市场转、领取）= 不起算，没有那行 = 分线索公海项目、起算
 *         （老的分线索公海项目、客户跟着市场转的那种认不出来，按市场转不起算）；
 *         原因空的转让留痕一律不起算（老的离职交接只交项目也是这样）。老的查重领取带出的项目客户换人记录也是 pool-assign，认不出来，
 *         照起算（上线时往回 7 天里一条都没有）
 *       · 超时自动转那几行跳过（链上第一位的分配时刻不随轮转挪；主动放弃转出那行同样跳过，32H lead-giveup.ts）；没留痕就换了负责人的（导入改负责人）= 不知道什么时候到他手上
 *     还得是「分来的」（是分来的()）：自留、自持的没填指定回复时间不进链
 *   - 有效沟通（11-20 用户定：只认负责人本人记的）：只算记录人（FollowUp.ownerId）= 这条链当前负责人（项目 ownerId）的沟通；
 *     别人记的（销售管理、市场、前负责人、同事）一律不算、不让链停下（超时提醒正文写明「需负责人本人记录有效沟通」）。
 *     「有效」三处同一个判定（reply-notice.ts 是有效沟通）：有内容（空的、占位的不算），不是跟进任务 / 跟进提醒（TASK / REMIND），
 *     不是同号再次录入的系统留痕（标题 同号标题 或挂项目节点 同号节点：客户又来问不等于负责人回了）。三种基准都一样：
 *     按时 = 提醒时刻（开始 ?? 结束 − 30 分钟）以后挂在这条项目上、负责人本人记的有效沟通（reply-notice.ts 已回复的 传 只认负责人；
 *     它自己的 30 分钟前提醒、首页「待回复客户」不传，照旧谁记的都算、只排同号节点）；
 *     按分配、历史 = 基准那一刻之后（createdAt 严格晚于基准）挂在这条项目上、负责人本人记的有效沟通，建的人建档那一刻随手记的
 *     （建的人记的、和项目建档相差不到 建档随手记秒 秒）这一项不算——例：市场建档记了一条沟通、同一分钟自动分给销售，
 *     销售之后没记 → 照样进链；市场、管理之后又记了 → 照样进链。
 *     建档向导（带项目 / 只建客户）、客户页新建项目带出的首条沟通（FollowUpProject.withProjectCreate）按有效判（E-843 起），
 *     和别的沟通同一把尺：它是有效沟通就算已跟进；无效（如太短、无实质内容）才照样提醒、转走（原「建档首条一律不算」的 E-570 口径已作废）。
 *     外加三种都看「之前的跟进也算」（见上「生效范围」）。任何时候记了，这条链就停下（这一位不再提醒、不再转）
 *   - 计时口径（11-22 起，见上规则 1「顺延后重新计时」）：计时起点（分配 / 接手 / 指定回复时间）本身落在不执行时段的，从下一个工作日 08:30 起算
 *     （07:30 分来 = 08:30 起算 → 09:30 提醒；不然 07:29 分来 09:30 提醒、07:31 分来反倒 08:31 提醒）；起算后 1 小时提醒落在不执行时段 =
 *     下一个工作日 08:30 提醒；提醒实际发出 + 30 分钟落在不执行时段 = 下一个工作日 08:30 再提醒一次 → 09:00 转。
 *     21:50 接手 → 22:50 该提醒 → 次日 08:30 提醒 → 09:00 转。库里只存计时起点（since）和提醒实际发出的时刻（overdueAt），
 *     下一步的时刻每遍现算、不落库：改口径后已经在路上的链下一遍就按新口径走，不用迁移
 *   - 下一位 = 现成的自动分配挑人（assign-actions.ts 超时转出：这条线索定好的流转线、参与状态、本月分得最少、并列最早进池，
 *     配额照查），排除现负责人和这一轮超时过的人；人人都轮过一遍 → 开新一轮（仍不给现负责人）。挑不到 = 不转、留在现负责人手上，
 *     只记日志，下一分钟再试（不通知上级）
 *   - 按线流转（[32G]，Even 11-20）：线 = 项目上的流转线（Project.flowLine：市场分配 / 新增 / 管理指定时写，flow-line-core.ts），
 *     超时转不改线、接手人换了线不变；没有流转线按当时负责人所在事业部兜底。不看项目业务线、客户业务线 / 区域、电话。
 *     判不出线 = 不转、留在现负责人手上只记日志；这条线里挑不到人 = 不转、不跨线
 *   - 转出算接手人的一次分配（占本月分配数）、清待分配、接手人照常收「分给你」；项目留痕记一行转让，原因「超时未跟进自动转」，操作人「系统」
 *   - 自动轮转不重置超时回收日（客户 11-19 第 14 题 B）：项目超时回收的起点不认上面那行（timeout.ts 是超时自动转痕），
 *     客户跟着转的那行（overdue-assign）三态钟也不归零（tri-state-transfer.ts 换人方式 不收它）；手动转让、领取照旧归零。
 *     本文件的接手时刻照旧认那行（接手人的 1.5 小时从轮转那刻算）
 *   - 只管：线索阶段、没结局、不在公海（项目和客户都不在）、不在回收站、不在待分配；有分配基准（填没填指定回复时间都要，见「生效范围」）
 *   - 只转「分出去」的线索（11-18 客户定第 1 题 B）：负责人是别人分给他的（负责人不是建的人，或有一行把它分给现负责人的分配记录，
 *     或别人从线索公海分给他的 pool-claim 留痕，11-20）才转；销售自建、自领的 11-20 起也转（见「计时范围」）。
 *     市场成员自留、非销售自建自留的算不出分配基准，11-20 起填了指定回复时间也不进链（以前到点只提醒本人、不转；
 *     只提醒不转那条路（可转of、自留超时话）留着，只剩改版前已经起了的链会走到）。以后有人把它分给别人了，按新负责人从接手那刻重新计时，到点照转
 *   - 别人手动换了负责人：按新负责人从他接手那刻重新计时（这一轮超时过的人照记）。按分配的链还在走时同样（基准钉在起链那一刻）；
 *     按分配的链已经停了（记过有效沟通）再被转让 / 分给别人 = 新的一次分配，整条重来，接手人从那一刻起算
 *   - 出了范围（进公海、有结局、转商机、客户进公海、进回收站）的链就此停下，领回来 / 恢复了也不再接着转
 *   - 改指定回复时间 = 基准对不上 = 整行重来：改了时间按新时间；从空填上 = 改按时（按新填的时间，往回 3 天）；
 *     负责人本人记过有效沟通的（链因首次沟通停了）重来也马上停，不提醒（之前的跟进也算）；
 *     清空 = 改按分配（分配在往回 7 天里、分配后没记有效沟通的照进链，上线后一样先提醒、30 分钟后才转）；清空了又没有分配基准 = 链停下
 *   - 起链只往回看：按时 起链往回看天 天、按分配 分配起链往回看天 天，且不早于生效时刻（见上「生效范围」）；
 *     刚过完周末 / 法定长假的那个工作日，再补上紧挨着的不上班天数（往回看起点：假期里钟不执行，不补就过期漏掉）；
 *     停过机的按状态补：一遍只走一步，超时提醒补发了再等 30 分钟才转，不连环转
 *   - 客户随线索换人时，原负责人在这位客户上没做完的计划、待办一起给接手人；已结束的项目照留原负责人名下当历史
 *
 * 挂在夜扫那个每分钟的钟上（lib/project/nightly.ts，多进程只一个进程跑），排在定时分配、指定回复提醒后面。
 * 一条只发一次靠 EntNotice 的 (userId, dedupeKey) 唯一键；链走到哪一步记在 EntReplyOverdue（迁移 150）。任何一步出错只记日志，从不往外抛
 */
import { 待审批的项目ids, 重计时刻们, 近期重计的项目ids, 清理离开名下的待审批 } from "./release-cap";
import { 跨并暂停中的项目 } from "./project-merge-request";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "./soft-delete-core";
import { 查完再写 } from "@/lib/check-then-write";
import { 带走一位 } from "@/lib/carry-over-db";
import { 系统, 超时自动转理由, 是超时自动转痕 } from "@/lib/project/timeout";
import { 导入待认领条件 } from "@/lib/project/import-history";
import { 历史待补的ids } from "@/lib/project/import-history-db";
import { 指定回复文字, 短时刻, 客户在谁名下话, 截止钟点话 } from "@/lib/project/time-fields";
import { 超时转出 } from "@/app/(app)/leads/assign-actions";
import { notify, 挂后台推 } from "./notify";
import { 记没人接, 发没人接 } from "./reply-overdue-stuck";
import { 推通知们, 推汇总 } from "@/packs/push";
import { 通知文字打码 } from "./notice-mask";
import { 分配通知, 分配后估算推送, 带放弃链接 } from "./notice-sources"; import { 客户话账本, type 客户话条 } from "./reply-overdue-customer-line";
import { 有规矩 } from "@/lib/house-rules";
import { 视图中跳过 } from "./view-as";
import { 客户有未裁定异议, 读全部待裁定行, 挡着项目的异议 } from "./objection-guard";
import type { 待裁定行 } from "./objection-guard";
import { 已回复的, 是有效沟通, 读沟通附件们, 不是沟通的类型, 回复提醒时刻 } from "./reply-notice";
import { 忘掉没转成, 记没转成 } from "./reply-overdue-log";
import { 没联系上的沟通, 有效顺延们, 还算顺延, 顺延记号, 记顺延提醒, 顺延停表, 结束顺延, 作废出圈的顺延, type 顺延行 } from "./no-reach";
import { 超时汇总文, 汇总转时, 转出汇总文 } from "./reply-overdue-digest";
import { 读试过, 本轮排除 } from "./reply-overdue-tried"; import { 停用超时账, type 停用收法 } from "./reply-overdue-stopped";
export { 超时汇总文, 汇总转时, 转出汇总文, 汇总列几个 } from "./reply-overdue-digest";
import { 并附件, type 沟通附件, 无效沟通原因of, 无效原因话, 有效沟通最少字数, type 无效沟通原因 } from "./tri-state-quota";
import { 系统操作人 } from "./scheduled-assign";
import { recordAudit } from "@/lib/audit";
import { 超时转令牌 } from "./scheduled-assign-token";
import { 规则开着 } from "./rules";
import { 待办痕头, 公海分配痕, 线索公海分配痕, 手动转让痕 } from "@/lib/project/carry-tasks";
import { 同号节点 } from "./same-number-collab";
import { 读占位词, 分段查 } from "./tri-state-db";
import { 扫描没扫成告警, 扫描扫成了 } from "@/lib/upstream-alert";
import { getSetting, setSetting } from "@/lib/settings";
import { 同号标题 } from "./same-number-mark";
import { 链表统计保鲜 } from "./reply-overdue-stats";
import { 读组织于, 权限组织 } from "./org";
import { 是市场成员of, 直属上级of, 离职直属上级, 管理员类别们of, type 组织 } from "./org-core";
import { 只留销售 } from "./assign-line";
import { 是工作日, 北京日, 北京时刻话, 下一天, 前一天, 刷新公司自定日, 读免打扰, 在夜里, 在夜里时段, 每份都在夜里, 在途算, 逐份顺延 } from "./cn-workday";
import { 攒已记, type 汇总种 } from "./digest-round";
import { 记夜扫结果, 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 客户跨线问题 } from "./owner-same-line";
import { 读周末钟, 他休息日照常, type 周末钟 } from "./weekend-clock";

/**
 * 总开关 = 组织规则「超时未跟进自动转」（rules-table.ts，设置 → 组织架构里系统管理员拨，默认开）。
 * 关着 = 只留 30 分钟前那条提醒，不做超时提醒和自动转、首页待办不标超时；已经转出去的不回滚，链停在原处不动。
 * 再打开 = 重新生效（超时转重新起算）：生效时刻记成打开那一刻，在计时的链全停，只对打开以后新分配的计时，
 * 不会一打开就把关着期间、或打开以前分的一口气转走
 */
export const 超时自动转开着 = (): Promise<boolean> => 规则开着("超时自动转");
/** 计时起点（指定回复时间 / 接手）往后多少分钟发超时提醒；起点落夜里的从 08:30 起算往后这么多分钟（= 09:30）；起算 + 1 小时落夜里的直接 08:30 提醒（E-978 更正） */
export const 超时提醒分钟 = 60;
/** 超时提醒实际发出后再过多少分钟自动转（顺延到 08:30 提醒的 = 09:00 转，5B） */
export const 超时转出分钟 = 30;
/** 起链最多往回看几天的超时基准（上线、停机很久时老数据不一口气全转）：填了指定回复时间的（按时） */
export const 起链往回看天 = 3;
/** 没填指定回复时间、按分配时刻起算的（11-20 用户定）：分配时刻在这几天里的才起链，更早的由超时回收 / 三态兜底 */
export const 分配起链往回看天 = 7;
/**
 * 建的人建档那一刻随手记的沟通（分配后沟通过的 不算它）：建的人记的、和项目建档相差不到这几秒。
 * 销售自建时那条是负责人本人记的，负责人跟过的 照样算上、链停下（见文件头「有效沟通」）
 */
export const 建档随手记秒 = 60;
/** 给原负责人的那句（客户原话） */
export const 收回话 = "超时未跟进已自动收回并分配给其他成员";
/**
 * 项目留痕、分配通知里的原因。留痕那行（操作人 系统）不重置项目超时回收日（客户 11-19 第 14 题 B）：
 * 回收起点靠这几个字认出它（timeout.ts 是超时自动转痕），改字要一起改那边
 */
export const 超时转理由 = 超时自动转理由;
/** 通知种类（铃铛里的来源） */
export const 超时通知种类 = "超时未跟进";

/** 生效时刻存在这一行（Setting，值是 ISO 时刻，见文件头「生效范围」） */
export const 超时转生效key = "enterprise.reply_overdue.since";
/**
 * 生效时刻：只对超时基准不早于它的计时。读不出来的一律当现在（还没生效，以前的都不算）。
 * 写 = 开着时扫的那一遍：库里没有这一行（从没记过）才记成现在（第一遍扫 = 上线时刻）；
 * 有这一行但值坏了（解析不出时刻）不覆盖（不然一行写坏的将来时刻会被悄悄改成现在、提前生效），只记日志，这一遍按现在算。
 * 不写（盘点、首页待办）只读
 */
export async function 超时转生效时刻(现在: Date, 写 = false): Promise<Date> {
  const v = await getSetting<unknown>(超时转生效key);
  const t = typeof v === "string" ? new Date(v) : null;
  if (t && !Number.isNaN(t.getTime())) return t;
  if (写) {
    const 有行 = await prisma.setting.findUnique({ where: { key: 超时转生效key }, select: { value: true } });
    if (!有行) await setSetting(超时转生效key, 现在.toISOString());
    else if (记过坏生效值 !== 有行.value) {
      记过坏生效值 = 有行.value;
      console.warn(`[超时自动转] 生效时刻 ${超时转生效key} 存的值解析不出时刻（${有行.value}），不覆盖，先按现在算；请系统管理员改成 ISO 时刻`);
    }
  }
  return 现在;
}
/** 坏的生效值只记一次日志（钟一分钟一遍） */
let 记过坏生效值: string | null = null;
/** 历史数据起算时刻（Even 11-20「两步走」第二步，见文件头）：Setting 值是 ISO 时刻；没设、存坏了 = 不启用 */
export const 历史起算key = "enterprise.reply_overdue.historyFrom";
/** 一遍最多新起几条历史数据的链 */
export const 历史一批 = 500;
/** 历史起算时刻；没设 / 存坏了 / 还没到 = null */
export async function 历史起算时刻(现在: Date): Promise<Date | null> {
  const v = await getSetting<unknown>(历史起算key);
  const t = typeof v === "string" ? new Date(v) : null;
  return t && !Number.isNaN(t.getTime()) && t.getTime() <= 现在.getTime() ? t : null;
}
/** 设置页「历史数据起算日期」那一行要的（北京时间）：已设的日期、到没到、今天、自动转的生效时刻（没记过 / 存坏了 = null）。只读两个 Setting */
export async function 读历史起算显示(现在: Date = new Date()): Promise<{ 日期: string | null; 已到: boolean; 今天: string; 生效于: string | null }> {
  const 读 = async (key: string): Promise<Date | null> => {
    const v = await getSetting<unknown>(key);
    const t = typeof v === "string" ? new Date(v) : null;
    return t && !Number.isNaN(t.getTime()) ? t : null;
  };
  const [历史, 生效] = await Promise.all([读(历史起算key), 读(超时转生效key)]);
  return { 日期: 历史 ? 北京日(历史) : null, 已到: !!历史 && 历史.getTime() <= 现在.getTime(), 今天: 北京日(现在), 生效于: 生效 ? 北京时刻话(生效) : null };
}
/** 历史数据的计时起点：历史起算时刻，项目比它晚建的按建的那一刻，都不早于生效时刻 */
export const 历史基准 = (历史: Date, 生效: Date, 建于: Date): Date => new Date(Math.max(历史.getTime(), 生效.getTime(), 建于.getTime()));

const 分 = 60_000;
const 天 = 86_400_000;
const 京偏 = 8 * 3_600_000;

/**
 * 北京时间夜里不执行：[起, 止) 点（默认 22:00–08:30，可配）；周末、法定节假日整天不执行（见 不执行）。落在这些时段的一步不顺延着执行，
 * 而是在下一个工作日的 止 点（08:30）从头重新计时（11-22，见文件头规则 1）
 */
// 在夜里 / 在夜里时段 搬到 cn-workday.ts（分配时段 assign-slot.ts 也要用，不能引 reply-overdue）；这里原样再导出，老引用不变
export { 在夜里, 在夜里时段 };

/** E-978 4A：约了回复时间、计时起点 = 约定基准（被指定的那一位）、且这个基准落在夜里的，夜里照常提醒、收回；其余按免打扰走 */
export function 被指定者照常(p: { 按分配: boolean }, since: Date, 基: Date): boolean {
  return !p.按分配 && since.getTime() === 基.getTime() && 在途算(基, () => 每份都在夜里(基));
}

/**
 * 不执行的时段（客户 11-21 方案 B）：北京夜里（22:00–08:30），或这一天不上班（周末、法定节假日整天；调休上班的周六周日照常，cn-workday.ts）
 */
export function 不执行(t: Date, 夜里照常 = false): boolean {
  return (!夜里照常 && 在夜里(t)) || !是工作日(北京日(t));
}

/**
 * 落在不执行时段的顺延到下一个工作日（北京）早上 08:30；能执行的原样。
 * 夜里过了零点、当天上班 = 当天 08:30；22 点以后、或白天落在休息日 = 从第二天起找第一个上班的日子
 */
export const 顺延到可执行 = (始: Date, 夜里照常 = false): Date => 逐份顺延(始, (t) => {
  if (!不执行(t, 夜里照常)) return t;
  const 止 = 读免打扰().止;
  let 日 = 北京日(t);
  const 墙 = new Date(t.getTime() + 京偏);
  if (墙.getUTCHours() + 墙.getUTCMinutes() / 60 >= 止) 日 = 下一天(日);
  while (!是工作日(日)) 日 = 下一天(日);
  return new Date(Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10)) + 止 * 3_600_000 - 京偏);
});

type 两格 = { replyStartAt: Date | null; replyEndAt: Date | null };

/** 超时基准（按时）：结束，没填结束用开始；都没填 = null（没填的按 分配基准） */
export const 超时基准 = (p: 两格): Date | null => p.replyEndAt ?? p.replyStartAt;

/** 分配基准 要看的换人留痕几列（ProjectNodeLog kind transfer / pool-claim） */
export type 换人痕 = { kind: string; userId: string; reason: string | null; fromOwnerId: string | null; toOwnerId: string | null; at: Date };
/** 分配基准 要看的分配记录几列（EntLeadAssign） */
export type 分配行 = { toUserId: string; byUserId: string; createdAt: Date };
/** 分配基准 要看的客户换负责人记录几列（CustomerOwnerLog）：认「跟着客户带过去」的项目 */
export type 客户换人 = { toOwnerId: string | null; at: Date; kind: string; userId: string };

/** 分配入口（assign-actions.ts 分项目给）那行转让留痕原因的开头 */
export const 分配方式痕头 = "分配方式：";
/** 老留痕：项目换人痕和客户换人记录相差不到这几秒、给的是同一个人 = 同一个事务里写的（看那行客户换人是哪种） */
const 随客户秒 = 5;

/**
 * 这一行换人留痕算不算「别人把它分给他」（按分配起算，见文件头）。客户换人们 = 这条项目的客户的换负责人记录
 */
export function 算起算(l: 换人痕, 客户换人们: readonly 客户换人[]): boolean {
  if (!l.toOwnerId || l.userId === l.toOwnerId) return false;
  if (l.kind !== "transfer" && l.kind !== "pool-claim") return false;
  const 因 = l.reason ?? "";
  if ([分配方式痕头, 公海分配痕, 线索公海分配痕, 手动转让痕].some((头) => 因.startsWith(头))) return true;
  // 别的原因都不是分给他：跟着客户转过来、离职交接、随客户转走（carry-tasks.ts）、从回收站恢复、数据脚本……
  if (因 && !因.startsWith(待办痕头)) return false;
  // 只剩待办痕或空。转让：待办痕 = 手动转让（改项目；没碰待办的新留痕记 手动转让痕，上面）；空 = 没带开头的转项目调用（老的离职交接只交项目等），不起算
  if (l.kind === "transfer") return !!因;
  // pool-claim：11-20 以前写的老留痕（那时分线索公海项目、带出公海的都没开头），看同一刻的客户换人
  const 同刻 = 客户换人们.find((c) => c.toOwnerId === l.toOwnerId && Math.abs(c.at.getTime() - l.at.getTime()) <= 随客户秒 * 1000);
  return !同刻 || (同刻.kind === "pool-assign" && 同刻.userId !== l.toOwnerId);
}

/**
 * 分配基准（11-20 用户定，见文件头）：现负责人这条线是哪一刻分出来的（被分配 / 销售自建 / 销售自领）；不算 / 不知道 = null。
 * 按分配的超时基准就是它；按时的也要它不早于生效时刻才计时（11-20 Even「只计之后新分配、销售自己新建、从公海领取的」）。
 *   - 最近一行不是超时自动转的转让留痕（自动分配、指定分配、定时分配到点、手动转让都记这一行）的时刻；轮转那几行跳过，链上第一位的分配时刻不挪
 *   - 那一行不算起算（算起算()：自己拿的、跟着客户带过去的、回收站恢复、数据脚本，见文件头）= null
 *   - 一行转让都没有（市场新建时直接给了销售）= 最早那条分配记录的时刻；超时自动转写的分配记录（操作人 系统）不算，同轮转那几行
 *   - 最近一行换人留痕不是给现负责人的（没留痕就换了人，比如导入改负责人）、不是分来的（自留、自持）= null
 * 两张表的行都是这条项目的、顺序不限
 */
export function 分配基准(
  p: { ownerId: string; creatorId: string; createdAt?: Date }, 痕们: readonly 换人痕[], 分配们: readonly 分配行[], 客户换人们: readonly 客户换人[] = [],
  /** 负责人是销售（业务角色有 sales，用户 11-20「包括」、Even「销售进行新增」）：自己新建的从建的那一刻、自己从公海领的从领的那一刻也起算 */
  自己的也算 = false,
  /** 导入 / 同步建的（EntExternalRef / EntImportRow 记着，P-转-41「导入不起算」）：创建人记成负责人，不是销售自建，不从建档起算 */
  导入的 = false,
): Date | null {
  if (!p.ownerId) return null;
  // 超时自动转写的分配记录（超时转出 操作人 系统）不是「分给他」：链上第一位的分配时刻不随轮转挪，同下面跳过轮转留痕
  分配们 = 分配们.filter((a) => a.byUserId !== 系统.id);
  const 痕 = 痕们.filter((l) => l.kind === "transfer" || l.kind === "pool-claim").sort((a, b) => b.at.getTime() - a.at.getTime());
  const 自领 = (l: 换人痕) => 自己的也算 && l.kind === "pool-claim" && l.userId === p.ownerId && l.toOwnerId === p.ownerId;
  if (!是分来的(p, 分配们.some((a) => a.toUserId === p.ownerId) || 痕们.some((l) => 公海分给他(l, p.ownerId))) && !自己的也算) return null;
  if (痕.length && 痕[0].toOwnerId !== p.ownerId) return null;
  const 那次 = 痕.find((l) => !是超时自动转痕(l));
  if (那次) return 算起算(那次, 客户换人们) || 自领(那次) ? 那次.at : null;
  // 一行换人都没有、负责人就是建的人：销售自己新建的，从建的那一刻（导入 / 同步建的不算）
  if (!痕.length && 自己的也算 && !导入的 && p.ownerId === p.creatorId && p.createdAt) return p.createdAt;
  const 最早 = [...分配们].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())[0];
  if (!最早 || 最早.byUserId === 最早.toUserId || (!痕.length && 最早.toUserId !== p.ownerId)) return null;
  return 最早.createdAt;
}

/**
 * 这个时刻是不是这条项目的某次换人 / 分配、或建档那一刻（按分配起的链，anchorAt 就是其中一行的时刻；销售自建起的链 = 建档那一刻，
 * 轮转出去以后算不出分配基准了，靠这个钉住、不整行重来；指定回复时间只到分钟，对不上）
 */
const 是分配时刻 = (t: Date, 痕们: readonly 换人痕[], 分配们: readonly 分配行[], 建于?: Date): boolean =>
  痕们.some((l) => l.at.getTime() === t.getTime()) || 分配们.some((a) => a.createdAt.getTime() === t.getTime()) || 建于?.getTime() === t.getTime();

/**
 * 起链往回看到哪一刻：天数，再加上紧挨着今天（北京）之前连着不上班的天数（周末、法定节假日，方案 B 11-21）。
 * 周末、长假里钟不执行、链起不来，假后第一个工作日才起：不补这几天，国庆、春节里分来 / 约的会过了往回看的天数、一条都不提醒不转。
 * 平常的工作日（前一天上班）不补，和以前一样
 */
export function 往回看起点(现在: Date, 天数: number): Date {
  let 补 = 0;
  for (let 日 = 前一天(北京日(现在)); 补 < 31 && !是工作日(日); 日 = 前一天(日)) 补++;
  return new Date(现在.getTime() - (天数 + 补) * 天);
}

/** 起链窗口：基准在往回看的天数里（按时 3 天、按分配 7 天；刚过完周末 / 长假的补上那几天，见 往回看起点）、且过了第一步的时间（按分配 30 分钟（E-843）、约了回复时间的照旧 60 分钟，E-848 第三条） */
export function 在起链窗口(基: Date, 按分配: boolean, 现在: Date): boolean {
  const 天数 = 按分配 ? 分配起链往回看天 : 起链往回看天;
  return 基.getTime() >= 往回看起点(现在, 天数).getTime() && 基.getTime() <= 现在.getTime() - (按分配 ? 首条步分钟 : 超时提醒分钟) * 分;
}

/** 建的人建档那一刻随手记的那条（E-843 起三处判定不再排除建档首条，按是否有效判；此函数现已无 src 调用方，留作旧数据核对）：建的人记的、和项目建档相差不到 建档随手记秒 秒 */
export const 建档随手记 = (f: { ownerId: string; createdAt: Date }, p: { creatorId: string; createdAt: Date }): boolean =>
  f.ownerId === p.creatorId && Math.abs(f.createdAt.getTime() - p.createdAt.getTime()) < 建档随手记秒 * 1000;
/**
 * 顺延后重新计时（11-22）：落在不执行时段的时刻 → 下一个工作日 08:30（重新起算的那一刻）；能执行的原样。
 * 和 顺延到可执行 同一个算法，单独起名是为了读的人分得清：这一刻是「重新起算」，不是「顺延着执行」
 */
export const 重新起算于 = (t: Date, 夜里照常 = false): Date => 顺延到可执行(t, 夜里照常);

/**
 * 计时起点 → 超时提醒该发的时刻（11-22 顺延后重新计时）：
 *   - 起点落在不执行时段（夜里、周末、法定节假日分来 / 接手）= 从下一个工作日 08:30 起算
 *   - 起算 + 1 小时落在不执行时段（如 21:30 分来）= 次日（工作日）08:30 直接提醒（E-978 更正），09:00 收回
 *   - 都在工作时段 = 起点 + 1 小时，照旧
 */
export function 超时提醒到期(起点: Date, 夜里照常 = false): Date {
  const 到 = new Date(重新起算于(起点, 夜里照常).getTime() + 超时提醒分钟 * 分);
  return 不执行(到, 夜里照常) ? 重新起算于(到, 夜里照常) : 到; // E-978 更正：夜里顺延的落点 = 次日（工作日）08:30 直接提醒，不再重新起算 +1 小时
}

/**
 * 超时提醒发出以后下一步（11-22 顺延后重新计时）：
 *   - 提醒 + 30 分钟在工作时段 = 到点转（种 转）
 *   - 提醒 + 30 分钟落在不执行时段（如 21:45 提醒、22:15 该转）= 不顺延着转：下一个工作日 08:30（重计于）重新起算，
 *     08:30 再发一次超时提醒（种 再提醒，正文注明顺延后重新计时）；那次提醒发出后照这里再算一遍 = 09:00 转
 */
export type 转出安排 = { 种: "转"; 时: Date } | { 种: "再提醒"; 时: Date; 重计于: Date };
export function 超时转出安排(提醒于: Date, 夜里照常 = false): 转出安排 {
  const 到 = new Date(提醒于.getTime() + 超时转出分钟 * 分);
  if (!不执行(到, 夜里照常)) return { 种: "转", 时: 到 };
  // E-978 5B：夜里该收回的，次日（工作日）免打扰结束那刻（默认 08:30）先提醒一次，再过 30 分钟（09:00）仍没跟进才收回
  const 重计于 = 重新起算于(到, 夜里照常);
  return { 种: "再提醒", 时: 重计于, 重计于 };
}

/**
 * 超时提醒实际发出的时刻 → 预计自动转走的时刻（提醒正文「X 前还没记就转」、首页放弃条倒计时用）：
 * 转出要顺延的 = 顺延那天 08:30 再提醒 + 30 分钟 = 09:00
 */
export function 超时转出到期(提醒于: Date, 夜里照常 = false): Date {
  const 安排 = 超时转出安排(提醒于, 夜里照常);
  return 安排.种 === "转" ? 安排.时 : new Date(安排.时.getTime() + 超时转出分钟 * 分);
}

/**
 * 现在该走哪一步：夜里、周末、法定节假日什么都不做；没发超时提醒 → 到期就提醒；发过 → 到期就转，
 * 转出落在不执行时段的 → 下一个工作日 08:30 再提醒（再提醒），再过 30 分钟才转（见 超时转出安排）
 */
export function 该做(s: { since: Date; overdueAt: Date | null }, 现在: Date, 夜里照常 = false): "提醒" | "再提醒" | "转" | null {
  if (不执行(现在, 夜里照常)) return null;
  if (!s.overdueAt) return 现在.getTime() >= 超时提醒到期(s.since, 夜里照常).getTime() ? "提醒" : null;
  const 安排 = 超时转出安排(s.overdueAt, 夜里照常);
  return 现在.getTime() >= 安排.时.getTime() ? 安排.种 : null;
}

/**
 * E-843 首条有效统一超时（替掉上面 1 小时 + 30 分钟 和 4 个工作小时两套）：拿到线索（自建、自领、分配、转来）后，
 * 第一条有效沟通不再计超时；没记 / 无效 = 起算 30 分钟提醒、60 分钟再提醒、90 分钟收回。每一步 = 上一步实际发出的时刻 + 30 分钟，
 * 落在夜里 / 周末 / 节假日（不执行）的推到下一个工作日 08:30，之后每步接着往后算：21:50 拿到 → 08:30 提醒、09:00 再提醒、09:30 收回。
 * 起点本身在不执行时段 = 从下一个工作日 08:30 起算。库里 overdueAt = 第一次提醒发出时刻，overdue2At = 第二次提醒发出时刻。
 * 上面的 超时提醒到期 / 超时转出安排 / 该做：线索核实超时（lead-verify-timeout.ts）在用；
 * 客户约了回复时间的线索（链项目.按分配 === false，E-848 第三条原话「客户约了回复时间的，照旧从约定时间起算 1 小时，不改」）也走它们：
 * 约定时间 +1 小时提醒、再 +30 分钟收回，没有第二次提醒，起链窗口 60 分钟。30/60/90 只给按分配和自建 / 自领（含历史起算、驳回重计）
 */
export const 首条步分钟 = 30;
/**
 * 1213A-69 首次跟进钟按人算「休息日也计时」：下面首条* 这一组都多一个尾参 休息日照常（默认 false = 和以前一样，休息日整天不执行）。
 * 休息日照常 = 这位负责人开着「周末、节假日也接收」且组织规则「周末白天计时」开着（weekend-clock.ts 他休息日照常 + 下面 首条口径）：
 * 休息日里只有夜里时段（免打扰设定）不计，白天照常；夜里无论开不开都不计。只有首次跟进这条链用，别的钟（约了回复时间、线索验证、
 * 重复咨询验证、待确认移交）仍走 不执行 / 顺延到可执行（休息日整天不执行）。
 */
export function 不执行钟(t: Date, 休息日照常: boolean): boolean {
  if (在夜里(t)) return true;
  if (是工作日(北京日(t))) return false;
  // 休息日：照常的人只看免打扰设的起止（免打扰关着也不变成全天），不照常的整天不执行
  return !休息日照常 || 在夜里时段(t);
}
/** 同 顺延到可执行：落在不执行时段的顺延到下一个能执行日的 止 点（08:30）；休息日照常 = 休息日也是能执行日 */
export const 顺延钟 = (始: Date, 休息日照常: boolean): Date => 逐份顺延(始, (t) => {
  if (!不执行钟(t, 休息日照常)) return t;
  const 止 = 读免打扰().止;
  let 日 = 北京日(t);
  const 墙 = new Date(t.getTime() + 京偏);
  if (墙.getUTCHours() + 墙.getUTCMinutes() / 60 >= 止) 日 = 下一天(日);
  while (!休息日照常 && !是工作日(日)) 日 = 下一天(日);
  return new Date(Date.UTC(+日.slice(0, 4), +日.slice(5, 7) - 1, +日.slice(8, 10)) + 止 * 3_600_000 - 京偏);
});
export const 首条步后 = (前: Date, 休息日照常 = false): Date => {
  const t = new Date(前.getTime() + 首条步分钟 * 分);
  return 不执行钟(t, 休息日照常) ? 顺延钟(t, 休息日照常) : t;
};
export const 首条提醒到期 = (起点: Date, 休息日照常 = false): Date => 首条步后(顺延钟(起点, 休息日照常), 休息日照常);
/** E-978 5B：第二次提醒 + 30 分钟落在不执行时段 = 次日 08:30 先提醒一次，09:00 仍没跟进才收回；不落在 = 照旧 +30 分钟 */
export const 收回落点 = (第二次提醒: Date, 休息日照常 = false): Date => {
  const t = new Date(第二次提醒.getTime() + 首条步分钟 * 分);
  return 不执行钟(t, 休息日照常) ? new Date(顺延钟(t, 休息日照常).getTime() + 首条步分钟 * 分) : t;
};
export const 首条转出到期 = (s: { overdueAt: Date; overdue2At?: Date | null }, 休息日照常 = false): Date => 收回落点(s.overdue2At ?? 首条步后(s.overdueAt, 休息日照常), 休息日照常);
/** 没联系上（T-1815）：那次提醒发在 起，过 30 分钟收回；夜里、休息日按各自那只钟顺 */
export const 顺延后收回于 = (按分配: boolean, 起: Date, 照常: boolean, 休息日照常: boolean): Date => (按分配 ? 收回落点(起, 休息日照常) : 超时转出到期(起, 照常));
export type 首条步 = "提醒" | "再提醒" | "晨提醒" | "转";
export function 首条该做(s: { since: Date; overdueAt: Date | null; overdue2At?: Date | null }, 现在: Date, 休息日照常 = false): 首条步 | null {
  if (不执行钟(现在, 休息日照常)) return null;
  if (!s.overdueAt) return 现在.getTime() >= 首条提醒到期(s.since, 休息日照常).getTime() ? "提醒" : null;
  if (!s.overdue2At) return 现在.getTime() >= 首条步后(s.overdueAt, 休息日照常).getTime() ? "再提醒" : null;
  // 收回那一步落在不执行时段：次日 08:30 先发「晨提醒」（发出后 overdue2At 记成这一刻，之后 +30 分钟 = 09:00 才转）
  if (不执行钟(new Date(s.overdue2At.getTime() + 首条步分钟 * 分), 休息日照常)) return 现在.getTime() >= 首条步后(s.overdue2At, 休息日照常).getTime() ? "晨提醒" : null;
  return 现在.getTime() >= 首条步后(s.overdue2At, 休息日照常).getTime() ? "转" : null;
}

/**
 * 首次跟进链这一位的钟口径（1213A-69）：钟 = 周末钟（weekend-clock.ts；没传 / 总开关关 = 全部照旧），人 = 链上现在的持有人（负责人）。
 *   - 他没开「周末、节假日也接收」（或关了接收）→ 照旧：{ since 原样, 休息日照常 false }
 *   - 他开着：这条链已经发过提醒的（overdueAt / overdue2At 有一个）→ 看最近一步的发出时刻有没有到他的下限（总开关打开时刻、他自己翻开的时刻取晚）：
 *     到了才按休息日照常走；早于下限的（上线前已在走的链）剩下的步照旧按休息日不计走，上线那一刻不会有积压一起收回；
 *   - 还没发过提醒：起点不早于下限 → 照常；起点早于下限，若按旧口径这条的第一次提醒时刻还在下限之后（休息日里分来的、周五夜里分来等到下周一的）
 *     → 起点改成下限（上线后首次进入计时的那一刻，持久记录，不写死日期），否则（按旧口径本来早就该提醒的）起点不动，休息日照常 = 首条提醒到期(起点, true) ≥ 下限（不到下限的按旧口径，打开不提前）。
 * 只是算时刻，不写库：库里仍存原来的 since / overdueAt，所以开关翻回去、或这一位换人，都是下一遍现算。
 */
export function 首条口径(钟: 周末钟 | null | undefined, 人: string, s: { since: Date; overdueAt: Date | null; overdue2At?: Date | null }): { since: Date; 休息日照常: boolean } {
  const 他 = 他休息日照常(钟, 人);
  if (!他) return { since: s.since, 休息日照常: false };
  const 最近 = s.overdue2At ?? s.overdueAt;
  if (最近) return { since: s.since, 休息日照常: 最近.getTime() >= 他.下限.getTime() };
  if (s.since.getTime() >= 他.下限.getTime()) return { since: s.since, 休息日照常: true };
  // 旧到期 = 按旧口径（休息日整天不计）这一条第一次提醒本来在什么时候；新到期 = 从下限起算的第一次提醒。
  // 旧到期不早于新到期（周末里分来、等到下周一才提醒的）才改从下限起算，等于把它提前到下限后 30 分钟；
  // 旧到期还比新到期早的（工作日里打开开关，没提醒过的本来再过几分钟就该提醒）起点不动，不被推迟最多 30 分钟；
  // 起点不动的这一支，休息日照常 = 按「休息日也计」算的首次提醒到期还在下限之后（≥ 下限）才照常：
  // 否则（周六 12:00 分来、周一 08:55 才打开，按照常算周六 12:30 就到期）打开那一刻会当场提醒，比旧口径（周一 09:00）还早，所以这一支按旧口径走
  const 旧到期 = 首条提醒到期(s.since, false);
  const 新到期 = 首条提醒到期(他.下限, true);
  if (旧到期.getTime() >= 新到期.getTime()) return { since: 他.下限, 休息日照常: true };
  return { since: s.since, 休息日照常: 首条提醒到期(s.since, true).getTime() >= 他.下限.getTime() };
}

export { 读试过, 本轮排除 };

/** 规则 3：客户怎么办。客户在公海 / 已归接手人 / 归别人（不是原负责人）= 不动 */
export type 客户去向 = "跟着走" | "留给原负责人" | "不动";
export function 客户怎么办(客户: { salesOwnerId: string; 在公海: boolean }, 原: string, 新: string, 原手上别的进行中: number): 客户去向 {
  if (客户.在公海 || 客户.salesOwnerId === 新 || 客户.salesOwnerId !== 原) return "不动";
  return 原手上别的进行中 > 0 ? "留给原负责人" : "跟着走";
}

/** 项目页那句提示（规则 3 的例外）：客户不归这条项目的负责人时；文字在 time-fields.ts（浏览器也用） */
export { 客户在谁名下话 };

export type 超时转明细 = { 提醒: number; 转出: number; 没转成: number; 停: number };

/**
 * 是不是分出去的（第 1 题 B，见文件头）：负责人不是建的人 = 别人给他的（指定、自动、定时、超时转、转让）；
 * 负责人就是建的人，但有一行把它分给他的分配记录（比如分出去又分回来）也算；别人从线索公海分给他的（pool-claim 留痕、操作人不是他，
 * 管理从公海分配不写分配记录，总控 11-20 定「管理从线索公海分配给销售要起算」）也算。都不是 = 自留 / 个人自持
 */
export const 是分来的 = (p: { ownerId: string; creatorId: string }, 有分给他的记录: boolean): boolean => p.ownerId !== p.creatorId || 有分给他的记录;

/** 别人从公海分给他的那行（pool-claim、到 = 他、操作人不是他） */
const 公海分给他 = (l: { kind: string; userId: string; toOwnerId: string | null }, 他: string): boolean => l.kind === "pool-claim" && l.toOwnerId === 他 && l.userId !== 他;

/** 市场成员（市场管理 / 渠道运营、不兼销售）自己留着的：负责人就是建的人、是市场成员 —— 不计时、不转（只看有没有分回来的记录） */
export const 市场自留 = (org: 组织, p: { ownerId: string; creatorId: string }): boolean => p.ownerId === p.creatorId && 是市场成员of(org, p.ownerId);

/** 负责人是销售（业务角色有 sales，兼着别的角色也算；只认业务角色，assign-line.ts 只留销售 同一道）：自建、自领才计时（11-20 S4） */
export const 是销售 = (org: Pick<组织, "成员">, id: string): boolean => !!id && 只留销售(org, [id]).length > 0;

/**
 * 历史数据起算也不收的自留：市场成员自留的；不是销售（总管理、系统管理员、销售管理、没设业务角色）自己建给自己、不是导入的
 * （自建只对销售计时，Even「销售进行新增」）
 */
const 自留不计 = (org: 组织, p: { ownerId: string; creatorId: string }, 导入的: boolean): boolean =>
  市场自留(org, p) || (p.ownerId === p.creatorId && !导入的 && !是销售(org, p.ownerId));

/**
 * 这几条项目里哪些是导入 / 同步建的（P-转-41「导入不起算」）：商机表建的写了 EntExternalRef（opportunity），线索表带出的只写 EntImportRow
 * （opportunity、create）。每分钟一遍：先查 EntExternalRef，查不到的那几条再查 EntImportRow（两张表都有 [entity, targetId] 索引，迁移 159）
 */
async function 导入建的of(ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const 对照 = new Set((await 分段查(ids, (段) => prisma.entExternalRef.findMany({ where: { entity: "opportunity", targetId: { in: 段 } }, select: { targetId: true } }))).map((r) => r.targetId));
  const 余 = ids.filter((id) => !对照.has(id));
  if (!余.length) return 对照;
  const 导入行 = await 分段查(余, (段) => prisma.entImportRow.findMany({ where: { entity: "opportunity", kind: "create", targetId: { in: 段 } }, select: { targetId: true } }));
  return new Set([...对照, ...导入行.map((r) => r.targetId)]);
}

/** 到点转不转：除了市场成员自留的都转（用户 11-20「包括」）；市场成员自留、但有人分回给他的照旧算分来 */
async function 可转of(org: 组织, p: { id: string; ownerId: string; creatorId: string }): Promise<boolean> {
  if (!市场自留(org, p)) return true;
  return 分来的of(p);
}

/** 同 可转of，用已读好的分配记录 / 换人留痕在内存里判（不查库；结果与 可转of 一致） */
export function 可转内存(org: 组织, p: { id: string; ownerId: string; creatorId: string }, 记录: Pick<换人记录, "痕of" | "分配of">): boolean {
  if (!市场自留(org, p)) return true;
  return 是分来的(p, (记录.分配of.get(p.id) ?? []).some((a) => a.toUserId === p.ownerId) || (记录.痕of.get(p.id) ?? []).some((l) => 公海分给他(l, p.ownerId)));
}

async function 分来的of(p: { id: string; ownerId: string; creatorId: string }): Promise<boolean> {
  if (p.ownerId !== p.creatorId) return true;
  const [分, 公海] = await Promise.all([
    prisma.entLeadAssign.findFirst({ where: { projectId: p.id, toUserId: p.ownerId }, select: { id: true } }),
    prisma.projectNodeLog.findFirst({ where: { projectId: p.id, kind: "pool-claim", toOwnerId: p.ownerId, userId: { not: p.ownerId } }, select: { id: true } }),
  ]);
  return 是分来的(p, !!分 || !!公海);
}

/** 超时提醒里那句（11-20）：只认负责人本人记的，别人（同事、管理、市场）代记不算 */
export const 本人记话 = "需负责人本人记录有效沟通";
/**
 * 紧跟 本人记话 的半句（F-052）：说清什么算有效沟通。「无意义沟通不能保存」开着（默认）说太短的存不进去、占位词能存但不算，关着说字数和占位词。
 * 站内和飞书同一条正文（notify 一份 body），去重键不变
 */
export const 有效沟通标准话 = (拦: boolean): string =>
  拦 ? "（写清沟通内容：太短的存不进去；只写「跟进」「已联系」这类的能存但不算）" : `（写清沟通内容，中文至少 ${有效沟通最少字数} 个字；「跟进」「已联系」这类不算）`;
/** 自留、自持的超时提醒那句（不说会自动收回） */
export const 自留超时话 = "这条是你自己留着跟的，不会自动转走，请尽快联系客户并记一条有效沟通";

const 链上列 = {
  id: true, name: true, ownerId: true, creatorId: true, customerId: true, createdAt: true, replyStartAt: true, replyEndAt: true, importTodo: true,
  replyOverdue: { select: { anchorAt: true, holderId: true, since: true, overdueAt: true, overdue2At: true, tried: true, transfers: true, stoppedAt: true, updatedAt: true } },
} as const;
type 链行 = {
  id: string; name: string; ownerId: string; creatorId: string; customerId: string; createdAt: Date; replyStartAt: Date | null; replyEndAt: Date | null; importTodo?: string | null;
  replyOverdue: { anchorAt: Date; holderId: string; since: Date; overdueAt: Date | null; overdue2At: Date | null; tried: string; transfers: number; stoppedAt: Date | null; updatedAt: Date } | null;
};
/** 链上的一条：算好的超时基准；按分配 = 没填指定回复时间、按分配时刻起算的那种；历史 = 按历史数据起算进的链（基 = 历史基准） */
type 链项目 = 链行 & { 基: Date; 按分配: boolean; 历史?: boolean; 重计?: boolean };


type 换人记录 = { 痕of: Map<string, 换人痕[]>; 分配of: Map<string, 分配行[]>; 客户换人of: Map<string, 客户换人[]>; 重计of?: Map<string, Date> };
/** 一组项目的换人留痕、分配记录（按项目分好），和它们客户的换负责人记录（按客户分好，只要 从 以后的：认跟着客户带过去的那几行） */
async function 换人记录of(们: readonly { id: string; customerId: string; ownerId: string }[], 从: Date): Promise<换人记录> {
  const 痕of = new Map<string, 换人痕[]>(), 分配of = new Map<string, 分配行[]>(), 客户换人of = new Map<string, 客户换人[]>();
  if (!们.length) return { 痕of, 分配of, 客户换人of, 重计of: new Map() };
  const ids = 们.map((p) => p.id);
  const 重计of = await 重计时刻们(prisma, 们); // E-615：驳回 / 作废后重新计时的起点（见 算链基）
  const [痕们, 分配们, 客户们] = await Promise.all([
    分段查(ids, (段) => prisma.projectNodeLog.findMany({
      where: { projectId: { in: 段 }, kind: { in: ["transfer", "pool-claim"] } },
      select: { projectId: true, kind: true, userId: true, reason: true, fromOwnerId: true, toOwnerId: true, at: true },
    })),
    分段查(ids, (段) => prisma.entLeadAssign.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, toUserId: true, byUserId: true, createdAt: true } })),
    分段查([...new Set(们.map((p) => p.customerId))], (段) => prisma.customerOwnerLog.findMany({ where: { customerId: { in: 段 }, at: { gte: 从 } }, select: { customerId: true, toOwnerId: true, at: true, kind: true, userId: true } })),
  ]);
  for (const { projectId, ...l } of 痕们) 痕of.set(projectId, [...(痕of.get(projectId) ?? []), l]);
  for (const { projectId, ...a } of 分配们) if (projectId) 分配of.set(projectId, [...(分配of.get(projectId) ?? []), a]);
  for (const { customerId, ...c } of 客户们) 客户换人of.set(customerId, [...(客户换人of.get(customerId) ?? []), c]);
  return { 痕of, 分配of, 客户换人of, 重计of };
}

/**
 * 该看的项目：在管的范围里，且（链还在走，或超时基准在起链窗口里、还没起链 / 链停了但基准变了 = 新的一次约定或新的一次分配，整条重来）。
 * 没基准的 = 还在走、但现在算不出基准的链（清了指定回复时间、又没有分配基准），或基准早于生效时刻的（见文件头「生效范围」），调用方停掉
 */
/**
 * 导入的历史沟通待补、导入他建的待认领（import-history.ts，E-577）里，哪些不按「历史数据起算」计时：这两类是等人补沟通 / 认领的存量，不是新分来的线索。
 * 只剔历史起算来的那部分（调用方在 算链基 之后判 历史的）：带标项目被别人转让 / 分配、自建自领的照常进链，补上沟通、认领后也按平常算
 */
async function 历史起算不计的(行们: readonly { id: string; importTodo?: string | null }[]): Promise<Set<string>> {
  if (!行们.length) return new Set();
  const 出 = await 历史待补的ids(行们); // 只认负责人本人记的有效沟通撤标；没标的不查库
  for (const x of await 分段查(行们.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...导入待认领条件() }, select: { id: true } }))) 出.add(x.id);
  return 出;
}

async function 链上的(现在: Date, 生效: Date, 历史: Date | null, org: 组织): Promise<{ 们: 链项目[]; 没基准的: string[] }> {
  const 早 = 往回看起点(现在, 起链往回看天);
  const 晚 = new Date(现在.getTime() - 首条步分钟 * 分);
  const 分配早 = 往回看起点(现在, 分配起链往回看天);
  // E-615：待审批放回的线索退出超时计时（不提醒、不转走 / 收回），驳回后从驳回时刻起重新计
  const 待审批们 = await 待审批的项目ids(prisma);
  // 驳回 / 作废后重新计时的：停了的链、没链的也要捞进来（不受起链窗口限制，起点在 算链基 里取晚）
  const 重计们 = await 近期重计的项目ids(prisma, 分配早);
  const 没在走 = { OR: [{ replyOverdue: { is: null } }, { replyOverdue: { is: { stoppedAt: { not: null } } } }] };
  const 基条件 = { phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, customer: { pool: null } } as const;
  const 待审批挂 = new Set(待审批们); // 待审批的在内存里滤，不进 SQL 的 notIn（和 重计们 同句过千会超参数）
  const 主行们 = await prisma.project.findMany({
    where: {
      ...基条件,
      OR: [
        { replyOverdue: { is: { stoppedAt: null } } },
        { AND: [没在走, { replyEndAt: { gte: 早, lte: 晚 } }] },
        { AND: [没在走, { replyEndAt: null, replyStartAt: { gte: 早, lte: 晚 } }] },
        // 按分配：这几天里有过转让 / 公海分配留痕、或这几天里建的（新建时直接给销售只有分配记录）；准的下面按 分配基准 再判。
        // 填了指定回复时间的也收（11-20 审查）：生效后新分配、带着生效前旧回复时间的改按分配（下面），旧回复时间早过了 3 天也得进得来
        {
          AND: [没在走, {
            OR: [{ logs: { some: { kind: { in: ["transfer", "pool-claim"] }, at: { gte: 分配早, lte: 晚 } } } }, { createdAt: { gte: new Date(分配早.getTime() - 分), lte: 晚 } }],
          }],
        },
      ],
    },
    orderBy: { id: "asc" },
    select: 链上列,
  });
  // 重计们 数不定：另按段查（同样的基条件 + 没在走），并进来按 id 去重排序，和原来 OR 一句里的结果一样
  const 重计行们 = await 分段查(重计们, (段) => prisma.project.findMany({ where: { ...基条件, AND: [没在走, { id: { in: 段 } }] }, orderBy: { id: "asc" }, select: 链上列 }));
  const 行们: 链行[] = [...new Map([...主行们, ...重计行们].map((p) => [p.id, p])).values()].filter((p) => !待审批挂.has(p.id)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  // 历史数据起算（见文件头）：有负责人、不在公海、不在待分配、不是市场成员自留的（分来的、自建的、领取的、导入的都收）、
  // 还没有链的（或链停了、基准早于历史起算）线索，一遍最多 历史一批 条，
  // 按项目 id 接着上一遍往后取、取完从头再来（还没到点的、不够格的不会一直占着名额）
  if (历史) {
    const 有了 = new Set(行们.map((p) => p.id));
    const ids = await 历史候选(历史基准(历史, 生效, new Date(0)));
    const 待审批集 = new Set(待审批们);
    const 新的 = ids.filter((id) => !有了.has(id) && !待审批集.has(id)); // E-615：待审批的不经历史路进链
    if (新的.length) 行们.push(...(await 分段查(新的, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, orderBy: { id: "asc" }, select: 链上列 }))));
  }
  const 不计 = await 历史起算不计的(行们);
  // 按时、按分配都要分配基准（按时的也只计生效以后新分配 / 自建 / 自领的，11-20），一起读
  const { 痕of, 分配of, 客户换人of, 重计of } = await 换人记录of(行们, new Date(分配早.getTime() - 天));
  const 导入 = await 导入建的of(行们.filter((p) => !!p.ownerId && p.ownerId === p.creatorId).map((p) => p.id));
  const 们: 链项目[] = [], 没基准的: string[] = [];
  for (const p of 行们) {
    const 行 = p.replyOverdue;
    const 在走 = !!行 && !行.stoppedAt;
    const { 基, 按分配, 历史的, 重计的 } = 算链基(p, { 痕of, 分配of, 客户换人of, 重计of }, 导入.has(p.id), org, 生效, 历史);
    // 导入待补 / 待认领的只不按历史起算计时（E-577）；分配、自建照常。历史起算来的：还在走的停掉
    if (历史的 && 不计.has(p.id)) {
      if (在走) 没基准的.push(p.id);
      continue;
    }
    // 生效时刻以前的分配 / 约定不计时（11-20 事故）：还在走的停掉
    if (!基 || 基.getTime() < 生效.getTime()) {
      if (在走) 没基准的.push(p.id);
      continue;
    }
    // 停了的链：基准没变的不再看；没在走的都得在起链窗口里（历史的不看窗口）
    if (!在走 && ((行 && 行.anchorAt.getTime() === 基.getTime()) || (!历史的 && !重计的 && !在起链窗口(基, 按分配, 现在)))) continue;
    们.push({ ...p, 基, 按分配, ...(历史的 && !重计的 ? { 历史: true } : {}), ...(重计的 ? { 重计: true } : {}) });
  }
  return { 们, 没基准的 };
}

/**
 * 一条项目的超时基准（链上的 每条都这样算，首页「离超时还剩多久」超时时限们 同一份）：
 * 按时 = 指定回复时间；没填 / 生效前的旧时间 = 按分配（分配基准）；算不出、早于生效时刻的按历史起算（开了的话）。
 * 基 = null = 不计时。调用方再判「早于生效时刻」「停了的链基准没变」「起链窗口」
 */
function 算链基(p: 链行, 记录: 换人记录, 导入的: boolean, org: 组织, 生效: Date, 历史: Date | null): { 基: Date | null; 按分配: boolean; 历史的: boolean; 重计的: boolean } {
  const 行 = p.replyOverdue;
  const 在走 = !!行 && !行.stoppedAt;
  const 痕 = 记录.痕of.get(p.id) ?? [], 分 = 记录.分配of.get(p.id) ?? [];
  const 分起 = 分配基准(p, 痕, 分, 记录.客户换人of.get(p.customerId) ?? [], 是销售(org, p.ownerId), 导入的);
  let 基 = 超时基准(p);
  let 按分配 = !基;
  if (!基) {
    // 还在走、按分配起的链：基准钉在起链那一刻（分配、换人、销售自建的建档那一刻），中途手动换人、轮转不重来（走一步 按新负责人接手那刻接着算）
    基 = 行 && 在走 && 是分配时刻(行.anchorAt, 痕, 分, p.createdAt) ? 行.anchorAt : 分起;
  } else if (基.getTime() < 生效.getTime() && 分起 && 分起.getTime() >= 生效.getTime()) {
    // 生效后新分配、带着生效前的旧指定回复时间（分配时不清回复时间，11-20 审查）：旧时间不算，改按分配走（基准 = 分配基准，钉法同上）。
    // 只在旧回复时间早于生效时刻时改：生效以后约的回复时间照旧按时（分配晚于它的从接手那刻算，「往回看 7 天」那条用例）
    基 = 行 && 在走 && 是分配时刻(行.anchorAt, 痕, 分, p.createdAt) ? 行.anchorAt : 分起;
    按分配 = true;
  } else if (在走 ? !!分起 && 分起.getTime() < 生效.getTime() : !分起 || 分起.getTime() < 生效.getTime()) {
    // 按时（填了指定回复时间）也只计生效以后被分配 / 销售自建 / 销售自领的（11-20 Even 两步走第一步）：分配基准算不出或早于生效时刻 = 不计时。
    // 还在走的链只在算得出、且早于生效时刻时停（轮转、中途换人以后算不出 = 照走，同按分配钉住基准）
    基 = null;
  }
  // 历史数据起算（见文件头）：基准算不出、或早于生效时刻的线索，按历史基准、按分配那一套走；不受起链窗口限制
  const 历史的 = !!历史 && (!基 || 基.getTime() < 生效.getTime()) && !!p.ownerId && !自留不计(org, p, 导入的);
  if (历史的) {
    基 = 历史基准(历史!, 生效, p.createdAt);
    按分配 = true;
  }
  // E-615：放回公海被驳回 / 作废（线索留在他名下）的，从驳回那一刻重新计时：和原基准取晚的，按分配那一套走（1 小时提醒、30 分钟转），
  // 不受起链窗口、历史起算限制；绝不改 replyStartAt / replyEndAt。没有负责人 / 市场自留不计时的不重起
  const 重计 = 记录.重计of?.get(p.id);
  const 重计的 = !!重计 && !!p.ownerId && !自留不计(org, p, 导入的) && (!基 || 基.getTime() < 重计.getTime());
  if (重计的) {
    基 = 重计!;
    按分配 = true;
  }
  return { 基, 按分配, 历史的, 重计的 };
}

/** 首页「离超时还剩多久」：超时 = 到这一刻还没记有效沟通就发超时提醒；转走 = 已发超时提醒，到这一刻自动转走 */
/** 截止 = null：这位现在在停表中（关了接收 / 请假 / 暂停），走不满、没有截止时刻，只显示「停表中」（T-0423 审后①） */
export type 超时时限 = { 种: "超时" | "转走"; 截止: Date | null };

/**
 * 这几条（同一位负责人手上的线索）离超时还剩多久（主动放弃首页置顶条用，lead-giveup.ts 我能放弃的，11-21）。只读，查询次数和条数无关。
 *   - 超时转关着 = 空
 *   - 链在走、持有人是现负责人：没发超时提醒 = 计时起点 + 1 小时；发过 = 提醒时刻 + 30 分钟（落在夜里、周末、法定节假日的，
 *     下一个工作日 08:30 提醒、09:00 转走（E-978 5B），见 超时提醒到期 / 超时转出到期）
 *   - 还没起链（钟一分钟扫一遍，到点才写链）/ 链停了基准变了：基准同 链上的（算链基），早于生效时刻 = 不计时；
 *     计时起点 = 基准和 接手于（这位负责人接手那一刻）取晚的（同 走一步 新起链）
 *   - 链在走、持有人换了（手动换人还没扫到）：从 接手于 起算
 */
export async function 超时时限们(们: readonly { id: string; 接手于: Date }[], 现在: Date = new Date(), 收回于们?: Map<string, { 原: Date; 加: Date }>): Promise<Map<string, 超时时限>> {
  // 收回于们（T-1815，保存「没联系上」用）：这条链原本几时收回（原）、多给半小时后几时收回（加）
  const 结果 = new Map<string, 超时时限>();
  if (!们.length || !有规矩("跟进") || !(await 超时自动转开着())) return 结果;
  await 刷新公司自定日();
  const 接手of = new Map(们.map((x) => [x.id, x.接手于]));
  const 待审批集 = new Set(await 待审批的项目ids(prisma)); // E-615：待审批放回的线索退出超时计时，首页也不倒计
  const 行们: 链行[] = (await 分段查(们.map((x) => x.id), (段) => prisma.project.findMany({ where: { id: { in: 段 } }, select: 链上列 }))).filter((p) => !待审批集.has(p.id));
  const 不计 = await 历史起算不计的(行们);
  const [生效, 历史, org, 记录, 导入, 钟] = await Promise.all([
    超时转生效时刻(现在), 历史起算时刻(现在), 读组织于(prisma), 换人记录of(行们, 往回看起点(现在, 分配起链往回看天 + 1)),
    导入建的of(行们.filter((p) => !!p.ownerId && p.ownerId === p.creatorId).map((p) => p.id)),
    读周末钟(现在),
  ]);
  // 按人停表（T-0423）：总开关开着、前一步不早于打开时刻的，倒计时按引擎估算（只读，不记档位）；没接管 / 走不满 = 用下面原来的算法
  const 停起 = await (await import("./stop-clock-settings")).读停表接管(现在, true);
  // 返回：Date = 引擎估的时刻；"停" = 接管了、这位在停表中（走不满，不给时刻）；null = 没接管 / 这一步照旧算法（用下面原来的算法）
  const 停估 = async (人: string, s: { 按分配: boolean; since: Date; overdueAt: Date | null; overdue2At: Date | null; 夜里照常: boolean }, 种: "超时" | "转走"): Promise<Date | "停" | null> => {
    if (!停起) return null;
    const r = await (await import("./stop-clock-settings")).停表该做(人, s, 现在, 停起, true);
    if (!r) return null;
    return (种 === "超时" ? r.到点 : r.收回) ?? "停";
  };
  const 择 = (估: Date | "停" | null, 旧: () => Date): Date | null => (估 === "停" ? null : (估 ?? 旧()));
  // 转满次数一次取回（≤400 一段，免得循环里逐条 count）
  const 转次数们 = new Map<string, number>();
  const 顺延们 = await 规则开着("没联系上顺延") ? await 有效顺延们(行们, 现在) : new Map<string, 顺延行>();
  const 带转出ids = 收回于们 ? 行们.map((p) => p.id) : 行们.filter((p) => p.replyOverdue && !p.replyOverdue.stoppedAt && p.replyOverdue.holderId === p.ownerId && p.replyOverdue.overdueAt).map((p) => p.id).concat([...顺延们.keys()]);
  for (let i = 0; i < 带转出ids.length; i += 400) {
    const 段 = await prisma.projectNodeLog.groupBy({
      by: ["projectId"],
      where: { projectId: { in: 带转出ids.slice(i, i + 400) }, kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } },
      _count: true,
    });
    for (const g of 段) 转次数们.set(g.projectId, g._count);
  }
  for (const p of 行们) {
    const 行 = p.replyOverdue;
    const 接手 = 接手of.get(p.id) ?? 现在;
    // E-615：驳回后重新计时：在走的链基准和重计起点对不上 = 下一遍扫会整行重来，这里同口径按新起点算（同 链上的）
    const 新 = 算链基(p, 记录, 导入.has(p.id), org, 生效, 历史);
    const 重来 = !!行 && !行.stoppedAt && (新.重计的 || 顺延们.has(p.id)) && !!新.基 && 行.anchorAt.getTime() !== 新.基.getTime(); // 顺延着的改了指定回复时间，下一遍扫之前就按新时间
    const 原起 = 行 && !重来 && 行.holderId === p.ownerId ? 行.since : new Date(Math.max(新.基?.getTime() ?? 0, 接手.getTime())), 约 = 还算顺延(顺延们.get(p.id), 原起);
    /** 没联系上（T-1815）：带出收回时刻；顺延有效的倒计时指向多给半小时后的收回（转满次数的不会转走，照原样） */
    const 收尾 = async (常: 超时时限, 起: Date, 提醒于: Date | null, 二提醒于: Date | null): Promise<超时时限> => {
      const 照常 = 被指定者照常({ 按分配: 新.按分配 }, 起, 行 && !行.stoppedAt && !重来 ? 行.anchorAt : 新.基!);
      const k = 在途算(起, () => 新.按分配 ? 首条口径(钟, p.ownerId, { since: 起, overdueAt: 提醒于, overdue2At: 二提醒于 }) : { since: 起, 休息日照常: false });
      const 加后 = (t: Date) => 在途算(起, () => 顺延后收回于(新.按分配, t, 照常, k.休息日照常));
      if (收回于们 && (转次数们.get(p.id) ?? 0) < 自动转上限 && (await 可转of(org, p))) { // 不会再收回的（转满、自留）不带，保存时就不多给
        const 估 = await 停估(p.ownerId, { 按分配: 新.按分配, since: 起, overdueAt: 提醒于, overdue2At: 二提醒于, 夜里照常: 照常 }, "转走");
        const 原 = 估 instanceof Date ? 估 : 在途算(起, () => 新.按分配 ? 首条转出到期({ overdueAt: 提醒于 ?? 首条提醒到期(k.since, k.休息日照常), overdue2At: 二提醒于 }, k.休息日照常) : 超时转出到期(提醒于 ?? 超时提醒到期(起, 照常), 照常));
        收回于们.set(p.id, { 原, 加: 加后(原) });
      }
      if (!约 || (转次数们.get(p.id) ?? 0) >= 自动转上限) return 常;
      return { 种: "转走", 截止: 常.截止 && 加后(约.remindedAt ?? 约.callbackAt) };
    };
    if (行 && !行.stoppedAt && !重来) {
      // 约了回复时间的（按分配 = false）照旧 1 小时 + 30 分钟，别的 30/60/90（E-848）
      const 照常 = 被指定者照常({ 按分配: 新.按分配 }, 行.since, 行.anchorAt); // E-978 4A：夜里约定的那一位夜里照常
      // 1213A-69：首次跟进链按负责人自己的休息日设置算（和 走一步 同一个 首条口径）；约了回复时间的不动
      const 口 = (起: Date, 提醒于: Date | null, 二提醒于: Date | null) => 在途算(起, () => 新.按分配 ? 首条口径(钟, p.ownerId, { since: 起, overdueAt: 提醒于, overdue2At: 二提醒于 }) : { since: 起, 休息日照常: false });
      const 提到 = (起: Date) => 在途算(起, () => { const k = 口(起, null, null); return 新.按分配 ? 首条提醒到期(k.since, k.休息日照常) : 超时提醒到期(起, 照常); });
      if (行.holderId !== p.ownerId) { 结果.set(p.id, await 收尾({ 种: "超时", 截止: 择(await 停估(p.ownerId, { 按分配: 新.按分配, since: 接手, overdueAt: null, overdue2At: null, 夜里照常: 照常 }, "超时"), () => 提到(接手)) }, 接手, null, null)); continue; }
      // 转满 3 次的不会再转走：不显示「转走」倒计时（P-转-48）
      if (行.overdueAt && (转次数们.get(p.id) ?? 0) >= 自动转上限) { 结果.set(p.id, { 种: "超时", 截止: 择(await 停估(p.ownerId, { 按分配: 新.按分配, since: 行.since, overdueAt: null, overdue2At: null, 夜里照常: 照常 }, "超时"), () => 提到(行.since)) }); continue; }
      const 停态 = { 按分配: 新.按分配, since: 行.since, overdueAt: 行.overdueAt, overdue2At: 行.overdue2At, 夜里照常: 照常 };
      结果.set(p.id, await 收尾(行.overdueAt ? { 种: "转走", 截止: 择(await 停估(p.ownerId, 停态, "转走"), () => 在途算(行.since, () => 新.按分配 ? 首条转出到期({ overdueAt: 行.overdueAt!, overdue2At: 行.overdue2At }, 口(行.since, 行.overdueAt, 行.overdue2At).休息日照常) : 超时转出到期(行.overdueAt!, 照常))) } : { 种: "超时", 截止: 择(await 停估(p.ownerId, 停态, "超时"), () => 提到(行.since)) }, 行.since, 行.overdueAt, 行.overdue2At));
      continue;
    }
    const { 基, 历史的 } = 新;
    if (历史的 && 不计.has(p.id)) continue; // 导入待补 / 待认领不按历史起算计时
    if (!基 || 基.getTime() < 生效.getTime()) continue;
    if (行 && 行.stoppedAt && 行.anchorAt.getTime() === 基.getTime()) continue; // 停了的链、基准没变：不再计时
    const 起 = new Date(Math.max(基.getTime(), 接手.getTime()));
    const 口起 = 新.按分配 ? 在途算(起, () => 首条口径(钟, p.ownerId, { since: 起, overdueAt: null })) : null;
    const 新起截止 = await 停估(p.ownerId, { 按分配: 新.按分配, since: 起, overdueAt: null, overdue2At: null, 夜里照常: 被指定者照常({ 按分配: 新.按分配 }, 起, 基) }, "超时");
    结果.set(p.id, await 收尾({ 种: "超时", 截止: 择(新起截止, () => 在途算(起, () => 口起 ? 首条提醒到期(口起.since, 口起.休息日照常) : 超时提醒到期(起))) }, 起, null, null));
  }
  return 结果;
}

/** 历史候选接着往后取的位置（进程里记着；多进程只一个进程跑钟） */
let 历史游标 = "";
/**
 * 历史数据起算的候选（裸 SQL，两列比较 Prisma 写不出）：线索阶段、没结局、不在公海（项目和客户）、不在待分配、没删、
 * 有负责人、还没有链或链停了且基准早于 早于（历史起算）；市场成员自留的在 链上的 里排掉。按 id 接着游标取 历史一批 条，取不满下一遍从头
 */
/** 历史候选的 SQL（进计时用 带 LIMIT 的 取，设置页预估用同一份条件：线索阶段、没结局、不在公海、不在待分配、没删、有负责人、还没有链或链停了且基准早于 早于） */
const 历史候选SQL = (限: boolean) => `SELECT p.id FROM "Project" p LEFT JOIN "EntReplyOverdue" r ON r."projectId" = p.id
     WHERE ${限 ? "p.id > ? AND " : ""}p."phase" = '线索' AND p."result" IS NULL AND p."pooledAt" IS NULL AND p."awaitAssignAt" IS NULL AND p."deletedAt" IS NULL
       AND p."ownerId" <> ''
       AND NOT EXISTS (SELECT 1 FROM "CustomerPool" cp WHERE cp."customerId" = p."customerId")
       AND (r."projectId" IS NULL OR (r."stoppedAt" IS NOT NULL AND r."anchorAt" < ?))
     ORDER BY p.id LIMIT ?`;
async function 历史候选(早于: Date): Promise<string[]> {
  const 取 = (从: string) => prisma.$queryRawUnsafe<{ id: string }[]>(历史候选SQL(true), 从, 早于.getTime(), 历史一批);
  let 行 = await 取(历史游标);
  if (!行.length && 历史游标) 行 = await 取("");
  历史游标 = 行.length < 历史一批 ? "" : 行[行.length - 1].id;
  return 行.map((r) => r.id);
}

/** 设置页预估：候选最多看这么多条、最多算这么久（毫秒），超了就不给数（确认框写「条数这会儿算不出来」） */
export const 历史预估最多条 = 20_000;
export const 历史预估最多毫秒 = 4_000;
/**
 * 设置页「历史数据起算日期」保存前的预估：按当前数据、把起算时刻设成 起，会进计时的线索条数（只读，不写库、不动 历史游标）。
 * 和真起链同一套判定：同一份候选条件（历史候选SQL）、同一个 算链基（只数 历史的）、扣掉负责人跟过的（负责人本人在这位客户上记过有效沟通）。
 * 候选太多或算得太慢 = null（不给数）。算的是「一遍扫完」的总数，真起链一遍最多 历史一批 条、分几遍起
 */
export async function 历史进计时预估(起: Date, 现在: Date = new Date(), 限: { 条?: number; 毫秒?: number } = {}): Promise<number | null> {
  const 最多条 = 限.条 ?? 历史预估最多条, 最多毫秒 = 限.毫秒 ?? 历史预估最多毫秒;
  const 开始 = Date.now();
  const 生效 = await 超时转生效时刻(现在);
  const 候选 = await prisma.$queryRawUnsafe<{ id: string }[]>(历史候选SQL(false), 历史基准(起, 生效, new Date(0)).getTime(), 最多条 + 1);
  if (候选.length > 最多条) return null;
  const org = await 读组织于(prisma);
  const 分配早 = 往回看起点(现在, 分配起链往回看天);
  let 数 = 0;
  for (let i = 0; i < 候选.length; i += 历史一批) {
    if (Date.now() - 开始 > 最多毫秒) return null;
    const ids = 候选.slice(i, i + 历史一批).map((r) => r.id);
    const 行们: 链行[] = await prisma.project.findMany({ where: { id: { in: ids } }, orderBy: { id: "asc" }, select: 链上列 });
    const { 痕of, 分配of, 客户换人of } = await 换人记录of(行们, new Date(分配早.getTime() - 天));
    const 导入 = await 导入建的of(行们.filter((p) => !!p.ownerId && p.ownerId === p.creatorId).map((p) => p.id));
    const 进的 = 行们.filter((p) => 算链基(p, { 痕of, 分配of, 客户换人of }, 导入.has(p.id), org, 生效, 起).历史的);
    const 跟过 = await 负责人跟过的(进的);
    数 += 进的.filter((p) => !跟过.has(p.id)).length;
  }
  return 数;
}

/**
 * 出了管的范围（进公海、有结局、转了商机、客户进公海、进回收站）的链就此停下：以后领回来、恢复了也不接着转，
 * 不然公海里放了几天的线索一被领走就 1.5 小时后又转走。清了指定回复时间的不在这里停：改按分配（11-20），
 * 算不出分配基准的才停（链上的 没基准的）
 */
async function 停掉出圈的(现在: Date): Promise<void> {
  await prisma.entReplyOverdue.updateMany({
    where: {
      stoppedAt: null,
      project: { OR: [{ pooledAt: { not: null } }, { result: { not: null } }, { phase: { not: "线索" } }, { customer: { pool: { isNot: null } } }] },
    },
    data: { stoppedAt: 现在 },
  });
  await 看已删(() => prisma.entReplyOverdue.updateMany({ where: { stoppedAt: null, project: { deletedAt: { not: null } } }, data: { stoppedAt: 现在 } }));
  await 作废出圈的顺延(现在);
}

/** 这位负责人什么时候接手的：最近一行把项目转给他的留痕；没有 = null */
export async function 接手时刻(projectId: string, ownerId: string): Promise<Date | null> {
  const r = await prisma.projectNodeLog.findFirst({
    where: { projectId, kind: { in: ["transfer", "pool-claim"] }, toOwnerId: ownerId },
    orderBy: { at: "desc" },
    select: { at: true },
  });
  return r?.at ?? null;
}

/** 链写回去：一个项目一行 */
async function 记链(projectId: string, data: { anchorAt: Date; holderId: string; since: Date; overdueAt: Date | null; overdue2At?: Date | null; tried?: string[]; transfers?: number; stoppedAt?: Date | null }) {
  const { tried, ...别的 } = data;
  // overdueAt 清空 = 这一位重新计时，第二次提醒的记号一起清
  const 行 = { ...别的, ...(data.overdueAt === null ? { overdue2At: null } : {}), ...(tried ? { tried: JSON.stringify(tried) } : {}) };
  await prisma.entReplyOverdue.upsert({ where: { projectId }, create: { projectId, ...行 }, update: 行 });
}

/**
 * 链写回去，但只在库里这一行的持有人还是 持有人 时才改（没有这一行就建）。扫描读完链到写回之间，负责人点了「主动放弃」
 * （lead-giveup.ts 已经把链改成接手人）时，拿着旧持有人写不进去，不把接手人的计时覆盖掉。回写没写上
 */
export async function 改链若持有人是(
  projectId: string, 持有人: string,
  data: { anchorAt: Date; holderId: string; since: Date; overdueAt: Date | null; overdue2At?: Date | null; tried?: string[]; transfers?: number; stoppedAt?: Date | null; updatedAt?: Date },
): Promise<boolean> {
  const { tried, ...别的 } = data;
  const 行 = { ...别的, ...(data.overdueAt === null ? { overdue2At: null } : {}), ...(tried ? { tried: JSON.stringify(tried) } : {}) };
  if ((await prisma.entReplyOverdue.updateMany({ where: { projectId, holderId: 持有人 }, data: 行 })).count === 1) return true;
  if (await prisma.entReplyOverdue.findUnique({ where: { projectId }, select: { projectId: true } })) return false;
  try {
    await prisma.entReplyOverdue.create({ data: { projectId, ...行 } });
    return true;
  } catch {
    return false; // 同一刻别人建了这一行
  }
}

/** 这条线索上主动放弃过的人（lead-giveup.ts，EntLeadGiveUp）：超时转、再放弃挑人时都不给回他们（开新一轮也不给） */
export async function 放弃过的人(projectId: string): Promise<string[]> {
  return [...new Set((await prisma.entLeadGiveUp.findMany({ where: { projectId }, select: { userId: true } })).map((r) => r.userId))];
}

/**
 * 这条线索上手动转出过的人（E-710 客户 12-02「1 排除」）：转让留痕（kind transfer）里转出方 = 操作人本人
 * （自己改负责人 / 转让 / 指定分配出去）。超时自动转、主动放弃转出的操作人是系统，不算。超时转挑人不给回他们（开新一轮也不给）
 */
export async function 手动转出过的人(projectId: string): Promise<string[]> {
  const 行 = await prisma.projectNodeLog.findMany({ where: { projectId, kind: "transfer", fromOwnerId: { not: null } }, select: { userId: true, fromOwnerId: true, reason: true } });
  // 回收站恢复跟客户现负责人写的转让痕（soft-delete.ts）是系统跟着换人，不是本人手动转出
  return [...new Set(行.filter((r) => r.fromOwnerId && r.userId === r.fromOwnerId && !/^(从回收站恢复|撤回合并)/.test(r.reason ?? "")).map((r) => r.fromOwnerId as string))];
}

/**
 * 这条线索现在的负责人会不会按超时转计时（主动放弃转出后，接手人通知里要不要写「1 小时内记有效沟通」用）：
 * 开关开着、分配基准（同 链上的：超时转、放弃转那几行跳过）算得出、且不早于生效时刻。只读、看全部
 */
export async function 会按超时计时(projectId: string, 现在: Date = new Date()): Promise<boolean> {
  if (!有规矩("跟进") || !(await 超时自动转开着())) return false;
  await 刷新公司自定日();
  return 看全部(async () => {
    const p = await prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ownerId: true, creatorId: true, customerId: true, createdAt: true } });
    if (!p) return false;
    const [org, 记录, 导入, 生效] = await Promise.all([
      读组织于(prisma), 换人记录of([p], new Date(0)), 导入建的of(p.ownerId === p.creatorId ? [p.id] : []), 超时转生效时刻(现在),
    ]);
    const 基 = 分配基准(p, 记录.痕of.get(p.id) ?? [], 记录.分配of.get(p.id) ?? [], 记录.客户换人of.get(p.customerId) ?? [], 是销售(org, p.ownerId), 导入.has(p.id));
    return !!基 && 基.getTime() >= 生效.getTime();
  });
}

/**
 * 建档 / 领取成功后那句「请在 X 前记录一条有效沟通」（E-577：立刻提示、写具体钟点；跨 22:00、周末、节假日的写顺延后的钟点）。
 * 只给「会起首条有效 30 / 60 / 90 链」的项目：开关开着、线索阶段在负责人手上、基准是销售自建 / 自领、没填指定回复时间、
 * 基准不早于生效时刻、负责人在这位客户上还没记过有效沟通。被分配的、指定了回复时间、导入、非销售（市场自留）、
 * 公海 / 待分配里的都不出。X = 这条链的转走时刻，和超时提醒正文、首页截止话同一个函数（截止钟点话(超时转出到期(…))）。
 * 计算在服务端，浏览器只显示。只读，从不抛（出错当没有）
 */
export async function 起链截止(projectId: string, 现在: Date = new Date()): Promise<Date | null> {
  return (await 起链截止们([projectId], 现在)).get(projectId) ?? null;
}

/** 起链截止 的整批版：项目、组织、换人记录、导入、跟过的各查一次，内存里逐条算。只读，从不抛（出错当没有）。
 * 按人停表接管的按引擎算（和扫描同一个 停表该做）；负责人在停表中（关了接收）走不满的没有时刻，不进结果，要知道是哪几条就传 停着 收 */
export async function 起链截止们(projectIds: readonly string[], 现在: Date = new Date(), 停着?: Set<string>): Promise<Map<string, Date>> {
  const 结果 = new Map<string, Date>();
  const ids = [...new Set(projectIds)];
  if (!ids.length) return 结果;
  try {
    if (!有规矩("跟进") || !(await 超时自动转开着())) return 结果;
    await 看全部(async () => {
      const 行们全 = (await 分段查(ids, (段) => prisma.project.findMany({
        where: { id: { in: 段 } },
        select: { ...链上列, phase: true, result: true, pooledAt: true, awaitAssignAt: true, customer: { select: { pool: { select: { customerId: true } } } } },
      }))).filter((p) => p.phase === "线索" && !p.result && !p.pooledAt && !p.awaitAssignAt && !p.customer.pool && !!p.ownerId);
      const 挂 = new Set(await 待审批的项目ids(prisma)); // E-615：待审批放回的线索不起链
      const 行们 = 行们全.filter((p) => !挂.has(p.id));
      if (!行们.length) return;
      const [org, 记录, 导入, 生效, 钟] = await Promise.all([
        读组织于(prisma), 换人记录of(行们, new Date(0)), 导入建的of(行们.filter((p) => p.ownerId === p.creatorId).map((p) => p.id)), 超时转生效时刻(现在), 读周末钟(现在),
      ]);
      const 候选 = 行们.filter((p) => {
        const { 基, 按分配, 历史的 } = 算链基(p, 记录, 导入.has(p.id), org, 生效, null);
        // E-843：自建、自领、分配、转来的都一样走 30/60/90，起链前那句截止提示不再只给自建自领；太老的（过了往回看天数）不会起链，不提示。刚建 / 刚领的还没到 30 分钟，不能套 在起链窗口（它要求已过 30 分钟）
        return !!基 && 基.getTime() >= 生效.getTime() && 按分配 && !历史的 && 基.getTime() >= 往回看起点(现在, 分配起链往回看天).getTime();
      });
      if (!候选.length) return;
      const 跟过 = await 负责人跟过的(候选);
      const 停表 = await import("./stop-clock-settings");
      const 停起 = await 停表.读停表接管(现在, true);
      await 停表.带版本缓存(async () => { for (const p of 候选) {
        if (跟过.has(p.id)) continue;
        const { 基 } = 算链基(p, 记录, 导入.has(p.id), org, 生效, null);
        const 口 = 在途算(基!, () => 首条口径(钟, p.ownerId, { since: 基!, overdueAt: null }));
        // 起点传没调过的 基，和扫描一致（首条口径 会把起点挪到本人翻开的时刻，引擎自己会扣掉关着那段）
        const 停 = 停起 && await 停表.停表该做(p.ownerId, { 按分配: true, since: 基!, overdueAt: null, overdue2At: null, 夜里照常: false }, 现在, 停起, true);
        if (停) { if (停.收回) 结果.set(p.id, 停.收回); else 停着?.add(p.id); continue; }
        结果.set(p.id, 在途算(基!, () => 首条转出到期({ overdueAt: 首条提醒到期(口.since, 口.休息日照常) }, 口.休息日照常)));
      } });
    });
  } catch {
    结果.clear(); 停着?.clear();
  }
  return 结果;
}

/**
 * 一批项目的那句话：各自的截止钟点（截止钟点话）相同的合成一句；一条写「请在 X 前记录一条有效沟通」，同一钟点多条写「N 个线索项目请在 X 前记录一条有效沟通」，
 * 一组只 1 个写「1 个线索项目请在 X 前记录…」；钟点不同的（批量领取跨过分钟边界不会差到换天，实际几乎不出现）按钟点分组用「；」连起来。没有会起链的 = null
 */
export async function 起链话(projectIds: readonly string[], 现在: Date = new Date()): Promise<string | null> {
  const 止们 = await 起链截止们(projectIds, 现在);
  if (!止们.size) return null;
  const 组 = new Map<string, number>();
  for (const 止 of 止们.values()) { const 话 = 截止钟点话(止, 现在); 组.set(话, (组.get(话) ?? 0) + 1); }
  if (止们.size === 1) return `请在 ${[...组.keys()][0]} 前记录一条有效沟通`;
  return [...组].map(([话, n]) => `${n} 个线索项目请在 ${话} 前记录一条有效沟通`).join("；");
}

/** 扫一遍，回各做了几样。从不抛 */
export async function 超时转扫一遍(现在: Date = new Date()): Promise<超时转明细> {
  const 明细: 超时转明细 = { 提醒: 0, 转出: 0, 没转成: 0, 停: 0 };
  if (!有规矩("跟进")) return 明细;
  await 刷新公司自定日();
  try {
    // 休息日整天不扫，除非组织规则「周末白天计时」开着（1213A-69：开着的人休息日白天照常计时，谁计谁不计由 走一步 按人判）
    // 按人停表总开关开着时休息日也扫：谁接收、谁停表由 停表该做 按人判（总开关关着逐字节照旧）
    const 停起 = await (await import("./stop-clock-settings")).读停表接管(现在);
    // 管理员暂停兜底（T-0423 审后②）：规则「线索分配」开关、直接改库这类没有拨动动作的变化，每遍扫描开头对一遍（停起有值 = 总开关开着才调；从不抛）
    if (停起) await (await import("./stop-clock-settings")).扫管理员暂停(现在).catch((e) => console.error("[超时自动转] 扫管理员暂停失败", e));
    if (不执行(现在, true) && !(await 规则开着("周末白天计时")) && !停起) { 记夜扫没跑("超时自动转"); return 明细; }
    if (!(await 超时自动转开着())) { 记夜扫没跑("超时自动转"); return 明细; }
    if (await 视图中跳过()) { 记夜扫没跑("超时自动转"); return 明细; }
    await 链表统计保鲜(); // E-577c：链表统计过期会让每遍从 0.2 秒涨到 20 秒；从不抛
    const { 带版本缓存 } = await import("./stop-clock-settings");
    await 看全部(() => 带版本缓存(async () => {
      await 停掉出圈的(现在);
      await 清理离开名下的待审批(现在).catch((e) => console.error("[超时自动转] 清理离开名下的待审批失败", e)); // E-615：目标已不在申请人名下的待审批行自动作废
      const 生效 = await 超时转生效时刻(现在, true);
      const 钟 = await 读周末钟(现在, true);
      const org = await 读组织于(prisma);
      const { 们, 没基准的 } = await 链上的(现在, 生效, await 历史起算时刻(现在), org);
      if (没基准的.length) await 分段查(没基准的, async (段) => [await prisma.entReplyOverdue.updateMany({ where: { projectId: { in: 段 }, stoppedAt: null }, data: { stoppedAt: 现在 } })]);
      if (!们.length) return;
      const 回了 = await 记过有效沟通的(们);
      const 顺延开 = await 规则开着("没联系上顺延"), 顺延们 = await 有效顺延们(们, 现在);
      // 一次读全部待裁定行、内存匹配（不按项目各查一次）；库里一条都没有 = 空数组
      const 待裁定们 = await 读全部待裁定行(prisma);
      const 并等 = await 跨并暂停中的项目(prisma, 们.map((p) => p.id), 现在);
      const 转满们 = new Map<string, 转满项[]>();
      const 转次数 = await 自动转次数们(们.map((x) => x.id)); // 整遍一次取回，走一步里不再逐条 count
      let 失败 = 0;
      let 首错: unknown;
      // E-489：这一遍里同一位负责人的超时提醒，飞书合成 1 条（站内仍逐条）。按负责人排好，一位的几条走完就发他那条，不等整遍扫完
      const 排好 = [...们].sort((a, b) => (a.ownerId < b.ownerId ? -1 : a.ownerId > b.ownerId ? 1 : a.customerId < b.customerId ? -1 : a.customerId > b.customerId ? 1 : 0)); // 同客户挨着
      const 收齐 = new Map<string, 提醒条[]>();
      // E-493：转出那一步同理——原负责人这一轮收回的合成 1 条（跟他的超时汇总一起在他的几条走完时发），接手人这一轮分到的合成 1 条（整遍扫完发）
      const 收回齐 = new Map<string, 转出条[]>();
      const 分到齐 = new Map<string, 转出条[]>(), 回收账 = (await import("./overdue-follow")).攒回收记次(排好); // 同客户几条都走完才记回收：记满马上停表，先记会卡住后几条
      const 客户账 = 客户话账本(), 收转出: 转出收集 = { 客户话: 客户账.记,
        收回: (人, x) => void 收回齐.set(人, [...(收回齐.get(人) ?? []), x]),
        分到: (人, x) => void 分到齐.set(人, [...(分到齐.get(人) ?? []), x]),
      };
      const 停账 = await 停用超时账(org, 排好, 超时通知种类, 现在);
      const 发这位 = async (人: string) => {
        const 条们 = 收齐.get(人);
        收齐.delete(人);
        if (条们?.length) await 发超时汇总(人, 条们, 现在);
        await 客户账.改(人); const 收回们 = 收回齐.get(人);
        收回齐.delete(人);
        if (收回们?.length) await 发转出汇总("收回", 人, 收回们);
      };
      try {
        for (let i = 0; i < 排好.length; i++) {
          const p = 排好[i];
          try {
            await 走一步(p, 回了.has(p.id), 现在, 明细, org, 转满们, 转次数, Object.assign((x: 提醒条) => void 收齐.set(p.ownerId, [...(收齐.get(p.ownerId) ?? []), x]), { 停用: 停账.收法(p) }), { ...收转出, 记回收: 回收账.收(p) }, 待裁定们, 并等, 钟, 停起, 顺延们.get(p.id), 顺延开);
          } catch (e) {
            明细.没转成++;
            失败++;
            if (失败 === 1) 首错 = e;
            console.error(`[超时自动转] ${p.id} 出错，下一遍再试`, e);
          }
          await 回收账.走完(i); if (i === 排好.length - 1 || 排好[i + 1].ownerId !== p.ownerId) await 发这位(p.ownerId);
        }
      } finally {
        await 回收账.走完(); for (const 人 of new Set([...收齐.keys(), ...收回齐.keys()])) await 发这位(人);
        for (const [人, 条们] of [...分到齐]) await 发转出汇总("分到", 人, 条们);
        await 停账.发();
        // E-493：逐条分配时没推「快轮到」，整遍扫完、「分到」汇总发完后只算一次（每位候选人最多 1 条，门槛和去重键照旧）；看这一遍转成过没有，不看站内通知记没记上
        if (明细.转出 > 0) await 分配后估算推送();
      }
      try {
        await 发没人接(org, 系统操作人, 超时通知种类, 现在).catch((e) => console.error("[超时自动转] 没人接提醒没发出去，下一遍再试", e)); await 发转满汇总(转满们);
      } catch (e) {
        console.error("[超时自动转] 转满提醒没发出去，下一遍再试", e);
      }
      // 逐行吞错：这一遍全部行都失败才记一条（有行成功就不记）
      if (失败 === 们.length) 记夜扫结果("超时自动转", { e: 首错 }, 0);
    }));
  } catch (e) {
    console.error(`[超时自动转] 这一遍没扫成（错误码 ${(e as { code?: string })?.code ?? "无"}），整遍已跳过，下一遍再试`, e);
    记夜扫结果("超时自动转", { e }, 0); // 这里吞了错，外层看到的是成功，自己记一条
    await 扫描没扫成告警("超时自动转", e);
    return 明细;
  }
  扫描扫成了("超时自动转");
  return 明细;
}

/** 钟上调的（每分钟一遍）：同上 */
export const 钟上超时自动转 = 超时转扫一遍;

/** 盘点一条（只读）：下一遍扫到它会做什么。分来 = 是不是分出去的（不是 = 到点只提醒、不转） */
export type 盘点行 = { id: string; ownerId: string; 按分配: boolean; 基: Date; since: Date; 回了: boolean; 分来: boolean; 起链: boolean; 下一步: "提醒" | "再提醒" | "晨提醒" | "转" | null };

/**
 * 只读盘点（上线前数影响面、3703 实操核对用）：现在这一刻在链上的项目、各自基准、记没记过有效沟通、下一遍会走哪一步。
 * 不写库、不发通知；夜里、周末、节假日、开关关着照样算（下一步按下一个能执行的时刻算）。起链 = 还没有在走的链（这一遍会新起）
 */
export async function 盘点超时链(现在: Date = new Date()): Promise<盘点行[]> {
  await 刷新公司自定日();
  return 看全部(async () => {
    const org = await 读组织于(prisma);
    const { 们 } = await 链上的(现在, await 超时转生效时刻(现在), await 历史起算时刻(现在), org);
    const 回了 = await 记过有效沟通的(们);
    const 钟 = await 读周末钟(现在);
    const 停起 = await (await import("./stop-clock-settings")).读停表接管(现在, true);
    const 行们: 盘点行[] = [];
    const 顺延们 = await 规则开着("没联系上顺延") ? await 有效顺延们(们, 现在) : new Map<string, 顺延行>();
    const 转次数 = await 自动转次数们(们.map((x) => x.id));
    for (const p of 们) {
      // 同 走一步：基准对不上 = 整行重来；负责人和链上的对不上 = 别人手动换了人，从他接手那刻算
      const 行 = p.replyOverdue && p.replyOverdue.anchorAt.getTime() === p.基.getTime() && !p.replyOverdue.stoppedAt ? p.replyOverdue : null;
      let since: Date, overdueAt: Date | null = null;
      if (!行) {
        const 接 = await 接手时刻(p.id, p.ownerId);
        since = 接 && 接.getTime() > p.基.getTime() ? 接 : p.基;
      } else if (行.holderId !== p.ownerId) {
        since = (await 接手时刻(p.id, p.ownerId)) ?? 现在;
      } else {
        since = 行.since; overdueAt = 行.overdueAt;
      }
      const 分来 = await 可转of(org, p);
      const 约 = 还算顺延(顺延们.get(p.id), since);
      let overdue2At = 行?.holderId === p.ownerId ? 行.overdue2At : null;
      ({ overdueAt, overdue2At } = 顺延记号(约, p.按分配, overdueAt, overdue2At));
      const 按分配 = p.按分配, 照常 = 被指定者照常(p, since, p.基);
      const 停 = 停起 && !回了.has(p.id) ? await (await import("./stop-clock-settings")).停表该做(p.ownerId, { 按分配, since, overdueAt, overdue2At, 夜里照常: 照常 }, 现在, 停起, true) : null;
      const 口径 = 按分配 && !停 ? 在途算(since, () => 首条口径(钟, p.ownerId, { since, overdueAt, overdue2At })) : null;
      let 步 = 回了.has(p.id) ? null : 停 ? 停.步 : 在途算(since, () => 按分配
        ? 首条该做({ since: 口径!.since, overdueAt, overdue2At }, 口径!.休息日照常 ? 顺延钟(现在, true) : 顺延到可执行(现在), 口径!.休息日照常)
        : 该做({ since, overdueAt }, 顺延到可执行(现在, 照常), 照常)); // 约了回复时间的照旧 1 小时 + 30 分钟；E-978 4A 被指定的那一位夜里照常
      if (约 && !约.remindedAt && 步 === "转") 步 = 现在.getTime() < 约.callbackAt.getTime() ? null : "提醒"; // 多给半小时的那次提醒
      // 不是分来的（自留）只提醒不转：转、为转出重新计时的再提醒都不会走
      const 满 = 分来 && (步 === "转" || (!按分配 && 步 === "再提醒")) && (转次数.get(p.id) ?? 0) >= 自动转上限;
      行们.push({ id: p.id, ownerId: p.ownerId, 按分配: p.按分配, 基: p.基, since, 回了: 回了.has(p.id), 分来, 起链: !行, 下一步: (步 === "转" || (!按分配 && 步 === "再提醒")) && (!分来 || 满) ? null : 步 });
    }
    return 行们;
  });
}

/**
 * 开关从关拨到开时调（settings/org-actions.ts 设规则）：重新生效——生效时刻记成现在，还在走的链（没停的）全停，
 * 只对打开以后新分配的（按时：指定回复时间在打开以后的）计时（11-20 用户定「只对上线后新分配的计时」）。
 * 不然打开那一分钟会把关着期间、打开以前分的一口气提醒、转走。
 * 只动生效时刻和链，不动项目、负责人；回停了几条。出错只记日志、回 0，不挡开关本身
 */
export async function 超时转重新起算(现在: Date = new Date()): Promise<number> {
  try {
    // 已经设了将来的生效时刻（两步走第一步：先开开关、到点才计时）：留着它，不改成打开这一刻
    const 原 = await getSetting<unknown>(超时转生效key);
    const 原时 = typeof 原 === "string" ? new Date(原) : null;
    if (!原时 || Number.isNaN(原时.getTime()) || 原时.getTime() <= 现在.getTime()) await setSetting(超时转生效key, 现在.toISOString());
    return (await 看全部(() => prisma.entReplyOverdue.updateMany({ where: { stoppedAt: null }, data: { stoppedAt: 现在 } }))).count;
  } catch (e) {
    console.error("[超时自动转] 重新打开时没重新计时", e);
    return 0;
  }
}

/**
 * 同一个项目超时自动转最多几次（P-转-48，客户 E-490 第 2 条、E-497 第 1 条）：按这条项目一共算（数转让留痕里原因带「超时未跟进自动转」的行，
 * 重新分出去、链整行重来也不重数；主动放弃转出不算）。转满后留在最后一位手里不再转，只提醒建这条线索的人的直属上级（销售建的）或直属市场管理（市场建的）一次，不再往上抄送
 */
export const 自动转上限 = 3;
export async function 已自动转次数(projectId: string): Promise<number> {
  return prisma.projectNodeLog.count({ where: { projectId, kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } } });
}
/** 一批项目的自动转次数一次取回（分段 groupBy，≤400 一段，不在循环里逐条 count）；没转过的不在 Map 里（取时 ?? 0） */
export async function 自动转次数们(ids: readonly string[]): Promise<Map<string, number>> {
  const 出 = new Map<string, number>();
  const 组 = await 分段查(ids, (段) => prisma.projectNodeLog.groupBy({ by: ["projectId"], where: { projectId: { in: 段 }, kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } }, _count: true }));
  for (const g of 组) 出.set(g.projectId, g._count);
  return 出;
}
/**
 * 转满 3 次的提醒发给谁（E-532）：建线索的人是销售 = 他的直属上级（不要求是什么角色）；是市场同事（或离职的）= 直属上级且是市场管理（离职的按离职前手填的那位）。
 * 既是销售又是市场的人按销售处理（提醒直属上级，不论上级什么角色）；离职的销售也算销售：他不在 org.成员 里，按建组织时记下的停用前业务角色（org.离职角色）认。
 * 找不到 = 不发、只记日志（只到这一层，不往上抄送）
 */
export function 转满提醒人(org: 组织, 创建人: string): string[] {
  const 在 = org.成员.has(创建人);
  const 上 = 在 ? 直属上级of(org, 创建人) : 离职直属上级(org, 创建人);
  if (!上) return [];
  if (在 ? 是销售(org, 创建人) : !!org.离职角色?.get(创建人)?.includes("sales")) return [上];
  return 管理员类别们of(org, 上).has("市场管理") ? [上] : [];
}
export const 转满话 = `这条线索超时自动转满 ${自动转上限} 次了，不会再自动转走，请尽快联系客户并记一条有效沟通`;

async function 走一步(p: 链项目, 回了: boolean, 现在: Date, 明细: 超时转明细, org: 组织, 转满们: Map<string, 转满项[]>, 转次数: ReadonlyMap<string, number>, 收飞书?: (x: 提醒条) => void, 收转出?: 转出收集, 待裁定们: readonly 待裁定行[] = [], 并等: ReadonlySet<string> = new Set(), 钟?: 周末钟, 停起: Date | null = null, 顺延?: 顺延行, 顺延开 = false): Promise<void> {
  const 基 = p.基;
  let 行 = p.replyOverdue;
  // 基准变了（改过指定回复时间、从空填上 / 清空换了起算方式、停了的按分配链又分了一次，含停了的链）：整行重来（按新基准算，还没到的这一遍不动）
  if (行 && 行.anchorAt.getTime() !== 基.getTime()) {
    await prisma.entReplyOverdue.deleteMany({ where: { projectId: p.id } });
    行 = null;
    // 提醒过的顺延，新基准不早于约的时间：到此结束，以后清空指定回复时间也不认旧提醒记号（不然不提醒直接转）
    if (顺延?.remindedAt && 基.getTime() >= 顺延.callbackAt.getTime()) { await 结束顺延([p.id], 现在); 顺延 = undefined; }
    if (!顺延?.remindedAt && !p.历史 && !p.重计 && !在起链窗口(基, p.按分配, 现在)) return;
  }
  if (回了) {
    if (顺延) await 结束顺延([p.id], 现在);
    await 记链(p.id, { anchorAt: 基, holderId: p.ownerId, since: 行?.since ?? 基, overdueAt: 行?.overdueAt ?? null, stoppedAt: 现在 });
    明细.停++;
    return;
  }
  // 眼下这一位从什么时候算
  let since: Date, overdueAt: Date | null, overdue2At: Date | null = null, 试过: string[], transfers: number;
  if (!行) {
    const 接 = await 接手时刻(p.id, p.ownerId);
    since = 接 && 接.getTime() > 基.getTime() ? 接 : 基;
    overdueAt = null; 试过 = []; transfers = 0;
    // 顺延提醒过、指定回复时间改早了的：先把新行起上（没有行的下一遍扫不到，再改晚时结束顺延那句没机会走）
    if (顺延?.remindedAt) await 记链(p.id, { anchorAt: 基, holderId: p.ownerId, since, overdueAt });
  } else if (行.holderId !== p.ownerId) {
    // 别人手动换了负责人：从新负责人接手那刻重新计时
    since = (await 接手时刻(p.id, p.ownerId)) ?? 现在;
    overdueAt = null; 试过 = 读试过(行.tried); transfers = 行.transfers;
    await 记链(p.id, { anchorAt: 基, holderId: p.ownerId, since, overdueAt: null });
  } else {
    since = 行.since; overdueAt = 行.overdueAt; overdue2At = 行.overdue2At; 试过 = 读试过(行.tried); transfers = 行.transfers;
  }
  // 跨负责人并申请待确认（E-380，project-merge-request.ts）：被并走的这条新线索暂停，不提醒、不转；每一遍把起点重置到现在，
  // 申请结束（失效 / 确认 / 拒绝 / 撤回）后从头计时（确认 = 这条结束为重复线索，链随线索结束停掉）
  if (并等.has(p.id)) {
    if (顺延) await 结束顺延([p.id], 现在);
    await 改链若持有人是(p.id, p.ownerId, { anchorAt: 基, holderId: p.ownerId, since: 现在, overdueAt: null, tried: 试过, transfers, updatedAt: 现在 });
    明细.停++;
    return;
  }
  // 12-22 审查 M5（口径 B3）：这条项目（或随客户转走的那次）有转让异议在「待裁定」时，不提醒、不转，计时停表：
  // 每一遍把「这一遍里停着的那段」加到起点和提醒记号上（已走的时长不变），裁定完（维持 / 撤回）后接着走，不清零
  // 停表起点 = 这一遍之前最后一次写这行的时刻（updatedAt），不早于挡着它的最早那条异议开始待裁定的时刻（submittedAt；createdAt 是转让时刻，不能用，旧行没有 submittedAt 才退回用它）、也不早于起点
  const 挡 = 待裁定们.length ? 挡着项目的异议(待裁定们, { id: p.id, customerId: p.customerId, ownerId: p.ownerId }) : [];
  if (挡.length) {
    const 上次写 = 行 && 行.updatedAt.getTime() <= 现在.getTime() ? 行.updatedAt.getTime() : 0;
    const 停于 = Math.max(上次写, Math.min(...挡.map((r) => (r.submittedAt ?? r.createdAt).getTime())), since.getTime());
    const 停了 = Math.max(0, 现在.getTime() - 停于);
    await 改链若持有人是(p.id, p.ownerId, {
      anchorAt: 基, holderId: p.ownerId, since: new Date(since.getTime() + 停了), overdueAt: overdueAt ? new Date(overdueAt.getTime() + 停了) : null, ...(overdue2At ? { overdue2At: new Date(overdue2At.getTime() + 停了) } : {}), tried: 试过, transfers,
      updatedAt: 现在, // 记下这一遍停到哪：下一遍只加新停的这一段
    });
    if (顺延 && 顺延开) await 顺延停表(顺延, 停了);
    明细.停++;
    return;
  }
  // 「没联系上」途中关了开关（T-1372）：本来的收回时刻不足 30 分钟（或已过）的从现在起再给 30 分钟，不一开关就转走一批
  if (顺延 && !顺延开) {
    await 结束顺延([p.id], 现在);
    if (本来收回于(p, since, overdueAt, overdue2At, 基, 钟).getTime() < 现在.getTime() + 超时转出分钟 * 分) {
      await 改链若持有人是(p.id, p.ownerId, { anchorAt: 基, holderId: p.ownerId, since, overdueAt: 现在, overdue2At: 现在, tried: 试过, transfers });
      return;
    }
  }
  // 没联系上（T-1815）：链照常走（30、60 分钟两次提醒照旧），到「转」那一步改成提醒一次、多给半小时；提醒过了当成走到最后一步
  const 约 = 顺延开 ? 还算顺延(顺延, since) : undefined;
  ({ overdueAt, overdue2At } = 顺延记号(约, p.按分配, overdueAt, overdue2At));
  const 按分配 = p.按分配;
  // E-978 4A：约了回复时间、被指定的那一位（计时起点 = 约定基准）夜里照常提醒、收回；转给下一位后按免打扰走
  const 照常 = 被指定者照常(p, since, 基);
  // 1213A-69：首次跟进链按负责人自己的设置判休息日计不计时（效起点 = 上线 / 他翻开以前的不回头补，见 首条口径）；约了回复时间的链不动
  // 按人停表（T-0423）：总开关开着、这一步的前一步不早于打开时刻 = 按引擎走（关 = 停表）；否则照旧
  const 停 = 停起 ? await (await import("./stop-clock-settings")).停表该做(p.ownerId, { 按分配, since, overdueAt, overdue2At, 夜里照常: 照常 }, 现在, 停起) : null;
  const 口径 = 按分配 && !停 ? 在途算(since, () => 首条口径(钟, p.ownerId, { since, overdueAt, overdue2At })) : null;
  const 休 = 口径?.休息日照常 ?? false;
  // 在途算（T-0469）：改免打扰之前就在计时的，连换下来的时段一起避开，不早于提醒里写明的时刻收回
  const 步 = 停 ? 停.步 : 在途算(since, () => 按分配 ? 首条该做({ since: 口径!.since, overdueAt, overdue2At }, 现在, 休) : 该做({ since, overdueAt }, 现在, 照常));
  if (!步) return;
  /** 勾了「没联系上」的：从哪一刻起再给 30 分钟、到几时收回 */
  const 最晚 = (起: Date) => 在途算(since, () => 顺延后收回于(按分配, 起, 照常, 休));
  const 等顺延 = !!约 && !约.remindedAt && 步 === "转";
  if (等顺延 && 现在.getTime() < 约!.callbackAt.getTime()) return;
  // 上一步照旧算法走完（前一步早于 S）、这一步发在 S 之后：提醒正文的转走时刻按引擎算（下一步起走引擎，T-0423 审后③）
  const 引擎转时 = !停 && 停起 && 现在.getTime() >= 停起.getTime() && (步 === "提醒" || 步 === "再提醒" || 步 === "晨提醒")
    ? await (await import("./stop-clock-settings")).停表转时(p.ownerId, 步, 按分配, 照常, 现在, since) : null;
  // 市场成员自留的只提醒本人、不转（第 1 题 B；销售自建、自领的用户 11-20 改成照转）：链留着（首页待办照标超时），换了负责人再按新的人算
  const 能转 = await 可转of(org, p);
  // 转满 3 次（P-转-48）：留在最后一位手里不再转，提醒和自留一样只到本人，到「转」那一步再提醒一次建线索人的直属上级
  const 已转 = 能转 ? (转次数.get(p.id) ?? 0) : 0; // 自留的不转；次数由整遍扫描前一次 groupBy 取回
  const 满 = 能转 && 已转 >= 自动转上限;
  const 分来 = 能转 && !满;
  if (等顺延) {
    await 发超时提醒(p, since, since.getTime() !== 基.getTime(), 现在, 分来, 最晚(现在), true, 收飞书, 满, 已转, false, null, false, undefined, 约!.callbackAt, true);
    await 记顺延提醒(约!.id, 现在);
    明细.提醒++;
    return;
  }
  if (满 && (步 === "转" || (!按分配 && 步 === "再提醒"))) await 记转满(转满们, p, org);
  // 约了回复时间的（照旧）：再提醒 = 转出落在不执行时段、下一个工作日 08:30 重新计时后的那次提醒；自留的本来就不转，不用为转出重新计时
  if (!按分配 && 步 === "再提醒" && !分来) return;
  if (!按分配 && (步 === "提醒" || 步 === "再提醒")) {
    const 重计于 = 步 === "再提醒" && overdueAt ? 在途算(since, () => 重新起算于(new Date(overdueAt!.getTime() + 超时转出分钟 * 分))) : null;
    await 发超时提醒(p, since, since.getTime() !== 基.getTime(), 现在, 分来, 约 ? 最晚(约.remindedAt ? 现在 : 约.callbackAt) : (停 ? 停.转时 : 步 === "提醒" ? 引擎转时 : null) ?? 在途算(since, () => 超时转出到期(现在, 照常)), false, 收飞书, 满, 已转, true, 重计于, false, undefined, 约?.remindedAt ? 约.callbackAt : undefined, !!约);
    if (约?.remindedAt) await 记顺延提醒(约.id, 现在);
    else await 改链若持有人是(p.id, p.ownerId, { anchorAt: 基, holderId: p.ownerId, since, overdueAt: 现在, tried: 试过, transfers });
    明细.提醒++;
  } else if (步 === "提醒" || 步 === "再提醒" || 步 === "晨提醒") {
    // E-843：第一次提醒（30 分钟）和再提醒（60 分钟）都发；自留的（市场自留、转满的）也提醒、不收回。转时 = 这一次发出后收回的预计时刻
    const 旧转时 = () => 在途算(since, () => 首条转出到期(步 === "提醒" ? { overdueAt: 现在 } : { overdueAt: overdueAt!, overdue2At: 现在 }, 休));
    const 转时 = 约 ? 最晚(约.remindedAt ? 现在 : 约.callbackAt) : 停 ? (停.转时 ?? 旧转时()) : (引擎转时 ?? 旧转时());
    await 发超时提醒(p, since, since.getTime() !== 基.getTime(), 现在, 分来, 转时, 步 !== "提醒", 收飞书, 满, 已转, false, null, 步 === "晨提醒", 停 ? 停.起算 ?? undefined : 休 ? 在途算(since, () => 顺延钟(口径!.since, 休)) : undefined, undefined, !!约);
    // 按持有人条件写：这一分钟里负责人点了主动放弃、链已改给接手人的，不覆盖
    if (约?.remindedAt) await 记顺延提醒(约.id, 现在);
    else await 改链若持有人是(p.id, p.ownerId, 步 === "提醒"
      ? { anchorAt: 基, holderId: p.ownerId, since, overdueAt: 现在, tried: 试过, transfers }
      : { anchorAt: 基, holderId: p.ownerId, since, overdueAt, overdue2At: 现在, tried: 试过, transfers });
    明细.提醒++;
  } else if (步 === "转" && 分来) {
    if (await 转出去(p, 基, 试过, transfers, 现在, since, 收转出, 约?.callbackAt)) 明细.转出++;
    else 明细.没转成++;
  }
}

/** 不顺延的话这条链本来什么时候收回（还没提醒过的按提醒准点发来推） */
function 本来收回于(p: 链项目, since: Date, overdueAt: Date | null, overdue2At: Date | null, 基: Date, 钟?: 周末钟): Date {
  return 在途算(since, () => {
    if (!p.按分配) { const 照常 = 被指定者照常(p, since, 基); return 超时转出到期(overdueAt ?? 超时提醒到期(since, 照常), 照常); }
    const k = 首条口径(钟, p.ownerId, { since, overdueAt, overdue2At });
    return 首条转出到期({ overdueAt: overdueAt ?? 首条提醒到期(k.since, k.休息日照常), overdue2At }, k.休息日照常);
  });
}

/** 超时提醒里引那条无效沟通的内容最多几个字（多了截断、末尾「…」） */
export const 无效沟通引用字数 = 20;
// 先打码再截断：号码被截掉一半以后 notify() 那层兜底就认不出来了
const 引用 = (内容: string): string => {
  const 字 = Array.from(通知文字打码(内容.replace(/\s+/gu, " ").trim()));
  return 字.length > 无效沟通引用字数 ? `${字.slice(0, 无效沟通引用字数 - 1).join("")}…` : 字.join("");
};
/**
 * 「你 11-24 10:36 记的「加微信」不足 4 个字，不算有效沟通。」（E-259，原因四类同 无效沟通原因of）。
 * 只有链接的不引原文（链接本身没什么可看、还可能带参数），写「那条只有链接」
 */
export function 无效沟通话(f: { 记于: Date; 内容: string; 原因: 无效沟通原因 }, 现在: Date = new Date()): string {
  const 时 = 短时刻(f.记于, 现在);
  if (f.原因 === "只有链接") return `你 ${时} 记的那条只有链接，不算有效沟通。`;
  const 引 = 引用(f.内容);
  return f.原因 === "空" || !引 ? `你 ${时} 记的那条沟通没有文字，不算有效沟通。` : `你 ${时} 记的「${引}」${无效原因话[f.原因]}，不算有效沟通。`;
}

/** 这一位算「已回复」的起点：按时的从提醒时刻起，取它和计时起点 从 里早的（同 已回复的）；最近无效沟通of、建档首条那句共用 */
export function 无效沟通起(p: 两格 & { 按分配: boolean }, 从: Date): Date {
  const 提 = p.按分配 ? null : 回复提醒时刻(p);
  return 提 && 提.getTime() < 从.getTime() ? 提 : 从;
}

/**
 * 负责人本人在这一位计时以后、挂在这条项目上记过的最近一条无效沟通（E-259）：超时提醒、收回通知里说清它为什么不算。
 * 从 = 这一位的计时起点；按时的从提醒时刻（指定回复时间前 30 分钟）起就算回复（同 已回复的），取早的。
 * 不算沟通的（跟进任务 / 提醒、同号留痕）不提；判定同 是有效沟通（占位词表同一份）。没有 = null
 */
export async function 最近无效沟通of(
  p: 两格 & { id: string; ownerId: string; 按分配: boolean }, 从: Date,
): Promise<{ 记于: Date; 内容: string; 原因: 无效沟通原因 } | null> {
  const 起 = 无效沟通起(p, 从);
  const [挂的, 词] = await Promise.all([
    prisma.followUpProject.findMany({
      where: {
        projectId: p.id, node: { not: 同号节点 },
        followUp: { ownerId: p.ownerId, deletedAt: null, createdAt: { gte: new Date(起.getTime() - 建档随手记秒 * 1000) }, type: { notIn: [...不是沟通的类型] }, NOT: { title: { startsWith: 同号标题 } } },
      },
      orderBy: { followUp: { createdAt: "desc" } },
      take: 20,
      select: { followUp: { select: { id: true, content: true, createdAt: true, dup: { select: { followUpId: true } } } } },
    }),
    读占位词(),
  ]);
  const 附件们 = await 读沟通附件们(挂的.map((x) => x.followUp.id), 词);
  for (const { followUp: f } of 挂的) {
    const 原因 = 无效沟通原因of(f.content, { 占位词: 词, 重复上一条: !!f.dup, 写入: f.createdAt, 附件: 附件们.get(f.id) });
    if (原因) return { 记于: f.createdAt, 内容: f.content ?? "", 原因 };
  }
  return null;
}

/** 超时提醒 / 收回通知正文里那句（有的话，带句号）；没有、查出错 = 空串，不挡通知 */
async function 无效沟通话of(p: 链项目, since: Date, 现在: Date): Promise<string> {
  try {
    const f = await 最近无效沟通of(p, since);
    if (f) return 无效沟通话(f, 现在);
    // E-843：建档首条和别的沟通同一把尺（有效即算），上面已按无效沟通说过原因，这里不再单独说
    return "";
  } catch (e) {
    console.error(`[超时自动转] ${p.id} 没查出无效沟通，正文照旧`, e);
    return "";
  }
}

/**
 * 保存一条新沟通后（E-259）：这条挂的项目正在超时未跟进的链上计时（现负责人本人记的、这一位还在计时：同首页 超时时限们；
 * 线索阶段、没结局、不在公海、不在待分配；负责人还没在这位客户上记过有效沟通——记过的链下一遍就停）、
 * 而这条按 是有效沟通 不算（同号留痕、跟进任务 / 提醒不算沟通，不提），回原因给前端一句提示（tri-state-quota.ts 超时短沟通话）。
 * 不看三态开关；超时转关着、不是企业版、出任何错都回 null（沟通已经存了，不能让提示把保存说成失败）
 */
export async function 超时短沟通提示(followUpId: string | null | undefined, 现在: Date = new Date(), 附件摘要?: 沟通附件): Promise<无效沟通原因 | null> {
  try {
    if (!followUpId || typeof followUpId !== "string" || !有规矩("跟进") || !(await 超时自动转开着())) return null;
    return await 看全部(async () => {
      const f = await prisma.followUp.findUnique({
        where: { id: followUpId },
        select: {
          ownerId: true, type: true, title: true, content: true, createdAt: true, deletedAt: true, dup: { select: { followUpId: true } },
          projectNode: {
            select: {
              node: true,
              project: { select: { id: true, ownerId: true, customerId: true, phase: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, customer: { select: { pool: { select: { customerId: true } } } } } },
            },
          },
        },
      });
      const 挂 = f?.projectNode;
      if (!f || f.deletedAt || !挂 || 不是沟通的类型.includes(f.type) || (f.title ?? "").startsWith(同号标题) || 挂.node === 同号节点) return null;
      const p = 挂.project;
      if (p.ownerId !== f.ownerId || p.phase !== "线索" || p.result || p.pooledAt || p.awaitAssignAt || p.deletedAt || p.customer.pool) return null;
      const 词 = await 读占位词();
      const 原因 = 无效沟通原因of(f.content, { 占位词: 词, 重复上一条: !!f.dup, 写入: f.createdAt, 附件: 并附件((await 读沟通附件们([followUpId], 词)).get(followUpId), 附件摘要) });
      // 勾了「没联系上」的：本来就不停表，是按顺延走的，不提「写得短」
      if (!原因 || (await 没联系上的沟通([followUpId])).size) return null;
      if (!(await 超时时限们([{ id: p.id, 接手于: 现在 }], 现在)).has(p.id)) return null;
      // 负责人在这位客户上已经记过有效沟通（之前的跟进也算）：链下一遍就停，不说「计时不会停」
      if ((await 负责人跟过的([p])).has(p.id)) return null;
      return 原因;
    });
  } catch {
    return null;
  }
}

/**
 * 超时提醒（站内 + 飞书；首页待办见 reply-notice.ts 待回复客户of）。接手的 = 不是按超时基准起算的那一位（中途接手的）。
 * 按分配的不写「指定回复时间」（11-20）。
 * 重计于（11-22）= 上一次超时提醒后转出落在不执行时段、从这一刻（下一个工作日 08:30）重新计时，这次是重新计时后的提醒：
 * 正文注明，去重键带上它（同一位、同一计时起点的第一次提醒已经用过不带它的键）。
 * 这次提醒 + 30 分钟又落在不执行时段的（停机补跑到 21:45 才发等），正文写明下一个工作日再提醒一次、几点前没记才转
 */
async function 发超时提醒(p: 链项目, since: Date, 接手的: boolean, 现在: Date, 分来 = true, 转出时刻: Date, 再 = false, 收飞书?: ((x: 提醒条) => void) & { 停用?: 停用收法 }, 满 = false, 已转 = 0, 老规则 = false, 重计于: Date | null = null, 晨 = false, 起算时?: Date, 约于?: Date, 勾了 = false) {
  const 次话 = 超时次数话(已转);
  // 约了回复时间的照旧（E-848 第三条）：转出落在不执行时段的，写顺延重新计时、下一个工作日再提醒一次
  const 安排 = 老规则 ? 在途算(since, () => 超时转出安排(现在)) : null;
  // 截止钟点：转走的时刻，写成「今天 13:00」「明天（12-02）09:30」；已按工作时段顺延，不落在夜里
  const 转时 = 截止钟点话(转出时刻, 现在);
  const 重计话 = 重计于 ? `上次超时提醒后转出时间落在非工作时段，已顺延到 ${短时刻(重计于, 现在)} 重新计时。` : "";
  const 再提醒话 = 安排 ? (安排.种 === "再提醒" ? `转出时间落在非工作时段，顺延到 ${短时刻(安排.重计于, 现在)} 重新计时、${短时刻(安排.时, 现在)} 再提醒一次，` : "") : 再 ? "这是第二次提醒，" : "";
  // 正文里的「起算」写实际计时起点（夜里、休息日分来 = 顺延到下一个工作日 08:30 的那一刻），不写分配那一刻（否则 00:00 分来写成「已 30 分钟（00:00 起算）」）
  const 起算 = 起算时 ?? 在途算(since, () => 重新起算于(p.基));
  const 头 = 约于 ? `没联系上、多给的半小时从现在算，还没记有效沟通`
    : 接手的 && 老规则 ? `接手已满 ${超时提醒分钟 / 60} 小时还没记有效沟通`
    : 接手的 ? `接手已满 ${首条步分钟} 分钟还没记有效沟通`
    : p.历史 ? `这条线索从 ${短时刻(起算, 现在)} 起按规则计时（你在这位客户上还没有跟进记录），已满 ${首条步分钟} 分钟还没记有效沟通`
    : p.按分配 && 晨 ? `夜里或休息日该收回的这条线索顺延到现在（${短时刻(起算, 现在)} 起算），还没记有效沟通，收回前最后一次提醒`
    : p.按分配 ? `拿到这条线索已 ${再 ? 首条步分钟 * 2 : 首条步分钟} 分钟（${短时刻(起算, 现在)} 起算），还没记有效沟通`
    : `指定回复时间 ${指定回复文字(p.replyStartAt, p.replyEndAt, 现在)} 已过，还没记有效沟通`;
  // 负责人本人在这一位计时以后记过、但不算有效沟通的（E-259）：说清那条为什么不算，不然人以为记过了
  const 无效话 = await 无效沟通话of(p, since, 现在);
  const 本人记 = `${本人记话}${有效沟通标准话(await 规则开着("无意义沟通拦"))}`;
  // 传了 收飞书：站内照旧逐条记，飞书不在这里发，把新记的行交给 发超时汇总 按负责人合成（E-489）；没传 = 老样子逐条推
  const 新记ids: string[] = [];
  const 键 = `reply-overdue:${p.id}:${p.ownerId}:${since.toISOString()}${老规则 ? (重计于 ? `:重计:${重计于.toISOString()}` : "") : 再 ? ":再" : ""}${晨 ? ":晨" : ""}${约于 ? ":约" : ""}`;
  if (收飞书?.停用) return 收飞书.停用(键, !分来 ? "不会自动转走" : 安排?.种 === "再提醒" ? `顺延到 ${短时刻(安排.重计于, 现在)} 重新计时` : `${转时} 前没记有效沟通会自动收回、分给其他成员`);
  await notify([p.ownerId], {
    kind: 超时通知种类,
    ...(收飞书 ? { 不推飞书: true, 新记ids } : {}),
    title: `超时未跟进：${p.name}`,
    body: 分来 ? `${头}。${无效话}${重计话}${本人记}，${再提醒话}${勾了 ? `最晚 ${转时} ` : `请在 ${转时} 前`}记录一条有效沟通，没记这条线索会自动收回、分给其他成员${次话}` : `${头}。${无效话}${本人记}。${满 ? 转满话 : 自留超时话}`,
    // 发这一刻他还能放弃（11-21）：带 ?giveup=1，飞书、铃铛多一个「放弃（豁免）」
    link: await 带放弃链接(p.ownerId, p.id, `/projects/${encodeURIComponent(p.id)}`, 现在),
    key: 键,
  });
  // 去重键挡掉的（这条早提醒过）没有新行，不进汇总
  if (收飞书 && 新记ids[0]) 收飞书({ rowId: 新记ids[0], name: p.name, since, 转: !分来 ? (满 ? "满" : "自留") : 老规则 ? (安排!.种 === "再提醒" ? "再提醒" : "转") : 再 ? "再提醒" : "转", 次: 已转 + 1, 截止: 转出时刻, ...(约于 ? { 约: true } : {}) });
}

/** 提醒正文末尾的次数话（E-639）：已自动转 k 次 → 第 k+1 次提醒；转满后写不再转，不写第 N 次 */
export function 超时次数话(已转: number): string {
  return 已转 >= 自动转上限 ? `（已自动转满 ${自动转上限} 次，不会再自动转走）` : `（第 ${已转 + 1} 次超时提醒，已自动转 ${已转} 次，满 ${自动转上限} 次不再自动转）`;
}

/** 超时提醒汇总里最多列几个项目（最早超时的） */
/** E-496：钟上这一遍里这三类飞书并进 tick 那一轮（同一人几类 = 1 条分行；只一类 = 原来的汇总文） */
const 超时提醒种: 汇总种 = { 种: "超时提醒", 类名: "超时未跟进", kind: 超时通知种类, 称: "超时通知",
  文: (条们) => { const 附们 = 条们.map((x) => x.附 as 提醒条 & { 转时: string }); const { 标题, 正文 } = 超时汇总文(附们, 附们[0]?.转时 ?? ""); return { 标题, 正文, 链接: "/dashboard" }; } };
const 收回汇总种: 汇总种 = { 种: "超时收回", 类名: "超时收回", kind: 超时通知种类, 称: "超时通知",
  文: (条们) => { const { 标题, 正文 } = 转出汇总文("收回", 条们.map((x) => x.附 as 转出条)); return { 标题, 正文, 链接: null }; } };
const 分到汇总种: 汇总种 = { 种: "超时分到", 类名: "超时转来", kind: 超时通知种类, 称: "超时通知",
  文: (条们) => { const { 标题, 正文 } = 转出汇总文("分到", 条们.map((x) => x.附 as 转出条)); return { 标题, 正文, 链接: "/dashboard" }; } };

/** 一轮里给同一位负责人的新超时提醒（站内已记，飞书待合成） */
/** 截止 = 这条会被收回的时刻（E-843：首条 30 / 60 / 90，和单条正文同一个函数） */
type 提醒条 = { rowId: string; name: string; since: Date; 转: "转" | "再提醒" | "自留" | "满"; 截止: Date; 次?: number; 约?: boolean };

/**
 * 一轮里同一位负责人的超时提醒飞书合成 1 条（E-489，客户 A：同一个负责人同一轮只发一条；站内待办照旧逐条）。
 * 只有 1 条的照旧发那条单条通知（带它自己的原文和「放弃（豁免）」链接）。汇总链到首页（待回复客户待办在首页）。
 * 飞书没开 / 没绑 / 发失败：只记在那几行的 feishuStatus，站内早已记好、不受影响。从不抛
 */
async function 发超时汇总(人: string, 条们: readonly 提醒条[], 现在: Date): Promise<void> {
  try {
    // E-496：钟上这一遍在一轮里（nightly 的 tick）= 攒进去，和这一人这一分钟别的钟上提醒合成 1 条；没有（单独调用）= 照旧自己发
    const 转时 = 汇总转时(条们, 现在);
    if (攒已记(人, 超时提醒种, 条们.map((x) => ({ rowId: x.rowId, 名: x.name, 附: { ...x, 转时 } })))) return;
    if (条们.length === 1) return 挂后台推(推通知们([条们[0].rowId]));
    const { 标题, 正文 } = 超时汇总文(条们, 汇总转时(条们, 现在));
    挂后台推(推汇总(人, 条们.map((x) => x.rowId), { 标题, 正文, 链接: "/dashboard" }));
  } catch (e) {
    console.error(`[超时自动转] 给 ${人} 的超时汇总飞书没发出，站内通知照旧在`, e);
  }
}

/** E-493：一轮里转出那一步的飞书合成（站内仍逐条）。一条 = 一个转出去的项目；since = 原负责人这一位的计时起点（最早超时的排前面） */
type 转出条 = { rowId: string; name: string; since: Date; 约?: boolean };
type 转出收集 = { 收回: (人: string, x: 转出条) => void; 分到: (人: string, x: 转出条) => void; 客户话?: (x: 客户话条) => void; 记回收?: (记: () => Promise<void>) => void };

/** 一位这一轮的转出飞书：1 条照旧发那条单条（带自己的原文和链接），多条合成 1 条链到首页。从不抛，站内早已记好 */
async function 发转出汇总(种: "收回" | "分到", 人: string, 条们: readonly 转出条[]): Promise<void> {
  try {
    if (攒已记(人, 种 === "收回" ? 收回汇总种 : 分到汇总种, 条们.map((x) => ({ rowId: x.rowId, 名: x.name, 附: x })))) return;
    if (条们.length === 1) return 挂后台推(推通知们([条们[0].rowId]));
    const { 标题, 正文 } = 转出汇总文(种, 条们);
    // 收回：线索已不在他名下，首页看不到，不带链接；分到：链首页
    挂后台推(推汇总(人, 条们.map((x) => x.rowId), { 标题, 正文, 链接: 种 === "收回" ? null : "/dashboard" }));
  } catch (e) {
    console.error(`[超时自动转] 给 ${人} 的${种}汇总飞书没发出，站内通知照旧在`, e);
  }
}

const 记过没人提醒 = new Set<string>();
/** 已经给直属上级 / 市场管理发过（或查到早发过）转满提醒的项目：本进程不再每分钟重查通知表，通知记录被清理后也不会再发第二次 */
const 已提醒转满 = new Set<string>();
/** 转满提醒发过的持久痕迹：操作日志（AuditLog，不随通知清理）里 动作=本常量、对象=Project、对象 id=项目 id、明细.to=收件人；服务重启、站内通知被清掉后靠它认「发过」 */
/** 测试用：清掉进程内「已提醒」缓存，等于服务重启 */
export function 忘掉已提醒转满(): void { 已提醒转满.clear(); 记过没人提醒.clear(); }
export const 转满提醒留痕动作 = "overdue-cap-notified";
async function 留痕发过转满的(收件人: string, ids: readonly string[]): Promise<Set<string>> {
  const 行们 = await 分段查(ids, (段) => prisma.auditLog.findMany({ where: { action: 转满提醒留痕动作, entity: "Project", entityId: { in: 段 } }, select: { entityId: true, detail: true } }));
  const 出 = new Set<string>();
  for (const r of 行们) {
    try { if (r.entityId && (JSON.parse(r.detail ?? "{}") as { to?: string }).to === 收件人) 出.add(r.entityId); } catch { /* 明细坏了当没有 */ }
  }
  return 出;
}
type 转满项 = { id: string; 名: string; 现负责人: string };
/**
 * 转满 3 次后到「转」的点：记下来，这一遍扫完按收件人合成一条发（E-496「同一人同一轮一条汇总」：飞书、站内都是一条，带最早几条项目名）。
 * 同一条项目只提醒一次：这位收件人以前的汇总里带过的项目 id 不再发（key = 汇总里的项目 id 们，同 tri-handover-stuck 的认法）
 */
async function 记转满(收集: Map<string, 转满项[]>, p: 链项目, org: 组织): Promise<void> {
  if (已提醒转满.has(p.id)) return;
  const 收 = 转满提醒人(org, p.creatorId);
  if (!收.length) {
    if (!记过没人提醒.has(p.id)) {
      记过没人提醒.add(p.id);
      console.warn(`[超时自动转] ${p.id} 已转满 ${自动转上限} 次，但建线索的人没有可提醒的直属上级（市场建的要是市场管理），没提醒谁`);
    }
    return;
  }
  const 现 = (await prisma.user.findUnique({ where: { id: p.ownerId }, select: { name: true } }))?.name ?? "最后一位负责人";
  for (const u of 收) 收集.set(u, [...(收集.get(u) ?? []), { id: p.id, 名: p.name, 现负责人: 现 }]);
}
export const 转满汇总前缀 = "reply-overdue-full:";
async function 发转满汇总(收集: ReadonlyMap<string, readonly 转满项[]>): Promise<void> {
  for (const [u, 项们] of 收集) {
    const 发过 = new Set((await prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: 转满汇总前缀 } }, select: { dedupeKey: true } }))
      .flatMap((n) => (n.dedupeKey ?? "").slice(转满汇总前缀.length).split(",")));
    const 留痕 = await 留痕发过转满的(u, 项们.map((x) => x.id));
    const 新 = 项们.filter((x, i) => !发过.has(x.id) && !留痕.has(x.id) && 项们.findIndex((y) => y.id === x.id) === i);
    if (!新.length) {
      for (const x of 项们) 已提醒转满.add(x.id);
      continue;
    }
    const key = `${转满汇总前缀}${新.map((x) => x.id).join(",")}`;
    const 名们 = 新.slice(0, 3).map((x) => `「${x.名}」（现在 ${x.现负责人} 手里）`).join("、");
    const 发 = await notify([u], {
      kind: 超时通知种类,
      title: 新.length === 1 ? `超时自动转已满 ${自动转上限} 次：${新[0].名}` : `超时自动转已满 ${自动转上限} 次：${新.length} 条线索`,
      body: `${新.length === 1 ? "这条" : `这 ${新.length} 条`}线索超时没跟进已自动转满 ${自动转上限} 次，留在最后一位手里、不会再自动转走，请跟进处理：${名们}${新.length > 3 ? ` 等 ${新.length} 条` : ""}`,
      link: 新.length === 1 ? `/projects/${encodeURIComponent(新[0].id)}` : "/projects",
      key,
    });
    // notify 对单个收件人吞错返回 0（如 SQLite busy）：0 且这条通知不存在 = 没发出去，既不留痕也不进「已提醒」，下一遍再试
    if (发 === 0 && !(await prisma.entNotice.findFirst({ where: { userId: u, dedupeKey: key }, select: { id: true } }))) continue;
    // 发完记一笔持久痕迹（通知表会被清理，内存 Set 重启即丢）；recordAudit 自己吞错
    for (const x of 新) await recordAudit({ user: 系统操作人, action: 转满提醒留痕动作, entity: "Project", entityId: x.id, summary: `超时自动转已满 ${自动转上限} 次，已提醒直属上级`, detail: { to: u } });
    for (const x of 项们) 已提醒转满.add(x.id);
  }
}

/** 自动转一次；转成了回 true */
async function 转出去(p: 链项目, 基: Date, 试过: string[], transfers: number, 现在: Date, since: Date, 收转出?: 转出收集, 约于?: Date): Promise<boolean> {
  const 原 = p.ownerId;
  const 原名 = (await prisma.user.findUnique({ where: { id: 原 }, select: { name: true } }))?.name ?? "原负责人";
  const 附 = `${超时转理由}（原负责人 ${原名} 超时没记有效沟通）`;
  // 这条线索上主动放弃过的人一律不给回（32H，没起链就放弃的不在 试过 里），开新一轮也不给
  const 放弃过 = [...new Set([...(await 放弃过的人(p.id)), ...(await 手动转出过的人(p.id))])]; // 含手动转出过的人（E-710）
  let 排除 = [...new Set([...本轮排除(试过, 原), ...放弃过])];
  const 新轮排除 = [...new Set([原, ...放弃过])];
  let 新一轮 = false;
  let r = await 超时转出(超时转令牌, 系统操作人, p.id, 原, 排除, 附, 现在, true, 收转出?.记回收);
  // 这一轮人人都超时过了：开新一轮，仍不给现负责人
  if (!r.ok && r.挑不到 && 新轮排除.length < 排除.length) {
    新一轮 = true;
    排除 = 新轮排除;
    r = await 超时转出(超时转令牌, 系统操作人, p.id, 原, 排除, 附, 现在, true, 收转出?.记回收);
  }
  if (!r.ok) {
    记没转成(p.id, r.error);
    if (r.挑不到) 记没人接({ id: p.id, 名: p.name, ownerId: 原, since, 为什么: r.error });
    return false;
  }
  忘掉没转成(p.id);
  const 新 = r.接手人Id;
  // 链先记上（接手人从现在起算），客户、通知出错也不会再转一次
  await 记链(p.id, { anchorAt: 基, holderId: 新, since: 现在, overdueAt: null, tried: 新一轮 ? [原] : 本轮排除(试过, 原), transfers: transfers + 1, stoppedAt: null });
  const 客户 = await 客户随线索(p.id, p.customerId, 原, 新).catch((e) => {
    console.error(`[超时自动转] ${p.id} 客户没跟过去`, e);
    return { 去向: "不动" as 客户去向, 在谁名下: null };
  });
  const 客户名下 = 客户.在谁名下 && 客户.在谁名下 !== 新
    ? (await prisma.user.findUnique({ where: { id: 客户.在谁名下 }, select: { name: true } }))?.name ?? null
    : null; const 收回ids: string[] = [], 接手ids: string[] = [];
  await 分配通知(系统操作人, [{ projectId: p.id, toUserId: 新, ...(r.留下 ? { 留下: r.留下 } : {}) }], true, 客户名下 ? `${附}；${客户在谁名下话(客户名下)}` : 附,
    收转出 ? (_to, ids) => { 接手ids.push(...ids); if (ids[0]) 收转出.分到(新, { rowId: ids[0], name: p.name, since }); } : undefined);
  const 客户话 = 客户.去向 === "留给原负责人" ? "；你手上还有这位客户别的项目，客户还在你名下" : 客户.去向 === "跟着走" ? "；客户一起给了接手人" : "";
  // 同超时提醒（E-259）：原负责人记过、但不算有效沟通的那条，说清为什么不算（查不出不挡通知）
  const 无效话 = await 无效沟通话of(p, since, 现在);
  await notify([原], {
    kind: 超时通知种类,
    ...(收转出 ? { 不推飞书: true, 新记ids: 收回ids } : {}),
    title: `${收回话}：${p.name}`,
    body: `${约于 ? `没联系上、多给的半小时过后` : p.历史 ? "按规则开始计时以后" : p.按分配 ? "分到你手上以后" : `指定回复时间 ${指定回复文字(p.replyStartAt, p.replyEndAt, 现在)} 过后`}一直没记有效沟通，系统已自动收回，分给了 ${r.接手人}${客户话}${无效话 ? `。${无效话.replace(/。$/u, "")}` : ""}`,
    key: `reply-overdue-out:${p.id}:${原}:${现在.toISOString()}`,
  });
  if (收转出 && 收回ids[0]) 收转出.收回(原, { rowId: 收回ids[0], name: p.name, since, ...(约于 ? { 约: true } : {}) });
  if (客户.在谁名下 === 原) 收转出?.客户话?.({ customerId: p.customerId, 原, 原名, 接手人: 新, 原话: 客户.去向 === "留给原负责人" ? 客户话 : "", 收回: 收回ids[0], 接手: 接手ids[0] });
  return true;
}

/**
 * 规则 3：客户跟着线索给接手人；原负责人手上还有这位客户别的进行中项目（没结局、不在公海、不在待分配）就留给原负责人。
 * 跟着走时原负责人在这位客户上没做完的计划、待办一起给接手人，记一行换负责人（overdue-assign；重复咨询遇沉睡自动分配传 repeat-sleep-assign，算分配、不算转客户；重复咨询那种三态钟归零，超时转的不归零）。
 * 回去向和客户现在在谁名下
 */
export async function 客户随线索(projectId: string, customerId: string, 原: string, 新: string, 换人种类: "overdue-assign" | "repeat-sleep-assign" = "overdue-assign", 可没线 = false): Promise<{ 去向: 客户去向; 在谁名下: string | null }> {
  const org = await 权限组织(); // 组织事务外读好传进事务里的判线（1212A-70f：事务里再读会占着唯一连接）
  return 看全部(() => 查完再写(async (tx) => {
    const c = await tx.customer.findUnique({ where: { id: customerId }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    if (!c) return { 去向: "不动" as const, 在谁名下: null };
    // 12-22 审查 M5（口径 B3）：客户上有转让异议在「待裁定」，客户不跟着线索走（项目照转）
    if (await 客户有未裁定异议(tx, [customerId])) return { 去向: "不动" as const, 在谁名下: c.pool ? null : c.salesOwnerId };
    const 别的 = c.salesOwnerId === 原
      ? await tx.project.count({ where: { customerId, ownerId: 原, id: { not: projectId }, result: null, pooledAt: null, awaitAssignAt: null } })
      : 0;
    const 去向 = 客户怎么办({ salesOwnerId: c.salesOwnerId, 在公海: !!c.pool }, 原, 新, 别的);
    if (去向 !== "跟着走") return { 去向, 在谁名下: c.pool ? null : c.salesOwnerId };
    // 1212A-70d：客户的线和接手人不同线 = 客户不跟着走（项目照转），不让客户悄悄落到别线负责人名下。可没线（豁免退回待分配）：接手人没设线的也跟着走
    if (!(可没线 && !org?.成员.get(新)?.line) && await 客户跨线问题(新, [customerId], tx, org)) return { 去向: "不动" as const, 在谁名下: c.salesOwnerId };
    const 改 = await tx.customer.updateMany({ where: { id: customerId, salesOwnerId: 原 }, data: { salesOwnerId: 新 } });
    if (改.count !== 1) return { 去向: "不动" as const, 在谁名下: null };
    await 带走一位(tx, customerId, 原, 新, 系统.id, 换人种类, false);
    return { 去向, 在谁名下: 新 };
  }));
}

/**
 * 项目页提示「该客户在 XXX 名下」：这条项目自动转过（超时转，或别人主动放弃转给现负责人的，32H lead-giveup.ts）、
 * 客户不归项目负责人（规则 3 的例外，或客户本来就在别人名下）、客户不在公海。
 * 回 XXX 的名字；不用提示 = null
 */
export async function 客户在谁名下(p: { id: string; ownerId: string; customer: { salesOwnerId: string; pool: unknown } }): Promise<string | null> {
  if (!有规矩("跟进") || !p.ownerId || p.customer.pool || p.customer.salesOwnerId === p.ownerId) return null;
  const [链, 放弃] = await Promise.all([
    prisma.entReplyOverdue.findUnique({ where: { projectId: p.id }, select: { transfers: true } }),
    prisma.entLeadGiveUp.findFirst({ where: { projectId: p.id, toUserId: p.ownerId }, select: { id: true } }),
  ]);
  if (!链?.transfers && !放弃) return null;
  return (await prisma.user.findUnique({ where: { id: p.customer.salesOwnerId }, select: { name: true } }))?.name ?? null;
}

/**
 * 这几条里哪些已经记过有效沟通（见文件头「有效沟通」，11-20 用户定只认负责人本人记的，三处都按 reply-notice.ts 是有效沟通 判）：
 * 按时的照 reply-notice.ts 已回复的（提醒时刻以后记的，传 只认负责人），按分配 / 历史的照 分配后沟通过的（基准那一刻之后负责人本人记的、
 * 建档时随手记的不算），外加三种都看 负责人跟过的（之前的跟进也算、只管首次沟通：负责人本人在这位客户上记过 = 不是首次 = 不计时，
 * 改了指定回复时间也不重开）
 */
export async function 记过有效沟通的(
  们: readonly (两格 & { id: string; ownerId: string; customerId: string; creatorId: string; createdAt: Date; 基: Date; 按分配: boolean })[],
): Promise<Set<string>> {
  const 按分配们 = 们.filter((p) => p.按分配);
  const [按时, 按分配, 跟过] = await Promise.all([已回复的(们.filter((p) => !p.按分配), true), 分配后沟通过的(按分配们), 负责人跟过的(们)]);
  return new Set([...按时, ...按分配, ...跟过]);
}

/**
 * 之前的跟进也算（11-20 用户定）：负责人本人在这位客户上记过有效沟通的那几条（任何时候、挂哪条项目都算、没挂项目的也算）。
 * 有效沟通按 是有效沟通（跟进任务 / 提醒、同号留痕（标题或节点）、空的占位的不算）；只认负责人本人记的
 */
export async function 负责人跟过的(们: readonly { id: string; ownerId: string; customerId: string }[]): Promise<Set<string>> {
  if (!们.length) return new Set();
  // 按条分段：每段自己的客户、负责人（各 ≤ 分段上限）进 IN；两个 IN 是交叉的超集，对不上的下面按 客户|负责人 再筛，所以分段不改结果
  const [沟通们, 词] = await Promise.all([
    分段查(们, (段) => prisma.followUp.findMany({
      where: {
        customerId: { in: [...new Set(段.map((p) => p.customerId))] }, ownerId: { in: [...new Set(段.map((p) => p.ownerId))] },
        deletedAt: null,
      },
      select: { id: true, customerId: true, ownerId: true, type: true, title: true, content: true, createdAt: true, dup: { select: { followUpId: true } }, projectNode: { select: { node: true, withProjectCreate: true } } },
    })),
    读占位词(),
  ]);
  const [附件们, 没通] = await Promise.all([读沟通附件们(沟通们.map((f) => f.id), 词), 没联系上的沟通(沟通们.map((f) => f.id))]);
  // 建档向导 / 只建客户 / 客户页新建项目带出的首条沟通和别的沟通同一把尺（E-843）：有效即算「已跟进」，无效的才照样提醒、转走
  const 跟过 = new Set(沟通们.filter((f) => !没通.has(f.id) && !不是沟通的类型.includes(f.type) && !f.title.startsWith(同号标题) && 是有效沟通({ ...f, 附件: 附件们.get(f.id) }, f.projectNode?.node, 词)).map((f) => `${f.customerId}|${f.ownerId}`));
  return new Set(们.filter((p) => 跟过.has(`${p.customerId}|${p.ownerId}`)).map((p) => p.id));
}

/**
 * 按分配（含历史）的有效沟通：基准之后（严格晚于）挂在这条项目上、记录人是负责人本人（11-20 用户定）、是有效沟通（同另两处）、
 * 不是建的人建档时随手记的（销售自建时这条照样会被 负责人跟过的 算上、链停下：负责人本人记过 = 不是首次沟通）
 */
export async function 分配后沟通过的(们: readonly { id: string; ownerId: string; creatorId: string; createdAt: Date; 基: Date }[]): Promise<Set<string>> {
  if (!们.length) return new Set();
  const 最早 = new Date(Math.min(...们.map((p) => p.基.getTime())));
  const [挂的, 词] = await Promise.all([
    分段查(们, (段) => prisma.followUpProject.findMany({
      where: {
        projectId: { in: 段.map((p) => p.id) },
        followUp: { createdAt: { gt: 最早 }, deletedAt: null, ownerId: { in: [...new Set(段.map((p) => p.ownerId))] } },
      },
      select: { projectId: true, node: true, withProjectCreate: true, followUp: { select: { id: true, type: true, title: true, content: true, createdAt: true, ownerId: true, dup: { select: { followUpId: true } } } } },
    })),
    读占位词(),
  ]);
  const [附件们, 没通] = await Promise.all([读沟通附件们(挂的.map((f) => f.followUp.id), 词), 没联系上的沟通(挂的.map((f) => f.followUp.id))]);
  const 项目of = new Map(们.map((p) => [p.id, p]));
  // node 的否定放内存滤（是有效沟通 里已判 节点 !== 同号节点）：大 IN 带否定 Prisma 6 拆不开、报 P2029
  return new Set(挂的.filter(({ projectId, node, withProjectCreate, followUp: f }) => {
    const p = 项目of.get(projectId);
    // E-843：建档首条按有效判（不再一律不算）；它常比计时起点早几十毫秒，下限放宽 建档随手记秒
    return !!p && !没通.has(f.id) && f.ownerId === p.ownerId && f.createdAt.getTime() > p.基.getTime() - (withProjectCreate ? 建档随手记秒 * 1000 : 0) && 是有效沟通({ ...f, 附件: 附件们.get(f.id) }, node, 词);
  }).map((f) => f.projectId));
}

/** 首页待办的一条超时：按分配 = 没填指定回复时间的（分配于 = 链上这一位的计时起点：第一位是分配时刻，轮转来的是他接手那刻），文案不写「指定回复时间」 */
export type 我超时的 = { id: string; name: string; replyStartAt: Date | null; replyEndAt: Date | null; 按分配: boolean; 分配于: Date | null; 转走于: Date | null; /** 在停表中（关了接收 / 请假 / 暂停）：没有转走时刻，首页只写「停表中」（T-0423 审后①） */ 停表中?: true };

/** 首页待办：我手上发过超时提醒、还没记有效沟通的（链还在走）。判定全在 我超时未跟进们（批量版），这里只传一个人 */
export async function 我超时未跟进的(userId: string): Promise<我超时的[]> {
  return (await 我超时未跟进们([userId])).get(userId) ?? [];
}

/**
 * 批量版：一组负责人一次判完。公共查询（公司自定日、生效时刻、待审批、项目、有效沟通、组织、换人记录）各跑一次，再按负责人在内存分开；
 * 判定逻辑只此一份（单人版也走这里），查询数不随人数涨（数据页签「超时未跟」列用，30 人不再各发一轮约 8 个查询）
 */
export async function 我超时未跟进们(userIds: readonly string[]): Promise<Map<string, 我超时的[]>> {
  const 出 = new Map<string, 我超时的[]>();
  const 人们 = [...new Set(userIds)];
  if (!人们.length || !有规矩("跟进") || !(await 超时自动转开着())) return 出;
  await 刷新公司自定日();
  // 生效时刻以前起的链不标（下一遍扫会停掉；扫之前那一分钟也别标出来）
  const 现在 = new Date();
  const 生效 = await 超时转生效时刻(现在);
  const 挂 = await 待审批的项目ids(prisma); // E-615（项目只归一个负责人，不分人查一次即可）：待审批放回的线索退出超时，首页不挂「已超时」
  const 挂集 = new Set(挂); // 待审批的在内存里滤，不进 SQL 的 notIn（待审批数不定）
  const 链条件 = { phase: "线索", result: null, pooledAt: null, awaitAssignAt: null, customer: { pool: null } } as const, 链在走 = { stoppedAt: null, anchorAt: { gte: 生效 } } as const;
  // 顺延提醒过的：链行上可能还没有提醒记号，单独按项目带出来
  const 顺延开 = await 规则开着("没联系上顺延");
  const 顺延提醒过 = 顺延开 ? (await 分段查(人们, (段) => prisma.entNoReach.findMany({ where: { ownerId: { in: 段 }, deferred: true, endedAt: null, remindedAt: { not: null } }, select: { projectId: true } }))).map((r) => r.projectId) : [];
  const 查 = [
    ...await 分段查(人们, (段) => prisma.project.findMany({ where: { ownerId: { in: 段 }, ...链条件, replyOverdue: { is: { ...链在走, overdueAt: { not: null } } } }, select: 链上列 })),
    ...await 分段查(顺延提醒过, (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...链条件, replyOverdue: { is: 链在走 } }, select: 链上列 })),
  ];
  const 们: 链行[] = [...new Map(查.map((p) => [p.id, p])).values()].filter((p) => !挂集.has(p.id) && p.replyOverdue?.holderId === p.ownerId);
  if (!们.length) return 出;
  // 填了指定回复时间的按它；没填的按链上记的基准（分配时刻）
  // 指定回复时间和链上的基准对不上 = 历史数据起算进的链（指定回复时间早就过了），同按分配
  const 带基 = 们.map((p) => {
    const 定 = 超时基准(p);
    const 按分配 = !定 || 定.getTime() !== p.replyOverdue!.anchorAt.getTime();
    return { ...p, 基: 按分配 ? p.replyOverdue!.anchorAt : 定!, 按分配 };
  });
  const [回了, org, 记录, 钟] = await Promise.all([
    记过有效沟通的(带基),
    读组织于(prisma), 换人记录of(们, 往回看起点(现在, 分配起链往回看天 + 1)),
    读周末钟(现在),
  ]);
  // 驳回后重新计时：重计起点晚于链基准的，下一遍扫会整行重来，首页先不挂（同 链上的）
  const 顺延们 = 顺延开 ? await 有效顺延们(们, 现在) : new Map<string, 顺延行>();
  const 约们 = new Map(带基.map((p) => [p.id, 还算顺延(顺延们.get(p.id), new Date(Math.max(p.replyOverdue!.since.getTime(), 超时基准(p)?.getTime() ?? 0)))]));
  const 余 = 带基.filter((p) => !回了.has(p.id) && !((记录.重计of?.get(p.id)?.getTime() ?? 0) > p.replyOverdue!.anchorAt.getTime())
    && (!!p.replyOverdue!.overdueAt || !!约们.get(p.id)?.remindedAt)); // 提醒过任一次 = 已超时
  // 会不会转（同 可转of：市场自留只提醒不转、没人可转）：用上面已读的分配记录 / 留痕在内存里判，不逐条查库
  const 可转们 = new Set(余.filter((p) => 可转内存(org, p, 记录)).map((p) => p.id));
  const 满们 = new Set<string>();
  const 可转ids = [...可转们];
  for (let i = 0; i < 可转ids.length; i += 400) {
    const 段 = await prisma.projectNodeLog.groupBy({
      by: ["projectId"],
      where: { projectId: { in: 可转ids.slice(i, i + 400) }, kind: "transfer", userId: 系统.id, reason: { contains: 超时自动转理由 } },
      _count: true,
    });
    for (const g of 段) if (g._count >= 自动转上限) 满们.add(g.projectId);
  }
  const 停起 = await (await import("./stop-clock-settings")).读停表接管(现在, true);
  for (const p of 余) {
    const 约 = 约们.get(p.id);
    // 多给半小时的（T-1815）：链照自己的钟，转走时刻指向加时后那一刻；那次提醒发过的，链当成走到最后一步
    const 行 = { ...p.replyOverdue!, ...顺延记号(约, p.按分配, p.replyOverdue!.overdueAt, p.replyOverdue!.overdue2At) };
    const 按分配 = p.按分配, 照常 = 被指定者照常(p, 行.since, 行.anchorAt);
    const 停r = 停起 && 行.overdueAt && 可转们.has(p.id) && !满们.has(p.id)
      ? await (await import("./stop-clock-settings")).停表该做(p.ownerId, { 按分配, since: 行.since, overdueAt: 行.overdueAt, overdue2At: 行.overdue2At, 夜里照常: 照常 }, 现在, 停起, true)
      : null;
    const 停转走 = 停r?.收回 ?? null;
    const 停着 = !!停r && !停r.收回; // 接管了、走不满 = 停表中，不给转走时刻（不回落到旧算法的时刻）
    const 条: 我超时的 = {
      id: p.id, name: p.name, replyStartAt: p.replyStartAt, replyEndAt: p.replyEndAt, 按分配: p.按分配, 分配于: p.按分配 ? p.replyOverdue!.since : null,
      // 转满 3 次的不会再转走：不带「转走」截止（P-转-48）
      转走于: 行.overdueAt && 可转们.has(p.id) && !满们.has(p.id) && !停着 ? (约 ? 在途算(行.since, () => 顺延后收回于(按分配, 约.remindedAt ?? 约.callbackAt, 照常, 按分配 && 首条口径(钟, p.ownerId, { since: 行.since, overdueAt: 行.overdueAt, overdue2At: 行.overdue2At }).休息日照常)) : 停转走 ?? 在途算(行.since, () => 按分配 ? 首条转出到期({ overdueAt: 行.overdueAt!, overdue2At: 行.overdue2At }, 首条口径(钟, p.ownerId, { since: 行.since, overdueAt: 行.overdueAt, overdue2At: 行.overdue2At }).休息日照常) : 超时转出到期(行.overdueAt!, 照常))) : null,
    };
    if (停着) 条.停表中 = true;
    出.set(p.ownerId, [...(出.get(p.ownerId) ?? []), 条]);
  }
  return 出;
}

/**
 * E-843：附件是沟通保存后才传的——录音 / 通话记录 / 聊天记录文件落库后，这条沟通（现负责人本人记的、挂在计时链上的项目）可能刚变成有效：
 * 重算一次，算有效的当场停表（链行写 stoppedAt，和扫一遍里「回了」同一处理），不等下一分钟的扫描。出任何错都吞掉（附件已存，不能把上传说成失败）
 * 恢复 = true（删附件那条路径传）：这条沟通删完附件以后不再有效，而链是在这条沟通写下之后才停的、负责人在这位客户上也没有别的有效沟通、项目还在线索阶段手上：
 * 把链恢复计时（清停表，起点重置到现在，从头 30 分钟提醒、60 分钟再提醒、90 分钟收回；不拿删之前已走过的时长去提前收回）
 */
export async function 附件落库后重算停表(followUpId: string, 现在: Date = new Date(), 恢复 = false): Promise<boolean> {
  try {
    if (!有规矩("跟进") || !(await 超时自动转开着())) return false;
    const 词 = await 读占位词();
    if (!词.首条) return false;
    return await 看全部(async () => {
      const f = await prisma.followUp.findUnique({
        where: { id: followUpId },
        select: { ownerId: true, type: true, title: true, content: true, createdAt: true, deletedAt: true, dup: { select: { followUpId: true } }, projectNode: { select: { node: true, projectId: true } } },
      });
      // 「没联系上」的沟通传上通话记录也不算有效：不停表
      if (!f || f.deletedAt || !f.projectNode || (await 没联系上的沟通([followUpId])).size) return false;
      const 附 = (await 读沟通附件们([followUpId], 词)).get(followUpId);
      const 有效 = 是有效沟通({ ...f, 附件: 附 }, f.projectNode.node, 词);
      const projectId = f.projectNode.projectId;
      if (!有效) return 恢复 ? await 恢复计时链(f, projectId, 现在) : false;
      if (!附) return false;
      const 行 = await prisma.entReplyOverdue.findUnique({ where: { projectId }, select: { holderId: true, stoppedAt: true, since: true } });
      if (!行 || 行.stoppedAt || 行.holderId !== f.ownerId || f.createdAt.getTime() < 行.since.getTime() - 建档随手记秒 * 1000) return false;
      const 停上 = (await prisma.entReplyOverdue.updateMany({ where: { projectId, holderId: f.ownerId, stoppedAt: null }, data: { stoppedAt: 现在 } })).count === 1; if (停上) await 结束顺延([projectId], 现在); return 停上;
    });
  } catch (e) {
    console.error(`[首条有效] ${followUpId} 附件落库后重算停表失败，等下一遍扫描`, e);
    return false;
  }
}

async function 恢复计时链(f: { ownerId: string; createdAt: Date }, projectId: string, 现在: Date): Promise<boolean> {
  const 行 = await prisma.entReplyOverdue.findUnique({ where: { projectId }, select: { anchorAt: true, holderId: true, stoppedAt: true } });
  // 链没停 / 持有人已不是记这条的人 / 链是在这条沟通写下之前就停了（别的原因停的）：不碰
  if (!行?.stoppedAt || 行.holderId !== f.ownerId || 行.stoppedAt.getTime() < f.createdAt.getTime()) return false;
  const p = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerId: true, customerId: true, creatorId: true, createdAt: true, replyStartAt: true, replyEndAt: true, phase: true, result: true, pooledAt: true, awaitAssignAt: true, deletedAt: true, customer: { select: { pool: { select: { customerId: true } } } } },
  });
  if (!p || p.ownerId !== f.ownerId || p.phase !== "线索" || p.result || p.pooledAt || p.awaitAssignAt || p.deletedAt || p.customer.pool) return false;
  if ((await 待审批的项目ids(prisma)).includes(projectId)) return false;
  const 定 = 超时基准(p);
  const 按分配 = !定 || 定.getTime() !== 行.anchorAt.getTime();
  // 负责人在这位客户上还有别的有效沟通（含这条之外的、之前的）：链照旧停着
  if ((await 记过有效沟通的([{ ...p, 基: 按分配 ? 行.anchorAt : 定!, 按分配 }])).has(projectId)) return false;
  return (await prisma.entReplyOverdue.updateMany({
    where: { projectId, holderId: f.ownerId, stoppedAt: { not: null } },
    data: { stoppedAt: null, since: 现在, overdueAt: null, overdue2At: null },
  })).count === 1;
}
