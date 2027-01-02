"use client";

import { useEffect, useImperativeHandle, type RefObject } from "react";
import { Col, Form, Input, InputNumber, Segmented, Row, Select, Switch } from "antd";
import type { BusinessConfig, BusinessTemplate } from "@/lib/business-config";
import { DEFAULT_BUSINESS, 模版预设, statusLabel } from "@/lib/business-config";
import { 币种选项 } from "@/lib/currency";
import { useFormDraft } from "@/components/FormDraft";

export default function BizBasics({ 企业版, 多人, value, 已存, 套用, 带回改了, 弃稿Ref }: { 企业版: boolean; 多人: boolean; value: BusinessConfig; 已存: { 次: number; 简介: string }; 套用: (名: string) => void; 带回改了: () => void; 弃稿Ref: RefObject<() => void> }) {
  // 业务简介（一段话、500 字）打了没存的留草稿（复盘第 1 类：刷新、发版后带回）；别的格子是短名字，不留。外层每保存成功一次把 已存.次 加一、带上交上去的简介：存的那会儿又打的字照样留草稿
  const form = Form.useFormInstance<BusinessConfig>();
  const brief = Form.useWatch("brief", form) ?? value.brief ?? "";
  const 稿 = useFormDraft({ 键: "业务设置:简介", 值: { brief }, 带回: (v) => { if (v.brief === undefined) return; form.setFieldsValue({ brief: v.brief }); if (v.brief !== (value.brief ?? "")) 带回改了(); } }); // setFieldsValue 不进 onValuesChange，带回的未存字要自己算改过
  useEffect(() => { if (已存.次 > 0) 稿.存好接着填({ brief: 已存.简介 }); }, [已存, 稿.存好接着填]);
  const { 删稿 } = 稿;
  useImperativeHandle(弃稿Ref, () => 删稿, [删稿]);
  return (
    <>
        <Row gutter={16}>
          {!企业版 && <Col xs={24} sm={12}>
            <Form.Item
              name="template"
              label="模版"
              extra="外贸模版换成询盘、报价、寄样这套叫法，默认美元；每一项都能在下面再改。"
            >
              {/*
                换模版 = 套用那个模版的预设（2026-10-05）：原来只改这一格，订单、国家这些出来了，职位、来源、阶段叫法却还是原来那套，
                「已签约」也不改叫「已下单」——要人再去点「套用预设」才齐。现在一点就整组填好，和点预设一样还要「保存」才生效
              */}
              <Segmented data-set-id="business.template"
                aria-label="套用预设"
                options={[{ value: "general", label: "通用" }, { value: "trade", label: "外贸" }]}
                onChange={(v) => 套用(模版预设[v as BusinessTemplate])}
              />
            </Form.Item>
          </Col>}
          <Col xs={24} sm={12}>
            <Form.Item name="currency" label="本位币" extra="新建项目 / 签约时默认选它；已经填好的金额不跟着变。" rules={[{ required: true, message: "选一个" }]}>
              <Select data-set-id="business.currency" showSearch optionFilterProp="label" options={币种选项()} style={{ maxWidth: 260 }} />
            </Form.Item>
          </Col>
        </Row>
        {多人 && !企业版 && (
          <Form.Item
            name="poolDays"
            label="自动放进公海"
            extra={`多少天没跟进就自动放进公海，谁都能领；${statusLabel(value, "已签约")}、${statusLabel(value, "已流失")}的不放。填 0 不开。团队同步时全团队一份。`}
          >
            <InputNumber data-set-id="business.autopool" min={0} max={365} precision={0} suffix="天" style={{ width: 140 }} />
          </Form.Item>
        )}
        {多人 && !企业版 && (
          <Form.Item
            name="projectMode"
            label="项目模式"
            valuePropName="checked"
            extra={`打开后侧栏多一项「项目」，新建${value.customer}、线索、商机改走建档向导，一单生意从线索到交付记在一个项目里；已有的线索、商机、订单照旧。开关全团队一份；${
              企业版
                ? "项目存在这台服务器上，全团队都看得到，公海里的项目按规则领取。"
                : "项目本身暂时只存在建它的那台电脑上，还不在团队里同步，同事那边看不到、也领不到公海里的项目。手机端暂时还按原来的方式新建。"
            }`}
          >
            <Switch data-set-id="business.project_mode" />
          </Form.Item>
        )}
        {/* 带回了草稿：那一行摆在业务简介上面（Form.Item 带 name 只能包一个输入框） */}
        {稿.提示}
        <Form.Item
          name="brief"
          label="业务简介"
          /* 右下角那个字数是绝对定位的，会压在 extra 这段说明上，靠 .field-count 让出一行 */
          className="field-count"
          extra={`一段话：你们卖什么、客户是谁、怎么成交。会注入全部 AI 功能的提示词，改这一段，速记、${企业版 ? "智能总结" : "简报"}、问数据、唤醒与邀请话术全部跟着换语境。`}
          rules={[{ required: true, message: "请写一段业务简介" }, { max: 500, message: "500 字以内" }]}
        >
          <Input.TextArea data-set-id="business.intro" rows={3} showCount maxLength={500} />
        </Form.Item>

        <Row gutter={16}>
          <Col xs={24} sm={6}>
            <Form.Item name="customer" label="客户叫什么" extra="如：客户 / 学员 / 会员" rules={[{ required: true, message: "必填" }, { max: 6, message: "6 字以内" }]}>
              <Input data-set-id="business.customer" placeholder={DEFAULT_BUSINESS.customer} />
            </Form.Item>
          </Col>
          <Col xs={8} sm={6}>
            <Form.Item name={["fields", "school"]} label="档案字段 1" extra="默认「公司」" rules={[{ required: true, message: "必填" }, { max: 6, message: "6 字以内" }]}>
              <Input data-set-id="business.field1" />
            </Form.Item>
          </Col>
          <Col xs={8} sm={6}>
            <Form.Item name={["fields", "grade"]} label="档案字段 2" extra="默认「职位」，是下拉选项" rules={[{ required: true, message: "必填" }, { max: 6, message: "6 字以内" }]}>
              <Input data-set-id="business.field2" />
            </Form.Item>
          </Col>
          <Col xs={8} sm={6}>
            <Form.Item name={["fields", "major"]} label="档案字段 3" extra="默认「行业」" rules={[{ required: true, message: "必填" }, { max: 6, message: "6 字以内" }]}>
              <Input data-set-id="business.field3" />
            </Form.Item>
          </Col>
        </Row>
    </>
  );
}
