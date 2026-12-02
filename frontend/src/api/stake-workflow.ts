import { listRows, saveRows } from '@/data/local-store'
import type { ActionResult, EntryRow } from '@/data/types'

// 支撑桩现场流程：根系复核放行 → 现场派活 → 离线实拆 → 复看更正。
// 所有跨模块联动集中在这里，页面只负责按放行状态给出可办动作。

export const WORKFLOW_KEYS = [
  'stake',
  'root',
  'rootrelease',
  'rootrecheck',
  'stakedispatch',
  'stakeremoval',
] as const

export function isWorkflowModule(key: string): boolean {
  return (WORKFLOW_KEYS as readonly string[]).includes(key)
}

export function splitList(value: unknown): string[] {
  return String(value ?? '')
    .split(/[、,，;；\s]+/)
    .map((item) => item.trim())
    .filter(Boolean)
}

function joinList(values: string[]): string {
  return [...new Set(values)].join('、')
}

export function stamp(): string {
  return new Date().toISOString().slice(0, 16).replace('T', ' ')
}

function nextId(key: string): number {
  return Math.max(0, ...listRows(key).map((row) => Number(row.id) || 0)) + 1
}

type RowPatch = Record<string, string | number | boolean>

function pushRow(key: string, draft: Record<string, string | number | boolean>): EntryRow {
  const saved = { ...draft, id: nextId(key) } as EntryRow
  saveRows(key, [...listRows(key), saved])
  return saved
}

function updateRow(key: string, id: number, patch: RowPatch): EntryRow | undefined {
  const rows = listRows(key)
  const index = rows.findIndex((row) => Number(row.id) === id)
  if (index < 0) return undefined
  const next = [...rows]
  next[index] = { ...rows[index], ...patch }
  saveRows(key, next)
  return next[index]
}

function findStake(code: string): EntryRow | undefined {
  return listRows('stake').find((row) => String(row['桩体编号'] ?? '') === code)
}

function unstarted(code: string, allowed: string[]): boolean {
  const stake = findStake(code)
  return Boolean(stake) && allowed.includes(String(stake?.status ?? ''))
}

function activeRelease(): EntryRow | undefined {
  return listRows('rootrelease').find(
    (row) => row.status === '待领取' || row.status === '执行中',
  )
}

function releaseByNo(no: string): EntryRow | undefined {
  return listRows('rootrelease').find((row) => String(row['放行单号'] ?? '') === no)
}

function releaseIncludes(release: EntryRow, code: string): boolean {
  return splitList(release['可作业桩位']).includes(code)
}

function pendingRemovalTickets(no: string): EntryRow[] {
  return listRows('stakeremoval').filter(
    (row) =>
      String(row['原放行单号'] ?? '') === no &&
      String(row.status) === '待回传',
  )
}

function activeDispatch(no: string): EntryRow | undefined {
  return listRows('stakedispatch').find(
    (row) =>
      String(row['放行单号'] ?? '') === no &&
      ['已领取离线', '现场办理中'].includes(String(row.status)),
  )
}

function note(row: EntryRow, extra: string): string {
  const previous = String(row['附注'] ?? '').trim()
  return previous ? `${previous}；${extra}` : extra
}

export function runWorkflow(
  key: string,
  id: number,
  action: string,
  values: Record<string, string>,
): ActionResult {
  switch (key) {
    case 'root':
      return runRoot(id, action, values)
    case 'rootrelease':
      return runRelease(id, action, values)
    case 'rootrecheck':
      return runRecheck(id, action, values)
    case 'stakedispatch':
      return runDispatch(id, action, values)
    case 'stakeremoval':
      return runRemoval(id, action, values)
    case 'stake':
      return runStake(id, action, values)
    default:
      return { ok: false, message: `没有登记名为 ${key} 的现场流程` }
  }
}

