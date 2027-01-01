"use client";

import { 业务页签名 } from "@/lib/business-tab-name";
import { useSaved } from "@/lib/settings-draft";
import { CardSave } from "@/components/settings/SaveBar";
import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { Button, Form } from "antd";
import type { BusinessConfig, BusinessTemplate } from "@/lib/business-config";
import { BUSINESS_PRESETS, RELABELABLE_STATUSES, 表单公海天数, 模版预设, 状态名问题, 阶段名问题 } from "@/lib/business-config";
import { OPP_STAGES } from "@/lib/constants";
import { saveBusinessSettings } from "@/actions/member-admin-actions";
import { DemoDataSection } from "@/components/EmptyState";
import { useSettingsNote } from "@/components/settings/InlineNote";
import { 动作出错话 } from "@/lib/stale-deploy";
import { useDirtyMark } from "@/lib/settings-dirty";
import SaveButton from "@/components/SaveButton";
import BizPresets from "./seg/BizPresets";
import BizBasics from "./seg/BizBasics";
import BizOptions from "./seg/BizOptions";
import BizLabels from "./seg/BizLabels";

/**
 * 业务配置：把「客户 / 公司 / 职位 / 行业」这些措辞交给用户自己定。
 * 数据库列名与状态存储值都不动，改的只是显示与 AI 的语境。
 *
 * 顶上那几个预设是**填表的快捷方式**，不是一个新的配置项：点一下把整组字段填好，
 * 之后每一项照样能自己改，也要自己点保存。默认那套是通用销售，教培招生和外贸出口各是一套。
 */
