import { access, constants, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'

const chromiumCandidates = [
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chrome',
  '/snap/bin/chromium',
  '/opt/google/chrome/chrome',
]

async function isExecutable(candidate: string): Promise<boolean> {
  try {
    await access(candidate, constants.X_OK)
    return true
  } catch {
    return false
  }
}

async function resolveChromium(): Promise<string> {
  const configured = process.env.CHROMIUM_PATH?.trim()
  if (configured) {
    if (configured.includes('/') && !(await isExecutable(configured))) {
      throw new Error(`CHROMIUM_PATH is set to "${configured}" but that file is not executable`)
    }
    return configured
  }
  for (const candidate of chromiumCandidates) {
    if (await isExecutable(candidate)) return candidate
  }
  return 'chromium'
}

// Chromium (with --disable-dev-shm-usage) creates /tmp/org.chromium.Chromium.*
// scratch entries and does not reliably remove them, so they pile up on every
// render. Snapshot before spawning and sweep only what this render created,
// which stays safe when several renders run concurrently.
async function chromiumScratchDirs(): Promise<string[]> {
  try {
    return (await readdir(tmpdir())).filter(name => name.startsWith('org.chromium.Chromium.'))
  } catch {
    return []
  }
}

async function sweepChromiumScratch(before: Set<string>): Promise<void> {
  for (const name of await chromiumScratchDirs()) {
    if (before.has(name)) continue
    await rm(path.join(tmpdir(), name), { recursive: true, force: true }).catch(() => {})
  }
}

export async function htmlToPdf(html: string): Promise<Buffer> {
  const executable = await resolveChromium()
  const dir = await mkdtemp(path.join(tmpdir(), 'bizforce-pdf-'))
  const source = path.join(dir, 'document.html')
  const output = path.join(dir, 'document.pdf')
  const profile = path.join(dir, 'profile')
  const scratch = new Set(await chromiumScratchDirs())
  try {
    await writeFile(source, html, 'utf8')
    await new Promise<void>((resolve, reject) => {
      const child = spawn(executable, [
        '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--disable-software-rasterizer', '--hide-scrollbars', '--no-first-run',
        '--no-default-browser-check', '--disable-extensions', '--disable-sync',
        `--user-data-dir=${profile}`,
        '--no-pdf-header-footer', `--print-to-pdf=${output}`, `file://${source}`,
      ], { stdio: ['ignore', 'ignore', 'pipe'] })
      let error = ''
      child.stderr.on('data', chunk => { error += String(chunk) })
      child.once('error', reject)
      child.once('close', async code => {
        if (code !== 0) return reject(new Error(error || `PDF renderer exited with code ${code}`))
        try {
          await access(output, constants.R_OK)
          resolve()
        } catch {
          reject(new Error(error || 'PDF renderer produced no output'))
        }
      })
    })
    return await readFile(output)
  } finally {
    await sweepChromiumScratch(scratch)
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
  }
}

export async function pdfAttachmentFromRoute(req: any, route: string, fileName: string) {
  const port = process.env.PORT || 3000
  const response = await fetch(`http://127.0.0.1:${port}/api${route}`, {
    headers: req.headers.authorization ? { Authorization: req.headers.authorization } : {},
  })
  if (!response.ok) throw new Error(`Could not render PDF attachment (${response.status})`)
  const html = await response.text()
  return { filename: fileName.replace(/[^a-zA-Z0-9._-]/g, '_'), content: await htmlToPdf(html), contentType: 'application/pdf' }
}

export function wantsPdf(req: any): boolean {
  const format = String(req.query?.format ?? '').toLowerCase()
  return format === 'pdf'
}

export function sendPdfResponse(res: any, pdf: Buffer, fileName: string, disposition: 'inline' | 'attachment' = 'inline'): void {
  const safe = fileName.replace(/[^a-zA-Z0-9._-]/g, '_')
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `${disposition}; filename="${safe}"`)
  res.setHeader('Content-Length', String(pdf.length))
  res.send(pdf)
}