// 根系检查：初次复核发单、根况更正、接手复看、提交复看。
function runRoot(id: number, action: string, values: Record<string, string>): ActionResult {
  const root = listRows('root').find((row) => Number(row.id) === id)
  if (!root) return { ok: false, message: `没有找到编号为 ${id} 的根系检查` }

  if (action === '发单') {
    const tree = String(root['母树编号'] ?? '')
    const scope = splitList(root['桩位'])
    if (!tree || scope.length === 0) {
      return { ok: false, message: '发单前需登记母树编号与桩位' }
    }
    const today = stamp()
    const releaseNo = `FX-${String(nextId('rootrelease')).padStart(3, '0')}`
    pushRow('rootrelease', {
      status: '待领取',
      pending: true,
      abnormal: false,
      放行单号: releaseNo,
      母树编号: tree,
      放行株号: String(root['检查株号'] ?? ''),
      放行范围: joinList(scope),
      检查范围: joinList(scope),
      可作业桩位: joinList(scope),
      不可作业桩位: '',
      复看来源单号: '',
      复看移出桩位: '',
      发单时间: today,
      领用守桩人: '',
      离线领取时间: '',
      回传时间: '',
      负责人: String(root['复核人'] ?? root['负责人'] ?? ''),
      附注: '初次根系复核放行',
    })
    for (const code of scope) {
      const stake = findStake(code)
      if (!stake) continue
      if (['已实拆', '施工中'].includes(String(stake.status))) continue
      updateRow('stake', Number(stake.id), {
        status: '可开工',
        pending: true,
        放行状态: '可开工',
        当前放行单号: releaseNo,
        本次可作业: '是',
        复看待办: '',
      })
    }
    updateRow('root', id, {
      status: '已发单',
      pending: true,
      原放行单号: releaseNo,
      原放行范围: joinList(scope),
      检查时间: String(root['检查时间'] ?? '') || today,
      附注: note(root, `已发单 ${releaseNo}`),
    })
    return { ok: true, message: `已发根系复核放行单 ${releaseNo}，可作业桩位：${joinList(scope)}` }
  }

  if (action === '更正根况') {
    const correction = values['更正根况']?.trim()
    if (!correction) return { ok: false, message: '请填写更正后的根况' }
    const releaseNo = String(root['原放行单号'] ?? '')
    const release = releaseByNo(releaseNo)
    if (!release) return { ok: false, message: '原放行单不存在，无法从该单发起复看' }
    const tickets = pendingRemovalTickets(releaseNo)
    const dispatch = activeDispatch(releaseNo)
    const originalScope = splitList(release['放行范围'])
    let scope: string[] = []
    let basis = '原放行范围'
    if (tickets.length > 0 || dispatch) {
      scope = [
        ...tickets.map((ticket) => String(ticket['桩体编号'] ?? '')),
        ...splitList(dispatch?.['可作业桩位'] ?? ''),
      ].filter(Boolean)
      basis = tickets.length > 0 ? '在外实拆票桩位' : '派活单离线办理桩位'
    }
    if (scope.length === 0) {
      scope = originalScope
      basis = '原放行范围（在外桩位未查明）'
    }
    const recheckNo = `FK-${String(nextId('rootrecheck')).padStart(3, '0')}`
    const today = stamp()
    pushRow('rootrecheck', {
      status: '待领取',
      pending: true,
      abnormal: false,
      复看单号: recheckNo,
      原放行单号: releaseNo,
      母树编号: String(root['母树编号'] ?? ''),
      复看范围: joinList(scope),
      待检查桩位: joinList(scope),
      复看依据: basis,
      新根况: correction,
      复看结论: '',
      新放行单号: '',
      发单时间: today,
      领取人: '',
      领取时间: '',
      完成时间: '',
      负责人: String(root['复核人'] ?? root['负责人'] ?? ''),
      附注: `由根系检查 #${id} 根况更正发起`,
    })

    // 旧单撤下：原放行范围里还没实拆、也不在这次复看范围内的桩位，改为待新复核。
    updateRow('rootrelease', Number(release.id), {
      status: '已撤下',
      abnormal: true,
      本次可作业: '无（旧单已撤下）',
      撤下时间: today,
      复看来源单号: recheckNo,
      复看移出桩位: joinList(originalScope.filter((code) => !scope.includes(code))),
      附注: note(release, `根况更正为${correction}，已撤下并发复看 ${recheckNo}`),
    })
    // 原放行范围内的每一桩都重新定状态：复看范围列待复看；未复核的桩位撤下旧单开工动作，列待新复核。
    for (const code of originalScope) {
      const stake = findStake(code)
      if (!stake) continue
      if (String(stake.status) === '已实拆') {
        updateRow('stake', Number(stake.id), {
          本次可作业: '否',
          复看待办: '已实拆保留；根况更正不改变实拆事实',
        })
        continue
      }
      if (scope.includes(code)) {
        const ticket = tickets.find((item) => String(item['桩体编号'] ?? '') === code)
        updateRow('stake', Number(stake.id), {
          status: '待复看',
          pending: true,
          放行状态: '待复看',
          本次可作业: '否',
          复看待办: ticket
            ? `${correction}复看（${recheckNo}），实拆票 ${ticket['实拆票号']} 未回传`
            : `${correction}复看（${recheckNo}）`,
          复看单号: recheckNo,
        })
      } else {
        updateRow('stake', Number(stake.id), {
          status: '待新复核',
          pending: true,
          放行状态: '待新复核',
          本次可作业: '否',
          复看待办: '原放行单已撤下，须根受损更正后未重新复核放行',
          复看单号: '',
        })
      }
    }
    updateRow('root', id, {
      status: '待复核',
      pending: true,
      根况更正: correction,
      原放行范围: joinList(originalScope),
      复看范围: joinList(scope),
      关联实拆票: joinList(tickets.map((ticket) => String(ticket['实拆票号'] ?? ''))),
      复查时间: '',
      附注: note(root, `根况更正为${correction}，发起复看 ${recheckNo}`),
    })
    return {
      ok: true,
      message: `已从放行单 ${releaseNo} 发复看单 ${recheckNo}，复看范围：${joinList(scope)}（依据：${basis}），旧单已撤下`,
    }
  }

  if (action === '领取复看' || action === '接手复看') {
    const releaseNo = String(root['原放行单号'] ?? '')
    const recheck = listRows('rootrecheck').find(
      (row) => String(row['原放行单号'] ?? '') === releaseNo && row.status !== '已复核',
    )
    if (!recheck) return { ok: false, message: '没有可领取的复看单，请先发起根况更正' }
    const assignee = values['领取人']?.trim() || String(root['复核人'] ?? root['负责人'] ?? '')
    updateRow('rootrecheck', Number(recheck.id), {
      status: '复看中',
      pending: true,
      领取人: assignee,
      领取时间: stamp(),
    })
    updateRow('root', id, { status: '复看中', pending: true, 复核人: assignee })
    return { ok: true, message: `已接手复看单 ${recheck['复看单号']}，复看范围：${recheck['复看范围']}` }
  }

  if (action === '提交复看') {
    const releaseNo = String(root['原放行单号'] ?? '')
    const recheck = listRows('rootrecheck').find(
      (row) => String(row['原放行单号'] ?? '') === releaseNo && row.status === '复看中',
    )
    if (!recheck) return { ok: false, message: '没有进行中的复看单' }
    return closeRecheck(Number(recheck.id), values, 'root', id)
  }

  return { ok: false, message: `根系检查不能办理「${action}」` }
}

