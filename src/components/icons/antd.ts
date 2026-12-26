"use client";

/**
 * antd 组件里自带的图标（下拉箭头、日期、关闭、分页、排序、勾……）：换掉 @ant-design/icons-svg 里那份画法。
 * es / lib 两套组件引的都是 lib/asn 的同一个对象，改一处 next 构建、vitest、esbuild 打包都生效，不用配别名。AntdConfig 引一次即可
 */
import CloseOutlined原 from "@ant-design/icons-svg/lib/asn/CloseOutlined";
import CloseCircleFilled原 from "@ant-design/icons-svg/lib/asn/CloseCircleFilled";
import LoadingOutlined原 from "@ant-design/icons-svg/lib/asn/LoadingOutlined";
import RightOutlined原 from "@ant-design/icons-svg/lib/asn/RightOutlined";
import LeftOutlined原 from "@ant-design/icons-svg/lib/asn/LeftOutlined";
import DownOutlined原 from "@ant-design/icons-svg/lib/asn/DownOutlined";
import UpOutlined原 from "@ant-design/icons-svg/lib/asn/UpOutlined";
import ExclamationCircleFilled原 from "@ant-design/icons-svg/lib/asn/ExclamationCircleFilled";
import CheckCircleFilled原 from "@ant-design/icons-svg/lib/asn/CheckCircleFilled";
import InfoCircleFilled原 from "@ant-design/icons-svg/lib/asn/InfoCircleFilled";
import EllipsisOutlined原 from "@ant-design/icons-svg/lib/asn/EllipsisOutlined";
import SearchOutlined原 from "@ant-design/icons-svg/lib/asn/SearchOutlined";
import CheckOutlined原 from "@ant-design/icons-svg/lib/asn/CheckOutlined";
import CalendarOutlined原 from "@ant-design/icons-svg/lib/asn/CalendarOutlined";
import ClockCircleOutlined原 from "@ant-design/icons-svg/lib/asn/ClockCircleOutlined";
import SwapRightOutlined原 from "@ant-design/icons-svg/lib/asn/SwapRightOutlined";
import SwapOutlined原 from "@ant-design/icons-svg/lib/asn/SwapOutlined";
import DoubleLeftOutlined原 from "@ant-design/icons-svg/lib/asn/DoubleLeftOutlined";
import DoubleRightOutlined原 from "@ant-design/icons-svg/lib/asn/DoubleRightOutlined";
import CaretUpOutlined原 from "@ant-design/icons-svg/lib/asn/CaretUpOutlined";
import CaretDownOutlined原 from "@ant-design/icons-svg/lib/asn/CaretDownOutlined";
import CaretDownFilled原 from "@ant-design/icons-svg/lib/asn/CaretDownFilled";
import FilterFilled原 from "@ant-design/icons-svg/lib/asn/FilterFilled";
import EyeOutlined原 from "@ant-design/icons-svg/lib/asn/EyeOutlined";
import EyeInvisibleOutlined原 from "@ant-design/icons-svg/lib/asn/EyeInvisibleOutlined";
import BarsOutlined原 from "@ant-design/icons-svg/lib/asn/BarsOutlined";
import WarningFilled原 from "@ant-design/icons-svg/lib/asn/WarningFilled";
import PlusOutlined原 from "@ant-design/icons-svg/lib/asn/PlusOutlined";
import MinusOutlined原 from "@ant-design/icons-svg/lib/asn/MinusOutlined";
import FileOutlined原 from "@ant-design/icons-svg/lib/asn/FileOutlined";
import PaperClipOutlined原 from "@ant-design/icons-svg/lib/asn/PaperClipOutlined";
import PictureOutlined原 from "@ant-design/icons-svg/lib/asn/PictureOutlined";
import DeleteOutlined原 from "@ant-design/icons-svg/lib/asn/DeleteOutlined";
import DownloadOutlined原 from "@ant-design/icons-svg/lib/asn/DownloadOutlined";
import CopyOutlined原 from "@ant-design/icons-svg/lib/asn/CopyOutlined";
import EditOutlined原 from "@ant-design/icons-svg/lib/asn/EditOutlined";
import EnterOutlined原 from "@ant-design/icons-svg/lib/asn/EnterOutlined";
import QuestionCircleOutlined原 from "@ant-design/icons-svg/lib/asn/QuestionCircleOutlined";
import ReloadOutlined原 from "@ant-design/icons-svg/lib/asn/ReloadOutlined";
import RotateLeftOutlined原 from "@ant-design/icons-svg/lib/asn/RotateLeftOutlined";
import RotateRightOutlined原 from "@ant-design/icons-svg/lib/asn/RotateRightOutlined";
import ZoomInOutlined原 from "@ant-design/icons-svg/lib/asn/ZoomInOutlined";
import ZoomOutOutlined原 from "@ant-design/icons-svg/lib/asn/ZoomOutOutlined";
import type { 画法 } from "./base";
import * as 新 from "./index";

