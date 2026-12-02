import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { fileToBase64, getFileSize, isLocalEndpoint, isLocalPath } from '../src/utils.js'

/**
 * 2026-12-01：qq_send_image 的传图方式——本机原样转发，跨机把路径转成 base64。
 *
 * 病：`file` 原样塞进图片段，等于要求 agent 给一条**NapCat 那台机器看得见**的绝对路径。
 * 插件和 NapCat 不同机（docker / 另一台机器 / 远程部署）时路径落不到同一个盘上，
 * 图就永远发不出去。
 *
 * 前提（查过数据流）：模型手上只有**本机路径**（`qq_images` 的 `paths`、流水行首的
 * `[图片: 路径]`、附件直接进上下文），不存在 base64 文本这种来源，所以不做 base64 入参。
 *
 * 定下来的做法：
 *   - `wsUrl` 是回环（127.x.x.x / localhost / ::1 / 0.0.0.0）→ file 原样转发，跟改动前一致；
 *   - 其它地址 → 绝对路径读出来转 `base64://`，http(s) 链接直传（相对路径不认：模型给的是绝对路径）；
 *   - 体积在调用前卡：只量读得到大小的本地文件，链接不预检。
 *
 * 这份 fixture 钉：
 *   ① `fileToBase64` 只做「读文件 → base64」，读不出来就报错
 *   ② `isLocalEndpoint` 只认明确的本机写法（长得像的不算）
 *   ③ `getFileSize`：真文件走 stat，不是文件给 0
 *   ④ 工具层：跨机转码、本机原样、超限与缺文件都返回 `{ok:false, reason}` 不抛
 */

/** 1×1 透明 PNG（这里只当一段合法的 base64 用，不依赖真能解码）。 */
const PNG_B64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/AL+2wAAAABJRU5ErkJggg=='
const PNG_BYTES = Buffer.from(PNG_B64, 'base64')
const EXPECTED = `base64://${PNG_B64}`

// 工具层要宿主的 peer 依赖（tools.js 会连带 import inbound.js）；裸仓库里跳过这一层
let registerTools = null
try {
  ;({ registerTools } = await import('../src/tools.js'))
} catch {
  registerTools = null
}
const toolSkip = registerTools ? false : '宿主 @deepseek-ai/* 依赖没装，跳过工具层'

// ── ① 读文件转 base64 ──

test('本机路径读出来编码，空输入 / 读不到都说清楚', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dshqq-image-'))
  const png = join(dir, 'a.png')
  await writeFile(png, PNG_BYTES)

  assert.equal(await fileToBase64(png), EXPECTED)
  await assert.rejects(() => fileToBase64('   '), /内容为空/)
  await assert.rejects(() => fileToBase64(join(dir, 'nope.png')), /读不出来/)
  // 不是文件的字符串（比如模型抄错的行）直接报错，不当 base64 猜
  await assert.rejects(() => fileToBase64('abc.image'), /读不出来/)
})

// ── ② 回环判定 ──

test('isLocalEndpoint：只认明确的本机写法', () => {
  for (const url of [
    'ws://127.0.0.1:3001',
    'ws://127.0.0.2:3001',
    'ws://localhost:3001',
    'ws://[::1]:3001',
    'ws://0.0.0.0:3001',
    '127.0.0.1:3001', // settings.json 手写漏了 scheme
    '  ws://LOCALHOST:3001  ',
  ]) {
    assert.equal(isLocalEndpoint(url), true, `${url} 应该算本机`)
  }
  for (const url of [
    'ws://192.168.1.5:3001',
    'wss://napcat.example.com/ws',
    'ws://10.0.0.8:3001',
    'ws://127.0.0.1.example.com:3001', // 长得像但不是回环
    '',
    '   ',
    'nonsense',
  ]) {
    assert.equal(isLocalEndpoint(url), false, `${url || '(空)'} 应该算远端/不知道`)
  }
})

test('isLocalPath：只认绝对路径', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dshqq-image-'))
  const png = join(dir, 'b.png')
  await writeFile(png, PNG_BYTES)
  assert.equal(isLocalPath(png), true)
  assert.equal(isLocalPath(join(dir, 'nope.png')), true, '绝对路径但不存在也算，readFile 时才报错')
  assert.equal(isLocalPath(PNG_B64), false)
  assert.equal(isLocalPath('abc.image'), false)
  assert.equal(isLocalPath('b.png'), false, '相对路径不认，哪怕当前目录里真有')
  assert.equal(isLocalPath(''), false)
})

// ── ③ 体积：转换之前卡 ──