// 复看单：领取与提交复核。
function runRecheck(id: number, action: string, values: Record<string, string>): ActionResult {
  const recheck = listRows('rootrecheck').find((row) => Number(row.id) === id)
  if (!recheck) return { ok: false, message: `没有找到编号为 ${id} 的复看单` }
  if (action === '领取复看') {
    const assignee = values['领取人']?.trim()
    if (!assignee) return { ok: false, message: '请填写领取人' }
    updateRow('rootrecheck', id, {
      status: '复看中',
      pending: true,
      领取人: assignee,
      领取时间: stamp(),
    })
    const root = listRows('root').find(
      (row) => String(row['原放行单号'] ?? '') === String(recheck['原放行单号'] ?? ''),
    )
    if (root) updateRow('root', Number(root.id), { status: '复看中', pending: true })
    return { ok: true, message: `复看单 ${recheck['复看单号']} 已领取，复看范围：${recheck['复看范围']}` }
  }
  if (action === '提交复核') {
    if (recheck.status !== '复看中') {
      return { ok: false, message: `复看单当前状态「${recheck.status}」不能提交复核` }
    }
    return closeRecheck(id, values, 'recheck', id)
  }
  return { ok: false, message: `复看单不能办理「${action}」` }
}

function closeRecheck(
  recheckId: number,
  values: Record<string, string>,
  source: 'root' | 'recheck',
  rootId: number,
): ActionResult {
  const recheck = listRows('rootrecheck').find((row) => Number(row.id) === recheckId)
  if (!recheck) return { ok: false, message: `没有找到编号为 ${recheckId} 的复看单` }
  const conclusion = values['复看结论']?.trim() || '复看完成'
  const condition = values['新根况']?.trim() || String(recheck['新根况'] ?? '')
  const today = stamp()
  updateRow('rootrecheck', recheckId, {
    status: '已复核',
    pending: false,
    新根况: condition,
    复看结论: conclusion,
    完成时间: today,
    附注: note(recheck, `复看完成：${conclusion}`),
  })
  // 复看结论只收回待复看桩位；复看期间已凭现场票确认实拆的桩位保持已实拆。
  for (const code of splitList(recheck['复看范围'])) {
    if (!unstarted(code, ['待复看'])) continue
    const stake = findStake(code)
    if (!stake) continue
    updateRow('stake', Number(stake.id), {
      status: '待新复核',
      pending: true,
      放行状态: '待新复核',
      本次可作业: '否',
      复看待办: `${condition || '根况更正'}，待重新复核放行`,
      复看单号: String(recheck['复看单号'] ?? ''),
    })
  }
  const root = listRows('root').find(
    (row) =>
      (source === 'root' && Number(row.id) === rootId) ||
      String(row['原放行单号'] ?? '') === String(recheck['原放行单号'] ?? ''),
  )
  if (root) {
    updateRow('root', Number(root.id), {
      status: '已复核',
      pending: false,
      复看结论: conclusion,
      复查时间: today,
      根况更正: condition,
      复看范围: String(recheck['复看范围'] ?? ''),
    })
  }
  return {
    ok: true,
    message: `复看单 ${recheck['复看单号']} 已复核，范围：${recheck['复看范围']}；未重新放行的桩位仍待新复核`,
  }
}

