import type { EntryRow } from '@/data/types'

export const MODULE = 'rootrecheck'
export const ENTITY = '根系复看单'
export const NAME = '根系复看单'
export const OPERATION_TERM = "复看单"
export const FIELDS = ["复看单号", "原放行单号", "母树编号", "复看范围", "待检查桩位", "复看依据", "新根况", "复看结论", "新放行单号", "发单时间", "领取人", "领取时间", "完成时间", "负责人", "附注"]
export const REQUIRED_FIELDS = ["复看单号", "原放行单号", "复看范围"]
export const STATUS_ORDER = ["待领取", "复看中", "已复核"]
export const ACTION_RULES: Record<string, string> = {
  "领取复看": "复看中",
  "提交复核": "已复核",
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