test('getFileSize：真文件给字节数，别的一律 0', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dshqq-image-'))
  const png = join(dir, 'c.png')
  await writeFile(png, PNG_BYTES)
  assert.equal(await getFileSize(png), PNG_BYTES.length)
  assert.equal(await getFileSize(PNG_B64), 0, '不是文件就给 0')
  assert.equal(await getFileSize(join(dir, 'nope.png')), 0, '读不到当 0，交给后面报错')
  assert.equal(await getFileSize(''), 0)
})

// ── ④ 工具层 ──

async function harness({ scope = 'private', imageMaxMB = 8, wsUrl = '' } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'dshqq-image-tool-'))
  const calls = []
  const registered = new Map()
  const logger = { info: () => {}, warn: () => {}, debug: () => {}, error: () => {} }
  const record = { scope, peerId: '2710586329', label: '测试私聊', dir, lastMessageId: 424242 }
  const manager = { find: () => record, list: () => [record] }
  const client = {
    async call(action, params) {
      calls.push({ action, params })
      // qq_mface 要靠 message_id 判成功，send_image 不看，统一给一个
      return { status: 'ok', data: { message_id: 1001 } }
    },
  }
  const ctx = {
    get: (name) => (name === 'tools' ? { register: (t) => registered.set(t.name, t) } : undefined),
  }
  registerTools(ctx, {
    client,
    manager,
    config: { cwd: dir, imageMaxMB, wsUrl, faceSendGapMs: 0, faceSendMaxPerHour: 0 },
    logger,
    send: async () => {},
    noteSelfSaid: () => {},
    bridge: { noteSelfSaid: () => {} },
  })
  const exec = { agent: { session: { header: { id: 'sess-1' } } } }
  return { dir, calls, registered, exec }
}

test('跨机时发出去的是 base64://，不是路径', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://192.168.1.50:3001' })
  const dirPng = join(h.dir, 'b.png')
  await writeFile(dirPng, PNG_BYTES)

  const r = await h.registered.get('qq_send_image').execute({ file: dirPng }, h.exec)
  assert.equal(r.ok, true)
  const sent = h.calls.find((c) => c.action === 'send_private_msg')
  assert.ok(sent, '应该发了一条私聊消息')
  assert.equal(sent.params.message[0].type, 'image')
  assert.equal(sent.params.message[0].data.file, EXPECTED)
})

test('本机时 file 原样转发（跟改动前一致）', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://127.0.0.1:3001' })
  const dirPng = join(h.dir, 'c.png')
  await writeFile(dirPng, PNG_BYTES)

  // 路径
  const r = await h.registered.get('qq_send_image').execute({ file: dirPng }, h.exec)
  assert.equal(r.ok, true)
  assert.equal(h.calls[0].params.message[0].data.file, dirPng, '本机应该直传路径')

  // 裸文件名（NapCat 那边可能认得）：原样发，不被当成别的
  const h2 = await harness({ wsUrl: 'ws://127.0.0.1:3001' })
  const r2 = await h2.registered.get('qq_send_image').execute({ file: 'abc.image' }, h2.exec)
  assert.equal(r2.ok, true)
  assert.equal(h2.calls[0].params.message[0].data.file, 'abc.image')
})

test('群聊走 send_group_msg', { skip: toolSkip }, async () => {
  const h = await harness({ scope: 'group', wsUrl: 'ws://127.0.0.1:3001' })
  const png = join(h.dir, 'g.png')
  await writeFile(png, PNG_BYTES)
  const r = await h.registered.get('qq_send_image').execute({ file: png }, h.exec)
  assert.equal(r.ok, true)
  assert.equal(h.calls[0].action, 'send_group_msg')
  assert.equal(h.calls[0].params.group_id, 2710586329)
})

test('超 imageMaxMB 的本地文件在读取前就拒', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://127.0.0.1:3001', imageMaxMB: 1 })
  const big = join(h.dir, 'big.png')
  await writeFile(big, Buffer.concat([PNG_BYTES, Buffer.alloc(2 * 1048576)]))
  const r = await h.registered.get('qq_send_image').execute({ file: big }, h.exec)
  assert.equal(r.ok, false)
  assert.match(r.reason, /超过 1MB 上限/)
  assert.equal(h.calls.length, 0, '超限不该发出去')
})

test('文件读不出来时返回 ok:false + reason，不抛', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://192.168.1.50:3001' })
  const r = await h.registered.get('qq_send_image').execute({ file: join(h.dir, 'nope.png') }, h.exec)
  assert.equal(r.ok, false)
  assert.match(r.reason, /读不出来/)
  assert.equal(h.calls.length, 0)
})