// 放行单：守桩人领取离线工作、回传核销、撤下旧单。
function runRelease(id: number, action: string, values: Record<string, string>): ActionResult {
  const release = listRows('rootrelease').find((row) => Number(row.id) === id)
  if (!release) return { ok: false, message: `没有找到编号为 ${id} 的放行单` }
  const releaseNo = String(release['放行单号'] ?? '')
  const scope = splitList(release['可作业桩位'])

  if (action === '领取离线工作') {
    const keeper = values['守桩人']?.trim() || String(release['领用守桩人'] ?? '').trim()
    if (!keeper) return { ok: false, message: '请填写领用守桩人' }
    const firstRaw = values['本次先做桩位']?.trim() ?? ''
    const first = firstRaw ? splitList(firstRaw).filter((code) => scope.includes(code)) : scope
    if (first.length === 0) {
      return { ok: false, message: `本次先做桩位需在放行范围内：${joinList(scope)}` }
    }
    const later = scope.filter((code) => !first.includes(code))
    const today = stamp()
    const dispatch = pushRow('stakedispatch', {
      status: '已领取离线',
      pending: true,
      abnormal: false,
      派活单号: `PW-${String(nextId('stakedispatch')).padStart(3, '0')}`,
      放行单号: releaseNo,
      守桩人: keeper,
      母树编号: String(release['母树编号'] ?? ''),
      可作业桩位: joinList(first),
      留待下次桩位: joinList(later),
      领取时间: today,
      领取方式: '手机离线',
      离线文件: `放行单-${releaseNo}.json`,
      回传状态: '未回传',
      负责人: keeper,
      附注: `离线包已下发；旧单 ${releaseNo} 可在手机回查`,
    })
    updateRow('rootrelease', id, {
      status: '执行中',
      pending: true,
      领用守桩人: keeper,
      离线领取时间: today,
    })
    return {
      ok: true,
      message: `守桩人 ${keeper} 已领取离线工作：本次 ${joinList(first)}${later.length ? `，留待下次 ${joinList(later)}` : ''}；派活单 ${dispatch['派活单号']}`,
    }
  }

  if (action === '回传核销') {
    updateRow('rootrelease', id, { status: '已核销', pending: false, 回传时间: stamp() })
    return { ok: true, message: `放行单 ${releaseNo} 已回传核销` }
  }

  if (action === '撤下旧单') {
    updateRow('rootrelease', id, {
      status: '已撤下',
      pending: true,
      abnormal: true,
      撤下时间: stamp(),
      附注: note(release, '旧单撤下，未开工桩位不再沿用'),
    })
    for (const code of scope) {
      const stake = findStake(code)
      if (!stake) continue
      if (['已实拆', '施工中'].includes(String(stake.status))) continue
      updateRow('stake', Number(stake.id), {
        status: '待新复核',
        pending: true,
        放行状态: '待新复核',
        本次可作业: '否',
        复看待办: '原放行单已撤下，待重新复核放行',
      })
    }
    return { ok: true, message: `放行单 ${releaseNo} 已撤下，未开工桩位转待新复核` }
  }

  return { ok: false, message: `放行单不能办理「${action}」` }
}

