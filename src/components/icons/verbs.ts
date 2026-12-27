"use client";

/** 动作类：搜、改、删、传、发…… */
import { 件 } from "./base";

const 镜 = "M10.500 4a6.500 6.500 0 1 0 0 13a6.500 6.500 0 1 0 0-13M15.300 15.300L20 20";
export const SearchOutlined = /*#__PURE__*/ 件("search", 镜);
export const ZoomInOutlined = /*#__PURE__*/ 件("zoom-in", `${镜}M10.500 7.800v5.4M7.800 10.500h5.4`);
export const ZoomOutOutlined = /*#__PURE__*/ 件("zoom-out", `${镜}M7.800 10.500h5.4`);
export const FilterOutlined = /*#__PURE__*/ 件("filter", "M5.500 5h13a1 1 0 0 1 .8 1.600L14.500 12.800V18a1 1 0 0 1-.6.9l-2.5 1.100a1 1 0 0 1-1.400-.9v-6.300L4.700 6.600A1 1 0 0 1 5.500 5Z");
export const FilterFilled = /*#__PURE__*/ 件("filter", FilterOutlined.画.d);
export const EditOutlined = /*#__PURE__*/ 件("edit", "M15.300 4.700a2 2 0 0 1 2.8 0l1.200 1.200a2 2 0 0 1 0 2.800L9.500 18.500 4.800 19.200l.7-4.700ZM13.500 6.500l4 4");
export const FormOutlined = /*#__PURE__*/ 件("form", "M11 4.500H6.500a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V13M17.200 4.300a1.800 1.800 0 0 1 2.500 2.500L12.500 14l-3.300.8.8-3.300Z");
export const DeleteOutlined = /*#__PURE__*/ 件("delete", "M4.500 7h15M9.500 7V5.500a1.500 1.500 0 0 1 1.500-1.500h2a1.500 1.500 0 0 1 1.500 1.500V7M6.500 7l.8 11a2 2 0 0 0 2 2h5.400a2 2 0 0 0 2-2l.8-11M10 11v5M14 11v5");
export const CopyOutlined = /*#__PURE__*/ 件("copy", "M11 8.500h6.500a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2v-7.500a2 2 0 0 1 2-2ZM15.500 8.500V6a2 2 0 0 0-2-2H6.500a2 2 0 0 0-2 2v7.500a2 2 0 0 0 2 2H9");
const 托 = "M4.500 14v4a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-4";
export const UploadOutlined = /*#__PURE__*/ 件("upload", `${托}M12 15V4M7.500 8.500L12 4l4.500 4.500`);
export const DownloadOutlined = /*#__PURE__*/ 件("download", `${托}M12 4v11M7.500 10.500L12 15l4.500-4.500`);
export const ImportOutlined = /*#__PURE__*/ 件("import", "M9 4.500h8.500a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9M4 12h11M11.500 8l4 4-4 4");
export const LogoutOutlined = /*#__PURE__*/ 件("logout", "M10 4.500H6.500a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2H10M10 12h10M16 8l4 4-4 4");
export const SendOutlined = /*#__PURE__*/ 件("send", "M4.200 5.300a1 1 0 0 1 1.400-1.200l14.500 7a1 1 0 0 1 0 1.800l-14.500 7a1 1 0 0 1-1.4-1.200L6.500 12ZM6.500 12h7");
export const ShareAltOutlined = /*#__PURE__*/ 件("share-alt", "M17 3.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M17 15.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M6.500 9.500a2.500 2.500 0 1 0 0 5a2.500 2.500 0 1 0 0-5M8.800 10.900l5.900-3.600M8.800 13.100l5.900 3.600");
export const PaperClipOutlined = /*#__PURE__*/ 件("paper-clip", "M19 11.500l-6.800 6.800a4.500 4.500 0 0 1-6.400-6.400l7.200-7.100a3 3 0 0 1 4.2 4.200l-7 7a1.500 1.500 0 0 1-2.100-2.100L14.500 7.500");
export const LockOutlined = /*#__PURE__*/ 件("lock", "M7.500 10.500h9a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-5.500a2 2 0 0 1 2-2ZM8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500M12 14.500v2");
export const UnlockOutlined = /*#__PURE__*/ 件("unlock", "M7.500 10.500h9a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-5.500a2 2 0 0 1 2-2ZM8.500 10.500V8a3.500 3.500 0 0 1 6.8-1.200M12 14.500v2");
const 眼 = "M3 12q3.500-6.500 9-6.500t9 6.500q-3.500 6.500-9 6.500T3 12ZM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6";
export const EyeOutlined = /*#__PURE__*/ 件("eye", 眼);
export const EyeInvisibleOutlined = /*#__PURE__*/ 件("eye-invisible", `${眼}M4.500 19.500l15-15`);
export const SettingOutlined = /*#__PURE__*/ 件("setting", "M10.400 3.500h3.200l.4 2.300 1.500.9 2.200-.8 1.600 2.800-1.800 1.500v1.800l1.800 1.500-1.600 2.800-2.2-.8-1.5.9-.4 2.300h-3.200l-.4-2.3-1.5-.9-2.2.8-1.600-2.800 1.800-1.500v-1.800L4.700 8.700l1.6-2.8 2.2.8 1.5-.9ZM12 9.200a2.800 2.8 0 1 0 0 5.600a2.800 2.8 0 1 0 0-5.600");
export const ThunderboltOutlined = /*#__PURE__*/ 件("thunderbolt", "M13.200 3.500L6 13q-.5.800.5.800H11l-.8 6.200q0 .8.6.1L18 10.500q.5-.8-.5-.8H13l.8-5.900q0-.9-.6-.3Z");
export const ApiOutlined = /*#__PURE__*/ 件("api", "M4 20l3.500-3.500M7 11l6 6-1.200 1.200a4.200 4.2 0 0 1-6-6ZM11 7l6 6 1.200-1.200a4.200 4.2 0 0 0-6-6ZM16.500 7.500L20 4M9.500 13.500l2-2M10.500 14.500l2-2");
export const CodeOutlined = /*#__PURE__*/ 件("code", "M8.500 7l-4.3 4.300q-.7.7 0 1.400L8.500 17M15.500 7l4.3 4.300q.7.7 0 1.400L15.500 17");
export const InteractionOutlined = /*#__PURE__*/ 件("interaction", "M6.500 4h11A2.500 2.500 0 0 1 20 6.500v11a2.500 2.500 0 0 1-2.500 2.500h-11A2.500 2.500 0 0 1 4 17.500v-11A2.500 2.500 0 0 1 6.500 4ZM8 9.500h8l-2.500-2.500M16 14.500H8l2.500 2.500");