// ── qq_mface 的收藏图片走同一套逻辑 ──

/** 在会话目录里铺一张「收藏好的图片」：表情包/xxx.png + 表情包收藏.json。 */
async function seedCollectedFace(h, { bytes = PNG_BYTES } = {}) {
  const png = join(h.dir, '表情包', 'face.png')
  await mkdir(dirname(png), { recursive: true })
  await writeFile(png, bytes)
  await writeFile(
    join(h.dir, '表情包收藏.json'),
    JSON.stringify([{ kind: 'image', path: png, summary: '测试图', at: '2026-12-02T00:00:00.000Z' }]),
    'utf8',
  )
  return png
}

test('qq_mface 跨机：收藏的图片按 base64 发', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://192.168.1.50:3001' })
  const png = await seedCollectedFace(h)

  const r = await h.registered.get('qq_mface').execute({ summary: '测试图' }, h.exec)
  assert.equal(r.ok, true)
  assert.equal(r.mode, 'image')
  assert.equal(h.calls[0].params.message[0].data.file, EXPECTED)
  assert.notEqual(h.calls[0].params.message[0].data.file, png)
})

test('qq_mface 本机：收藏的图片原样传路径', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://127.0.0.1:3001' })
  const png = await seedCollectedFace(h)

  const r = await h.registered.get('qq_mface').execute({ summary: '测试图' }, h.exec)
  assert.equal(r.ok, true)
  assert.equal(h.calls[0].params.message[0].data.file, png)
})

test('qq_mface 收藏图超限就不发', { skip: toolSkip }, async () => {
  const h = await harness({ wsUrl: 'ws://127.0.0.1:3001', imageMaxMB: 1 })
  await seedCollectedFace(h, { bytes: Buffer.concat([PNG_BYTES, Buffer.alloc(2 * 1048576)]) })

  const r = await h.registered.get('qq_mface').execute({ summary: '测试图' }, h.exec)
  assert.equal(r.ok, false)
  assert.match(r.reason, /超过 1MB 上限/)
  assert.equal(h.calls.length, 0)
})

// ── 边界：刚好超一点也是超（不能按 MB 四舍五入后再比） ──

test('超限判断按字节比，1MB+1 字节也得拒', { skip: toolSkip }, async () => {
  const oneMB = 1048576
  const bytes = Buffer.concat([PNG_BYTES, Buffer.alloc(oneMB - PNG_BYTES.length + 1)])

  const h = await harness({ wsUrl: 'ws://127.0.0.1:3001', imageMaxMB: 1 })
  const png = join(h.dir, 'almost.png')
  await writeFile(png, bytes)
  const r = await h.registered.get('qq_send_image').execute({ file: png }, h.exec)
  assert.equal(r.ok, false)
  assert.match(r.reason, /超过 1MB 上限/)
  assert.equal(h.calls.length, 0)

  // qq_mface 那条分支同样按字节比
  const h2 = await harness({ wsUrl: 'ws://127.0.0.1:3001', imageMaxMB: 1 })
  await seedCollectedFace(h2, { bytes })
  const r2 = await h2.registered.get('qq_mface').execute({ summary: '测试图' }, h2.exec)
  assert.equal(r2.ok, false)
  assert.match(r2.reason, /超过 1MB 上限/)
  assert.equal(h2.calls.length, 0)
})

// ── http(s) 图片链接：两种部署都直传，不转码、不预检体积 ──

test('图片链接直接交给 NapCat（本机 / 跨机都一样）', { skip: toolSkip }, async () => {
  const url = 'https://gchat.qpic.cn/gchatpic_new/1/2-3-ABCDE/0?term=2'
  for (const wsUrl of ['ws://127.0.0.1:3001', 'ws://192.168.1.50:3001']) {
    // imageMaxMB 故意设成 1：链接拿不到体积，不该被这条限制误伤
    const h = await harness({ wsUrl, imageMaxMB: 1 })
    const r = await h.registered.get('qq_send_image').execute({ file: url }, h.exec)
    assert.equal(r.ok, true, `${wsUrl} 应该能发`)
    assert.equal(h.calls[0].params.message[0].data.file, url, '链接要原样发，不能被当成 base64 编码')
  }

  // 大写 scheme 也认
  const h2 = await harness({ wsUrl: 'ws://192.168.1.50:3001' })
  const upper = 'HTTP://example.com/a.png'
  const r2 = await h2.registered.get('qq_send_image').execute({ file: upper }, h2.exec)
  assert.equal(r2.ok, true)
  assert.equal(h2.calls[0].params.message[0].data.file, upper)
})