export default function BusinessSettingsTab({ value, 多人 = false, 企业版 = false }: {
  value: BusinessConfig;
  /** 在职的不止一个人：才摆公海那一项 */
  多人?: boolean;
  /** 企业版网页端：项目就在这台服务器上、全团队共用，不说「只存在建它的那台电脑上」（验收 #7） */
  企业版?: boolean;
}) {
  const router = useRouter();
  // 不弹顶部提示（原型 g.save / g.notice）：成没成写在这一块底部的就地小条（InlineNote，出错 role=alert）
  const [就地, 提示条] = useSettingsNote();
  const [form] = Form.useForm<BusinessConfig>();
  const template = Form.useWatch("template", form) ?? value.template;
  const school = Form.useWatch(["fields", "school"], form) ?? value.fields.school;
  const examples = BUSINESS_PRESETS[template === "general" && school === "院校" ? "教培招生" : 模版预设[template as BusinessTemplate]];
  const 旧状态有冲突 = Object.keys(状态名问题(value)).length > 0;
  /**
   * 刚套上、还没保存的那一套（审查 D7）。原来点预设只飘过一句提示，保存键在长表单最底下，
   * 界面上看不出「这些改动还没生效」。现在就在预设那一行说，保存 / 放弃也在那一行
   */
  const [套了, set套了] = useState<string | null>(null);
  // 人改过格子才传 disabled=false（保存键没改时仍可点）。套用预设走 setFieldsValue，不进 onValuesChange，靠下面那颗单独的保存键
  const [动过, set动过] = useState(false);
  // 改一下记一次：存的途中又改了的，存完仍算没保存
  const [底, 记存] = useSaved(value);
  const 改次 = useRef(0);
  // 表单里的字是从哪份改起的：存的时候带上，别人刚改的项不盖掉（T-1594）
  const 看到Ref = useRef(value);
  // 「没保存上」那句：一改格子就收起，键马上变回「保存」
  const 收错 = useRef<(() => void) | null>(null);
  const 改过 = () => { 改次.current += 1; set动过(true); 收错.current?.(); };
  // 业务简介的草稿在 seg/BizBasics 里接（长文本框在那），保存成功时把次数加一
  const [已存, set已存] = useState({ 次: 0, 简介: "" });
  const 弃稿Ref = useRef(() => {});

  /**
   * 保存（原型 g.save）：成没成显示在保存键里（SaveButton：转圈 → ✓ 已保存 / 没保存上 + 原因浮在键上），不再写一句「已保存，全站措辞已更新」；
   * 格子没填对：键上写原因，格子标红。顺带补了来源的那一句是额外的结果，还写在底部就地小条
   */
  async function onSave(): Promise<{ ok: boolean; error?: string }> {
    const 起次 = 改次.current;
    const v = await form.validateFields().catch(() => null);
    if (!v) return { ok: false, error: "有几格没填对，看标红的那几格" };
    const 状态错误 = 状态名问题(v);
    if (Object.keys(状态错误).length) {
      form.setFields(Object.entries(状态错误).map(([key, error]) => ({ name: ["statusLabels", key], errors: [error] })));
      return { ok: false, error: Object.values(状态错误)[0] };
    }
    const 阶段错误 = 阶段名问题(v);
    if (Object.keys(阶段错误).length) {
      form.setFields(Object.entries(阶段错误).map(([key, error]) => ({ name: ["stageLabels", key], errors: [error] })));
      return { ok: false, error: Object.values(阶段错误)[0] };
    }
    const 交值 = structuredClone(form.getFieldsValue(true)) as Partial<BusinessConfig>;
    // 摆着这一项时清空 = 不开（存 0）；没摆时表单里没有它，照原值存回去，别悄悄关掉（表单公海天数，T-044 有用例）
    try {
      // 项目模式同理：没摆（一个人用）时照原值存回去
      // 企业版不摆模版、公海天数、项目模式、两组显示名：模版和开关服务端锁住，两组显示名照原值存回去，别被空表单清掉
      const 看 = 看到Ref.current;
      const 交: BusinessConfig =
        企业版
          ? { ...看, ...v, template: "general", poolDays: 0, projectMode: true, statusLabels: 看.statusLabels, stageLabels: 看.stageLabels ?? {} }
          : { ...v, poolDays: 表单公海天数(v.poolDays, 多人, value.poolDays), projectMode: 多人 ? v.projectMode === true : value.projectMode };
      const res = await saveBusinessSettings(交, 看);
      if (!res.ok) return res;
      记存(企业版 && res.值 ? res.值 : { ...底, ...交值 });
      看到Ref.current = 交;
      // 起始值记成存上去的那份：存的那会儿又打了字的不盖表单，草稿里留着后打的
      const 存上 = 改次.current === 起次 && 企业版 && res.值 ? res.值 : 交值;
      set已存((x) => ({ 次: x.次 + 1, 简介: 存上.brief ?? "" }));
      if (改次.current === 起次) {
        if (企业版 && res.值) {
          form.setFieldsValue(res.值);
          看到Ref.current = res.值;
        }
        set套了(null);
        set动过(false);
      }
      if (res.补了来源) 就地.success(`${res.补了来源} 位${v.customer ?? "客户"}的来源从渠道 / 线索补了过来`);
      router.refresh();
      return { ok: true };
    } catch (出错) {
      return { ok: false, error: 动作出错话(出错, "保存失败，请刷新核对后重试；当前填写内容仍保留") };
    }
  }


  /** 套用预设：只填表，不保存——人得自己看一眼再点保存，免得一次误点改掉全站措辞 */
  function 套用(名: string) {
    // 预设只管措辞：公海天数、项目模式不是措辞，不跟着变
    const 预设 = BUSINESS_PRESETS[名];
    /*
      状态叫法每一条都显式填（预设里没有的填空 = 用原名）：setFieldsValue 对嵌套对象是**合并**，
      从外贸切回通用时，通用预设里没有的「已签约 → 已下单」「已加微信 → 已建联」留在表单里一起存了（2026-10-06 F.2 走查）
    */
    const 叫法 = Object.fromEntries(RELABELABLE_STATUSES.map((k) => [k, 预设.statusLabels?.[k] ?? ""]));
    // 阶段名同理，五个都显式填：从外贸切回通用时「询盘」这套要清掉
    const 阶段叫法 = Object.fromEntries(OPP_STAGES.map((k) => [k, 预设.stageLabels?.[k] ?? ""]));
    form.setFieldsValue({ ...预设, statusLabels: 叫法, stageLabels: 阶段叫法, poolDays: form.getFieldValue("poolDays") ?? value.poolDays, projectMode: form.getFieldValue("projectMode") ?? value.projectMode });
    改次.current += 1;
    set套了(名);
  }
  function 放弃() {
    form.resetFields();
    看到Ref.current = 底;
    弃稿Ref.current();
    set套了(null);
    set动过(false);
  }

  useDirtyMark("business", 动过 || 套了 ? 1 : 0, { 名: 业务页签名, 存: onSave, 弃: 放弃 });

  return (
    <div className="set-col" style={{ paddingTop: 8 }}>
      <BizPresets 企业版={企业版} value={value} 套了={套了} 套用={套用} onSave={onSave} 放弃={放弃} />
      <Form form={form} layout="vertical" initialValues={底} onValuesChange={改过}>
        <BizBasics 企业版={企业版} 多人={多人} value={底} 已存={已存} 套用={套用} 带回改了={改过} 弃稿Ref={弃稿Ref} />
        <BizOptions examples={examples} />
        <BizLabels 企业版={企业版} 旧状态有冲突={旧状态有冲突} />

        {!企业版 && <Button data-set-id="business.act.businesssettingstab2" type="text" style={{ marginRight: 8 }} onClick={() => 套用("通用销售")}>恢复默认</Button>}
        <CardSave><SaveButton disabled={动过 ? false : undefined} 做={onSave} 收错={收错}>保存</SaveButton></CardSave>
        {提示条}
      </Form>

      {/*
        演示数据的入口。**在这之前它只长在空状态里**——灌完之后列表不空了，
        那个卡片就再也不出现，于是「清除」成了一条走不到的路：灌过的人只能删库文件。
        摆在这一栏是因为它和业务配置是同一类事：都是「这个库长什么样」，都只有管理员能动。
        整栏出不出现由 DemoDataSection 自己判断——桌面端不给灌，那边连标题都不该有。
      */}
      {!企业版 && <DemoDataSection />}
    </div>
  );
}
