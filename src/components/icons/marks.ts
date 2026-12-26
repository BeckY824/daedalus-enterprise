"use client";

/** 勾、叉、加减、状态圈 */
import { 件 } from "./base";

const 圆 = "M12 3.5a8.5 8.5 0 1 0 0 17a8.5 8.5 0 1 0 0-17";
const 实圆 = "M12 2.5a9.5 9.5 0 1 0 0 19a9.5 9.5 0 1 0 0-19Z";

export const CheckOutlined = /*#__PURE__*/ 件("check", "M5 12.5l3.8 3.8q.9.9 1.8 0L19 8");
export const CloseOutlined = /*#__PURE__*/ 件("close", "M6.5 6.5l11 11M17.5 6.5l-11 11");
export const PlusOutlined = /*#__PURE__*/ 件("plus", "M12 5v14M5 12h14");
export const MinusOutlined = /*#__PURE__*/ 件("minus", "M5 12h14");
export const EllipsisOutlined = /*#__PURE__*/ 件("ellipsis", "M5 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M11.5 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M18 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0");
export const MoreOutlined = /*#__PURE__*/ 件("more", "M11.5 5.5a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M11.5 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M11.5 18.5a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0");
export const HolderOutlined = /*#__PURE__*/ 件("holder", "M8.5 6a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M8.5 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M8.5 18a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M14.5 6a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M14.5 12a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0M14.5 18a.5.5 0 1 0 1 0a.5.5 0 1 0-1 0");
export const MenuOutlined = /*#__PURE__*/ 件("menu", "M4.5 6.5h15M4.5 12h15M4.5 17.5h15");
export const BarsOutlined = /*#__PURE__*/ 件("bars", "M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.01M4.5 12h.01M4.5 17.5h.01");
export const LoadingOutlined = /*#__PURE__*/ 件("loading", "M12 3.5a8.5 8.5 0 1 0 8.5 8.5");
export const CheckCircleOutlined = /*#__PURE__*/ 件("check-circle", `${圆}M8 12.2l2.3 2.3q.7.7 1.4 0L16 10.2`);
export const CheckCircleFilled = /*#__PURE__*/ 件("check-circle", `${实圆}M7.9 11.2a1 1 0 0 0-1.4 1.4l2.8 2.8a1.4 1.4 0 0 0 2 0l6-6a1 1 0 0 0-1.4-1.4l-5.6 5.600Z`, true);
export const CloseCircleFilled = /*#__PURE__*/ 件("close-circle", `${圆}M9 9l6 6M15 9l-6 6`);
export const MinusCircleOutlined = /*#__PURE__*/ 件("minus-circle", `${圆}M8 12h8`);
export const StopOutlined = /*#__PURE__*/ 件("stop", `${圆}M6 6l12 12`);
export const ExclamationCircleOutlined = /*#__PURE__*/ 件("exclamation-circle", `${圆}M12 7.5v5.5M12 16.4v.01`);
export const ExclamationCircleFilled = /*#__PURE__*/ 件("exclamation-circle", `${圆}M12 7.5v5.5M12 16.4v.01`);
export const InfoCircleOutlined = /*#__PURE__*/ 件("info-circle", `${圆}M12 11v5.5M12 7.6v.01`);
export const InfoCircleFilled = /*#__PURE__*/ 件("info-circle", `${圆}M12 11v5.5M12 7.6v.01`);
export const QuestionCircleOutlined = /*#__PURE__*/ 件("question-circle", `${圆}M9.5 9.5a2.5 2.5 0 1 1 3.6 2.200q-1.1.6-1.1 1.800M12 16.800v.01`);
export const WarningOutlined = /*#__PURE__*/ 件("warning", "M10.3 4.8a2 2 0 0 1 3.4 0l7.1 12.2a2 2 0 0 1-1.7 3H4.900a2 2 0 0 1-1.7-3ZM12 9.500v4M12 16.800v.01");
export const WarningFilled = /*#__PURE__*/ 件("warning", "M10.3 4.8a2 2 0 0 1 3.4 0l7.1 12.2a2 2 0 0 1-1.7 3H4.900a2 2 0 0 1-1.7-3ZM12 9.500v4M12 16.800v.01");
const 星 = "M11.1 4.2a1 1 0 0 1 1.8 0l2.1 4.4 4.8.7a1 1 0 0 1 .6 1.700l-3.500 3.400.8 4.800a1 1 0 0 1-1.500 1.100L12 18l-4.200 2.300a1 1 0 0 1-1.500-1.100l.8-4.800L3.600 11a1 1 0 0 1 .6-1.700L9 8.600Z";
export const StarOutlined = /*#__PURE__*/ 件("star", 星);
export const StarFilled = /*#__PURE__*/ 件("star", 星, true);
const 盾 = "M10.900 3.400a3 3 0 0 1 2.200 0l5.500 2.100a1.500 1.500 0 0 1 .9 1.400V11c0 4.800-3 8-7.500 10-4.500-2-7.500-5.200-7.500-10V6.900a1.500 1.500 0 0 1 .9-1.400Z";
export const SafetyCertificateOutlined = /*#__PURE__*/ 件("safety-certificate", `${盾}M8.500 12l2.300 2.300q.7.7 1.400 0L15.800 10`);
export const SafetyCertificateFilled = /*#__PURE__*/ 件("safety-certificate", `${盾}M8.400 11a1 1 0 0 0-1.400 1.400l2.800 2.800a1.400 1.400 0 0 0 2 0l5.5-5.500a1 1 0 0 0-1.400-1.400l-5.100 5.100Z`, true);