type 节点 = { icon: unknown; default?: { icon: unknown } };
const 换 = (原: unknown, { d, 实 }: 画法) => {
  const 定 = ((原 as 节点).default ?? 原) as 节点;
  定.icon = {
    tag: "svg",
    attrs: { viewBox: "0 0 24 24", focusable: "false" },
    // 根上 antd 固定给 fill=currentColor，线条属性包在里层
    children: [{ tag: "path", attrs: 实 ? { d, "fill-rule": "evenodd" } : { d, fill: "none", stroke: "currentColor", "stroke-width": "1.8", "stroke-linecap": "round", "stroke-linejoin": "round" } }],
  };
};

换(CloseOutlined原, 新.CloseOutlined.画);
换(CloseCircleFilled原, 新.CloseCircleFilled.画);
换(LoadingOutlined原, 新.LoadingOutlined.画);
换(RightOutlined原, 新.RightOutlined.画);
换(LeftOutlined原, 新.LeftOutlined.画);
换(DownOutlined原, 新.DownOutlined.画);
换(UpOutlined原, 新.UpOutlined.画);
换(ExclamationCircleFilled原, 新.ExclamationCircleFilled.画);
换(CheckCircleFilled原, 新.CheckCircleFilled.画);
换(InfoCircleFilled原, 新.InfoCircleFilled.画);
换(EllipsisOutlined原, 新.EllipsisOutlined.画);
换(SearchOutlined原, 新.SearchOutlined.画);
换(CheckOutlined原, 新.CheckOutlined.画);
换(CalendarOutlined原, 新.CalendarOutlined.画);
换(ClockCircleOutlined原, 新.ClockCircleOutlined.画);
换(SwapRightOutlined原, 新.SwapRightOutlined.画);
换(SwapOutlined原, 新.SwapOutlined.画);
换(DoubleLeftOutlined原, 新.DoubleLeftOutlined.画);
换(DoubleRightOutlined原, 新.DoubleRightOutlined.画);
换(CaretUpOutlined原, 新.CaretUpOutlined.画);
换(CaretDownOutlined原, 新.CaretDownOutlined.画);
换(CaretDownFilled原, 新.CaretDownFilled.画);
换(FilterFilled原, 新.FilterFilled.画);
换(EyeOutlined原, 新.EyeOutlined.画);
换(EyeInvisibleOutlined原, 新.EyeInvisibleOutlined.画);
换(BarsOutlined原, 新.BarsOutlined.画);
换(WarningFilled原, 新.WarningFilled.画);
换(PlusOutlined原, 新.PlusOutlined.画);
换(MinusOutlined原, 新.MinusOutlined.画);
换(FileOutlined原, 新.FileOutlined.画);
换(PaperClipOutlined原, 新.PaperClipOutlined.画);
换(PictureOutlined原, 新.PictureOutlined.画);
换(DeleteOutlined原, 新.DeleteOutlined.画);
换(DownloadOutlined原, 新.DownloadOutlined.画);
换(CopyOutlined原, 新.CopyOutlined.画);
换(EditOutlined原, 新.EditOutlined.画);
换(EnterOutlined原, 新.EnterOutlined.画);
换(QuestionCircleOutlined原, 新.QuestionCircleOutlined.画);
换(ReloadOutlined原, 新.ReloadOutlined.画);
换(RotateLeftOutlined原, 新.RotateLeftOutlined.画);
换(RotateRightOutlined原, 新.RotateRightOutlined.画);
换(ZoomInOutlined原, 新.ZoomInOutlined.画);
换(ZoomOutOutlined原, 新.ZoomOutOutlined.画);