// 派活单：现场办理与回传。
function runDispatch(id: number, action: string, values: Record<string, string>): ActionResult {
  const dispatch = listRows('stakedispatch').find((row) => Number(row.id) === id)
  if (!dispatch) return { ok: false, message: `没有找到编号为 ${id} 的派活单` }
  if (action === '开始现场办理') {
    updateRow('stakedispatch', id, { status: '现场办理中', pending: true })
    return { ok: true, message: `派活单 ${dispatch['派活单号']} 已开始现场办理` }
  }
  if (action === '回传结果') {
    const today = stamp()
    updateRow('stakedispatch', id, {
      status: '已回传',
      pending: false,
      回传状态: '已回传',
      回传时间: today,
      附注: note(dispatch, `结果已回传（${today}）`),
    })
    const release = releaseByNo(String(dispatch['放行单号'] ?? ''))
    if (release && release.status === '执行中') {
      updateRow('rootrelease', Number(release.id), {
        status: '已核销',
        pending: false,
        回传时间: today,
      })
    }
    return { ok: true, message: `派活单 ${dispatch['派活单号']} 结果已回传，放行单同步核销` }
  }
  if (action === '开具现场实拆票') {
    const code = values['桩体编号']?.trim() || String(dispatch['可作业桩位'] ?? '').split('、')[0]
    return createRemovalTicket(
      code,
      values['实际拆桩时刻']?.trim() ?? '',
      String(dispatch['放行单号'] ?? ''),
      String(dispatch['派活单号'] ?? ''),
      String(dispatch['守桩人'] ?? ''),
    )
  }
  if (action === '归档派活') {
    updateRow('stakedispatch', id, { status: '已归档', pending: false })
    return { ok: true, message: `派活单 ${dispatch['派活单号']} 已归档，离线旧单仍可回查` }
  }
  return { ok: false, message: `派活单不能办理「${action}」` }
}

