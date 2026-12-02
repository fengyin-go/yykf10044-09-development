import type { EntryRow } from '@/data/types'

export const MODULE = 'stakedispatch'
export const ENTITY = '现场派活'
export const NAME = '现场派活'
export const OPERATION_TERM = "派活单"
export const FIELDS = ["派活单号", "放行单号", "守桩人", "母树编号", "可作业桩位", "留待下次桩位", "领取时间", "领取方式", "离线文件", "回传状态", "负责人", "附注"]
export const REQUIRED_FIELDS = ["派活单号", "放行单号", "守桩人"]
export const STATUS_ORDER = ["已领取离线", "现场办理中", "已回传", "已归档"]
export const ACTION_RULES: Record<string, string> = {
  "开始现场办理": "现场办理中",
  "开具现场实拆票": "现场办理中",
  "回传结果": "已回传",
  "归档派活": "已归档",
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
