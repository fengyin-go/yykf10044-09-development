import type { EntryRow } from '@/data/types'

export const MODULE = 'stakeremoval'
export const ENTITY = '实拆票'
export const NAME = '实拆票'
export const OPERATION_TERM = "实拆票"
export const FIELDS = ["实拆票号", "原放行单号", "派活单号", "桩体编号", "母树编号", "实际拆桩时刻", "现场票状态", "回传时间", "重组提示", "现场证据", "负责人", "附注"]
export const REQUIRED_FIELDS = ["实拆票号", "原放行单号", "桩体编号", "实际拆桩时刻"]
export const STATUS_ORDER = ["待回传", "已回传", "已重复回传"]
export const ACTION_RULES: Record<string, string> = {
  "回传实拆票": "已回传",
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