// 现场实拆票：守桩人在手机上先记票（未回传），回传后才写入实拆历史。
function createRemovalTicket(
  code: string,
  moment: string,
  releaseNo: string,
  dispatchNo: string,
  keeper: string,
): ActionResult {
  if (!code) return { ok: false, message: '请填写实拆桩位' }
  const stake = findStake(code)
  if (!stake) return { ok: false, message: `桩位 ${code} 不存在` }
  if (!['可开工', '施工中'].includes(String(stake.status))) {
    return { ok: false, message: `${code} 当前「${stake.status}」未重新复核放行，不能登记正式开工或实拆` }
  }
  // 现场票可以晚于旧单撤下回传：只要桩位在原检查范围内，就按实际拆桩事实登记。
  const release = releaseByNo(releaseNo)
  const issuedScope = release ? splitList(release['检查范围'] || release['放行范围']) : []
  if (!release || !issuedScope.includes(code)) {
    return { ok: false, message: `${code} 不在原放行范围内，不能登记正式开工或实拆` }
  }
  const openTicket = listRows('stakeremoval').find(
    (row) => String(row['桩体编号'] ?? '') === code && String(row.status) === '待回传',
  )
  if (openTicket) {
    return { ok: false, message: `${code} 已有待回传的实拆票 ${openTicket['实拆票号']}，不能重复留票` }
  }
  const ticketNo = `SP-${String(nextId('stakeremoval')).padStart(3, '0')}`
  const saved = pushRow('stakeremoval', {
    status: '待回传',
    pending: true,
    abnormal: false,
    实拆票号: ticketNo,
    原放行单号: releaseNo,
    派活单号: dispatchNo,
    桩体编号: code,
    母树编号: String(stake['母树编号'] ?? ''),
    实际拆桩时刻: moment || stamp(),
    现场票状态: '现场票已留，未回传',
    回传时间: '',
    重组提示: '等现场票回传后登记实拆',
    现场证据: '现场票影像',
    负责人: keeper,
    附注: '断网现场留票，回传前平台不据此改实拆状态',
  })
  return {
    ok: true,
    message: `已留现场实拆票 ${ticketNo}：${code} 实际拆桩时刻 ${saved['实际拆桩时刻']}，待回传`,
  }
}

// 实拆票：同一票重复回传只认第一次，实拆记录不重复计入。
function runRemoval(id: number, action: string, values: Record<string, string>): ActionResult {
  const ticket = listRows('stakeremoval').find((row) => Number(row.id) === id)
  if (!ticket) return { ok: false, message: `没有找到编号为 ${id} 的实拆票` }
  if (action !== '回传实拆票') {
    return { ok: false, message: `实拆票不能办理「${action}」` }
  }
  const ticketNo = String(ticket['实拆票号'] ?? '')
  if (ticket.status !== '待回传') {
    updateRow('stakeremoval', id, {
      pending: false,
      重组提示: '同一实拆票重复回传，重复记录已忽略，实拆历史只记一次',
      附注: note(ticket, '重复回传已忽略'),
    })
    return {
      ok: true,
      message: `实拆票 ${ticketNo} 重复回传已忽略，${ticket['桩体编号']} 的实拆记录不重复计入`,
    }
  }
  const code = String(ticket['桩体编号'] ?? '')
  const stake = findStake(code)
  if (!stake) return { ok: false, message: `实拆票上的桩位 ${code} 不存在` }
  const moment = String(ticket['实际拆桩时刻'] ?? '') || stamp()
  const releaseNo = String(ticket['原放行单号'] ?? '')
  const today = stamp()
  const alreadyRemoved = String(stake.status) === '已实拆' && String(stake['实拆票号'] ?? '') === ticketNo
  if (!alreadyRemoved) {
    const history = `实拆记录：${moment}（实拆票 ${ticketNo}，原放行单 ${releaseNo}）`
    updateRow('stake', Number(stake.id), {
      status: '已实拆',
      pending: false,
      放行状态: '已实拆',
      本次可作业: '否',
      复看待办: '',
      实际拆桩时刻: moment,
      实拆票号: ticketNo,
      实拆记录: history,
      开工凭证: String(stake['开工凭证'] ?? '') || releaseNo,
      附注: note(stake, `实拆票 ${ticketNo} 已回传`),
    })
  }
  updateRow('stakeremoval', id, {
    status: '已回传',
    pending: false,
    回传时间: today,
    现场证据: String(ticket['现场证据'] ?? '') || '现场票影像',
    重组提示: '已按实际桩位登记，仅记一次',
    附注: note(ticket, `已回传，桩位 ${code} 实拆登记一次`),
  })
  const root = listRows('root').find(
    (row) => String(row['原放行单号'] ?? '') === releaseNo,
  )
  if (root && !String(root['关联实拆票'] ?? '').includes(ticketNo)) {
    const linked = splitList(root['关联实拆票'])
    linked.push(ticketNo)
    updateRow('root', Number(root.id), { 关联实拆票: joinList(linked) })
  }
  return {
    ok: true,
    message: `实拆票 ${ticketNo} 已回传：${code} 于 ${moment} 实拆，已实拆记录保留，不因后续更正改回未拆`,
  }
}