// ---------------------------------------------------------------------------
// Auto-fit page sizing
//
// Chromium's --print-to-pdf CLI silently ignores `@page { size: 80mm auto }`
// and falls back to US Letter, so continuous-roll documents (thermal receipts)
// come out as a narrow column on Letter paper. CDP's Page.printToPDF lets us
// pass an explicit paper size, but it still needs a concrete height. So we
// measure the rendered content first, then print to exactly that height.
// ---------------------------------------------------------------------------

const PX_PER_MM = 96 / 25.4
const mmToIn = (mm: number) => mm / 25.4
const pxToMm = (px: number) => px / PX_PER_MM

type SizedPdfOptions = {
  /** Finished paper width, e.g. 80 for 80mm thermal stock. */
  widthMm: number
  /** Unprinted margin on every side. Defaults to 3. */
  marginMm?: number
  minHeightMm?: number
  maxHeightMm?: number
  timeoutMs?: number
}

async function readDevToolsEndpoint(profile: string, deadline: number): Promise<{ port: number; path: string }> {
  const file = path.join(profile, 'DevToolsActivePort')
  while (Date.now() < deadline) {
    try {
      const raw = await readFile(file, 'utf8')
      const [port, wsPath] = raw.split('\n')
      if (port && wsPath) return { port: Number(port.trim()), path: wsPath.trim() }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  throw new Error('PDF renderer did not expose a DevTools endpoint')
}

export async function htmlToPdfSized(html: string, options: SizedPdfOptions): Promise<Buffer> {
  const { widthMm, marginMm = 3, minHeightMm = 20, maxHeightMm = 2000, timeoutMs = 60000 } = options
  const executable = await resolveChromium()
  const dir = await mkdtemp(path.join(tmpdir(), 'bizforce-pdf-fit-'))
  const source = path.join(dir, 'document.html')
  const profile = path.join(dir, 'profile')
  const scratch = new Set(await chromiumScratchDirs())
  let child: ReturnType<typeof spawn> | null = null
  let socket: WebSocket | null = null
  try {
    await writeFile(source, html, 'utf8')
    const deadline = Date.now() + timeoutMs
    child = spawn(executable, [
      '--headless', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
      '--disable-software-rasterizer', '--hide-scrollbars', '--no-first-run',
      '--no-default-browser-check', '--disable-extensions', '--disable-sync',
      `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank',
    ], { stdio: ['ignore', 'ignore', 'pipe'] })
    let stderr = ''
    child.stderr?.on('data', chunk => { stderr += String(chunk) })
    let spawnError: Error | null = null
    child.once('error', error => { spawnError = error })

    const { port, path: wsPath } = await readDevToolsEndpoint(profile, deadline).catch(error => {
      throw spawnError ? new Error(`${error.message} (${spawnError.message})`) : error
    })
    socket = new WebSocket(`ws://127.0.0.1:${port}${wsPath}`)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('PDF renderer websocket timed out')), Math.max(1000, deadline - Date.now()))
      socket!.onopen = () => { clearTimeout(timer); resolve() }
      socket!.onerror = () => { clearTimeout(timer); reject(new Error('PDF renderer websocket failed')) }
    })

    let nextId = 0
    const pending = new Map<number, (message: any) => void>()
    socket.onmessage = event => {
      const message = JSON.parse(String(event.data))
      const waiter = pending.get(message.id)
      if (waiter) { pending.delete(message.id); waiter(message) }
    }
    const send = (method: string, params: any = {}, sessionId?: string) => new Promise<any>((resolve, reject) => {
      const id = ++nextId
      const timer = setTimeout(() => { pending.delete(id); reject(new Error(`PDF renderer timed out on ${method}`)) }, Math.max(2000, deadline - Date.now()))
      pending.set(id, message => { clearTimeout(timer); resolve(message) })
      socket!.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })

    const created = await send('Target.createTarget', { url: 'about:blank' })
    const attached = await send('Target.attachToTarget', { targetId: created.result.targetId, flatten: true })
    const sessionId: string = attached.result.sessionId

    // Measure in print media at the real content width, so wrapping matches print.
    const contentWidthMm = Math.max(20, widthMm - marginMm * 2)
    await send('Page.enable', {}, sessionId)
    // A short viewport matters: documentElement.scrollHeight can never report
    // less than the viewport, which would inflate the measured page height.
    await send('Emulation.setDeviceMetricsOverride', {
      width: Math.round(contentWidthMm * PX_PER_MM), height: 200, deviceScaleFactor: 1, mobile: false,
    }, sessionId)
    await send('Page.navigate', { url: `file://${source}` }, sessionId)

    while (Date.now() < deadline) {
      const state = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true }, sessionId)
      if (state.result?.result?.value === 'complete') break
      await new Promise(resolve => setTimeout(resolve, 100))
    }

    // Navigation can clear emulated media, so (re)apply print once loaded and
    // confirm it actually took effect before trusting any measurement.
    let printActive = false
    for (let attempt = 0; attempt < 5 && !printActive; attempt += 1) {
      await send('Emulation.setEmulatedMedia', { media: 'print' }, sessionId)
      await new Promise(resolve => setTimeout(resolve, 200))
      const check = await send('Runtime.evaluate', { expression: 'matchMedia(\'print\').matches', returnByValue: true }, sessionId)
      printActive = check.result?.result?.value === true
    }
    if (!printActive) throw new Error('Could not switch the PDF renderer into print media')

    const measured = await send('Runtime.evaluate', {
      // box-sizing is border-box, so the bounding rect already covers
      // padding and border - adding them again would double-count.
      expression: `(() => {
        const sheet = document.querySelector('.receipt') || document.body
        const rect = sheet.getBoundingClientRect()
        return Math.ceil(Math.max(rect.height, sheet.scrollHeight))
      })()`,
      returnByValue: true,
    }, sessionId)
    const contentPx: number = Number(measured.result?.result?.value) || 0
    if (!contentPx) throw new Error('Could not measure rendered document height')

    const heightMm = Math.min(maxHeightMm, Math.max(minHeightMm, pxToMm(contentPx) + marginMm * 2))
    const printed = await send('Page.printToPDF', {
      paperWidth: mmToIn(widthMm),
      paperHeight: mmToIn(heightMm),
      marginTop: mmToIn(marginMm),
      marginBottom: mmToIn(marginMm),
      marginLeft: mmToIn(marginMm),
      marginRight: mmToIn(marginMm),
      printBackground: true,
      preferCSSPageSize: false,
      transferMode: 'ReturnAsBase64',
    }, sessionId)
    const data = printed.result?.data
    if (!data) throw new Error(`PDF renderer produced no output${stderr ? `: ${stderr.slice(0, 400)}` : ''}`)
    return Buffer.from(data, 'base64')
  } finally {
    try { socket?.close() } catch {}
    // Chromium keeps the profile directory open until it actually exits, so we
    // must wait for that before removing the temp dir or rm fails with EBUSY
    // and the directory leaks on every render.
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = new Promise<void>(resolve => child!.once('close', () => resolve()))
      // SIGTERM first so Chromium can tear down its own scratch state;
      // SIGKILL only if it refuses to exit.
      child.kill('SIGTERM')
      const stubborn = await Promise.race([exited.then(() => false), new Promise<boolean>(resolve => setTimeout(() => resolve(true), 3000))])
      if (stubborn) {
        child.kill('SIGKILL')
        await Promise.race([exited, new Promise(resolve => setTimeout(resolve, 2000))])
      }
    }
    await sweepChromiumScratch(scratch)
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(async () => {
      await new Promise(resolve => setTimeout(resolve, 250))
      await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {})
    })
  }
}
