import type { EntryRow } from '@/data/types'

export const MODULE = 'stake'
export const ENTITY = '支撑桩'
export const NAME = '支撑桩'
export const OPERATION_TERM = "登记支撑桩"
export const FIELDS = ["桩体编号", "母树编号", "株号", "安装日期", "桩体材质", "放行状态", "当前放行单号", "本次可作业", "复看待办", "复看单号", "正式开工时间", "开工凭证", "实际拆桩时刻", "实拆票号", "实拆记录", "离线旧单", "是否需要更换", "登记编号", "负责人", "附注"]
export const REQUIRED_FIELDS = ["桩体编号", "母树编号", "株号"]
export const STATUS_ORDER = ["未放行", "可开工", "待复看", "施工中", "已实拆", "待新复核"]
export const ACTION_RULES: Record<string, string> = {
  "登记正式开工": "施工中",
  "开具现场实拆票": "施工中",
  "登记实拆": "已实拆",
  "重新复核": "待复看",
  "核对可开工范围": "可开工",
  "撤下旧单": "待新复核",
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