// 支撑桩：按放行状态办理开工、实拆、复核与撤单。
function runStake(id: number, action: string, values: Record<string, string>): ActionResult {
  const stake = listRows('stake').find((row) => Number(row.id) === id)
  if (!stake) return { ok: false, message: `没有找到编号为 ${id} 的支撑桩` }
  const code = String(stake['桩体编号'] ?? '')

  if (action === '登记正式开工') {
    const release = activeRelease()
    if (!release || !releaseIncludes(release, code)) {
      return { ok: false, message: `${code} 没有有效的根系复核放行单，不能登记正式开工` }
    }
    if (String(stake.status) !== '可开工') {
      return { ok: false, message: `${code} 当前「${stake.status}」，需重新复核放行后才能开工` }
    }
    const today = stamp()
    updateRow('stake', id, {
      status: '施工中',
      pending: true,
      放行状态: '施工中',
      当前放行单号: String(release['放行单号'] ?? ''),
      本次可作业: '是',
      正式开工时间: today,
      开工凭证: String(release['放行单号'] ?? ''),
      附注: note(stake, `凭放行单 ${release['放行单号']} 开工`),
    })
    return { ok: true, message: `${code} 已凭放行单 ${release['放行单号']} 登记正式开工` }
  }

  if (action === '开具现场实拆票') {
    const releaseNo = String(stake['当前放行单号'] ?? '') || String(activeRelease()?.['放行单号'] ?? '')
    if (!releaseNo) return { ok: false, message: `${code} 没有可依据的放行单，不能留实拆票` }
    const dispatch = listRows('stakedispatch').find(
      (row) => String(row['放行单号'] ?? '') === releaseNo &&
        ['已领取离线', '现场办理中'].includes(String(row.status)),
    )
    return createRemovalTicket(
      code,
      values['实际拆桩时刻']?.trim() ?? '',
      releaseNo,
      String(dispatch?.['派活单号'] ?? ''),
      String(stake['负责人'] ?? ''),
    )
  }

  if (action === '登记实拆') {
    if (String(stake.status) !== '施工中') {
      return { ok: false, message: `${code} 当前「${stake.status}」，不能登记实拆` }
    }
    const moment = values['实际拆桩时刻']?.trim() || stamp()
    updateRow('stake', id, {
      status: '已实拆',
      pending: false,
      放行状态: '已实拆',
      本次可作业: '否',
      复看待办: '',
      实际拆桩时刻: moment,
      实拆记录: `实拆记录：${moment}（现场登记）`,
      附注: note(stake, '现场登记实拆'),
    })
    return { ok: true, message: `${code} 已登记实拆，时刻 ${moment}` }
  }

  if (action === '重新复核') {
    updateRow('stake', id, {
      status: '待复看',
      pending: true,
      放行状态: '待复看',
      本次可作业: '否',
      复看待办: '根况更正，待复看',
      附注: note(stake, '根况更正后重新复核'),
    })
    return { ok: true, message: `${code} 已转入待复看` }
  }

  if (action === '核对可开工范围') {
    const release = activeRelease()
    if (release && releaseIncludes(release, code) && String(stake.status) !== '待新复核') {
      updateRow('stake', id, {
        status: '可开工',
        pending: true,
        放行状态: '可开工',
        当前放行单号: String(release['放行单号'] ?? ''),
        本次可作业: '是',
        复看待办: '',
      })
      return { ok: true, message: `${code} 在放行单 ${release['放行单号']} 的可作业范围内` }
    }
    updateRow('stake', id, {
      status: '待新复核',
      pending: true,
      放行状态: '待新复核',
      本次可作业: '否',
      复看待办: '没有有效放行单，需重新复核',
    })
    return { ok: true, message: `${code} 不在有效放行范围内，已列待新复核` }
  }

  if (action === '撤下旧单') {
    const release = activeRelease()
    if (!release) return { ok: false, message: '没有执行中的放行单可撤下' }
    return runRelease(Number(release.id), '撤下旧单', values)
  }

  return { ok: false, message: `支撑桩不能办理「${action}」` }
}
