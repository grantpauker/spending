// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-green; icon-glyph: dollar-sign;

// ─────────────────────────────────────────────────────────────
// Spending Tracker
//   • Widget: this month's total, today/this week, recent entries.
//   • Tap the widget (or run the script): log an expense with a
//     description + amount. "Recent expenses" lets you delete entries or
//     copy everything as CSV.
// Data lives in spending-log.json in your Scriptable folder
// (iCloud Drive if enabled, otherwise on-device).
// ─────────────────────────────────────────────────────────────

const CURRENCY = "$"
const WEEK_STARTS_MONDAY = true
const FILE_NAME = "spending-log.json"

// ---------- storage ----------
let fm
try {
  fm = FileManager.iCloud()
  fm.documentsDirectory()
} catch (e) {
  fm = FileManager.local()
}
const path = fm.joinPath(fm.documentsDirectory(), FILE_NAME)

async function load() {
  if (!fm.fileExists(path)) return []
  try {
    if (!fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path)
  } catch (e) {}
  const raw = fm.readString(path)
  try {
    const data = JSON.parse(raw)
    return Array.isArray(data) ? data : []
  } catch (e) {
    // Don't silently overwrite a file we couldn't read.
    throw new Error(`Couldn't read ${FILE_NAME}. Fix or rename it, then try again.`)
  }
}

function save(entries) {
  fm.writeString(path, JSON.stringify(entries))
}

// ---------- helpers ----------
const MONTHS = ["January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"]

function money(n) {
  return CURRENCY + n.toFixed(2)
}

function shortDate(iso) {
  const d = new Date(iso)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function startOfDay(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

function totals(entries) {
  const now = new Date()
  const today = startOfDay(now)
  const week = startOfDay(now)
  const dow = week.getDay() // 0 = Sunday
  week.setDate(week.getDate() - (WEEK_STARTS_MONDAY ? (dow + 6) % 7 : dow))
  const month = new Date(now.getFullYear(), now.getMonth(), 1)

  const t = { today: 0, week: 0, month: 0 }
  for (const e of entries) {
    const d = new Date(e.date)
    if (d >= month) t.month += e.amount
    if (d >= week) t.week += e.amount
    if (d >= today) t.today += e.amount
  }
  return t
}

function parsePrice(text) {
  const cleaned = (text || "").replace(",", ".").replace(/[^0-9.]/g, "")
  const n = parseFloat(cleaned)
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
}

async function notice(title, message) {
  const a = new Alert()
  a.title = title
  if (message) a.message = message
  a.addAction("OK")
  await a.presentAlert()
}

// ---------- in-app: logging ----------
let draft = { desc: "", price: "" }

// Returns true to show the log form again, false to finish.
async function logExpense(entries) {
  const a = new Alert()
  a.title = "Log expense"
  a.addTextField("Description (optional)", draft.desc)
  const priceField = a.addTextField(`Amount (e.g. ${CURRENCY}12.50)`, draft.price)
  priceField.setDecimalPadKeyboard()
  a.addAction("Save expense")
  a.addAction("Recent expenses")
  a.addCancelAction("Cancel")

  const choice = await a.presentAlert()
  if (choice === -1) return false
  draft = { desc: a.textFieldValue(0), price: a.textFieldValue(1) }
  if (choice === 1) {
    await manage(entries)
    return true
  }

  const description = draft.desc.trim() || "Untitled"
  const amount = parsePrice(draft.price)
  if (amount === null) {
    await notice("Enter an amount", "Use a number greater than zero, such as 12.50.")
    return true
  }

  entries.push({ date: new Date().toISOString(), description, amount })
  save(entries)
  draft = { desc: "", price: "" }

  const t = totals(entries)
  const done = new Alert()
  done.title = `Saved ${money(amount)}`
  done.message = `${description}\n\nToday: ${money(t.today)}\nThis week: ${money(t.week)}\nThis month: ${money(t.month)}`
  done.addAction("Done")
  done.addAction("Log another")
  return (await done.presentAlert()) === 1
}

// ---------- in-app: recent / delete / export ----------
const RECENT_LIMIT = 20

function recentData(entries) {
  return {
    total: entries.length,
    rows: entries.slice(-RECENT_LIMIT).reverse().map((e, offset) => ({
      index: entries.length - 1 - offset,
      description: e.description,
      date: shortDate(e.date),
      amount: money(e.amount)
    }))
  }
}

async function manage(entries) {
  if (!entries.length) {
    await notice("No expenses yet", "Saved expenses will appear here.")
    return
  }

  const view = new WebView()
  await view.loadHTML(RECENT_PAGE)
  await view.evaluateJavaScript(`render(${JSON.stringify(recentData(entries))})`)

  let dismissed = false
  const closed = view.present().then(() => { dismissed = true; return null })
  while (!dismissed) {
    const request = await Promise.race([closed, view.evaluateJavaScript("nextAction(completion)", true)])
    if (dismissed) break
    const action = JSON.parse(request)
    let data = null
    let message
    try {
      if (action.type === "csv") {
        const rows = entries.map(e =>
          `${e.date},"${e.description.replace(/"/g, '""')}",${e.amount.toFixed(2)}`)
        Pasteboard.copy(["date,description,amount", ...rows].join("\n"))
        message = "All expenses copied as CSV."
      } else if (action.type === "delete" && Number.isInteger(action.index) &&
                 action.index >= Math.max(0, entries.length - RECENT_LIMIT) && action.index < entries.length) {
        const next = entries.slice()
        next.splice(action.index, 1)
        save(next)
        entries.splice(action.index, 1)
        data = recentData(entries)
        message = "Expense deleted."
      } else {
        message = "That action is no longer available."
      }
    } catch (err) {
      message = `Couldn't finish: ${err.message}`
    }
    await Promise.race([closed, view.evaluateJavaScript(`finish(${JSON.stringify(data)}, ${JSON.stringify(message)})`)])
  }
}

// The page is local; expense text is inserted as text, never as HTML.
const RECENT_PAGE = `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Recent expenses</title>
<style>
  :root { color-scheme: light dark; --row: #fff; --bg: #f2f2f7; --line: #dddde3; --muted: #66666e; --red: #bd2020; }
  @media (prefers-color-scheme: dark) {
    :root { --row: #222226; --bg: #111113; --line: #444449; --muted: #b0b0b8; --red: #ac2323; }
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px; padding-bottom: max(20px, env(safe-area-inset-bottom)); background: var(--bg); font-family: system-ui, sans-serif; font: -apple-system-body; }
  header { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 16px; justify-content: space-between; }
  h1 { font-size: 1.35em; margin: 0; }
  button { font: inherit; color: inherit; cursor: pointer; min-height: 44px; }
  .control { border: 1px solid var(--line); border-radius: 10px; background: var(--row); padding: 0 12px; }
  #summary, #status, small { color: var(--muted); }
  #status { min-height: 1.3em; margin: 8px 0; }
  #list { list-style: none; padding: 0; margin: 0; border-radius: 12px; overflow: hidden; }
  li { position: relative; overflow: hidden; border-bottom: 1px solid var(--line); }
  li:last-child { border-bottom: 0; }
  .remove { position: absolute; inset: 0 0 0 auto; width: 88px; border: 0; background: var(--red); color: white; }
  .front { position: relative; z-index: 1; display: flex; align-items: center; gap: 8px; padding: 8px 8px 8px 12px; background: var(--row); touch-action: pan-y; user-select: none; transition: transform .18s ease; }
  .open .front { transform: translateX(-88px); }
  .details { flex: 1; min-width: 0; }
  .description { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .amount { white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 600; }
  .more { border: 0; background: transparent; width: 44px; padding: 0; font-weight: bold; }
  dialog { max-width: min(320px, calc(100% - 32px)); border: 1px solid var(--line); border-radius: 16px; background: var(--row); color: inherit; }
  dialog::backdrop { background: #0007; }
  dialog p { overflow-wrap: anywhere; }
  dialog form { display: flex; justify-content: flex-end; gap: 8px; }
  .danger { background: var(--red); color: white; border: 0; }
  @media (prefers-reduced-motion: reduce) { .front { transition: none; } }
</style>
<header><h1>Recent expenses</h1><button class="control" id="copy">Copy all as CSV</button></header>
<p id="summary"></p>
<p id="status" role="status"></p>
<ul id="list"></ul>
<dialog id="confirm" aria-labelledby="confirmTitle">
  <h2 id="confirmTitle">Delete this expense?</h2>
  <p id="selected"></p>
  <form method="dialog">
    <button class="control" value="keep" autofocus>Keep</button>
    <button class="control danger" value="delete">Delete</button>
  </form>
</dialog>
<script>
  const list = document.getElementById('list')
  const copy = document.getElementById('copy')
  const status = document.getElementById('status')
  const confirmBox = document.getElementById('confirm')
  let openRow, selectedIndex, waiting, queued, busy = false

  // Scriptable receives one action, responds, then starts listening again.
  function nextAction(callback) {
    if (queued) {
      const action = queued
      queued = null
      callback(action)
    } else waiting = callback
  }
  function send(action) {
    if (busy) return
    busy = copy.disabled = true
    status.textContent = ''
    const request = JSON.stringify(action)
    if (waiting) {
      const callback = waiting
      waiting = null
      callback(request)
    } else queued = request
  }
  function finish(data, message) {
    if (data) render(data)
    status.textContent = message
    busy = copy.disabled = false
  }

  function showDelete(row, open) {
    if (openRow && openRow !== row) showDelete(openRow, false)
    row.classList.toggle('open', open)
    row.querySelector('.remove').hidden = !open
    row.querySelector('.more').setAttribute('aria-expanded', String(open))
    openRow = open ? row : null
  }

  function enableSwipe(row, front, remove) {
    let start
    front.addEventListener('pointerdown', e => {
      if (busy || !e.isPrimary || e.pointerType === 'mouse' || e.target.closest('button')) return
      start = { id: e.pointerId, x: e.clientX, y: e.clientY, open: openRow === row }
    })
    front.addEventListener('pointermove', e => {
      if (!start || e.pointerId !== start.id) return
      const dx = e.clientX - start.x
      const dy = e.clientY - start.y
      if (!start.swiping) {
        if (Math.abs(dx) < 9 || Math.abs(dx) <= Math.abs(dy)) return
        if (dx > 0 && !start.open) return
        start.swiping = true
        showDelete(row, true)
        front.style.transition = 'none'
      }
      const width = remove.offsetWidth
      front.style.transform = 'translateX(' + Math.min(0, Math.max(-width, (start.open ? -width : 0) + dx)) + 'px)'
    })
    function end(e) {
      if (!start || e.pointerId !== start.id) return
      const { x, open, swiping } = start
      start = null
      if (!swiping) return
      const dx = e.clientX - x
      showDelete(row, e.type === 'pointercancel' ? open : open ? dx < 32 : dx <= -32)
      front.style.transition = front.style.transform = ''
    }
    front.addEventListener('pointerup', end)
    front.addEventListener('pointercancel', end)
  }

  function element(tag, className, text) {
    const node = document.createElement(tag)
    node.className = className
    if (text != null) node.textContent = text
    return node
  }
  function render(data) {
    openRow = null
    document.getElementById('summary').textContent = !data.rows.length ? 'No expenses yet.' :
      (data.total > data.rows.length ? 'Latest ' + data.rows.length + ' of ' + data.total + '. ' : '') +
      'Swipe left or tap ··· to delete.'
    list.replaceChildren()
    for (const entry of data.rows) {
      const row = element('li', 'expense')
      const remove = element('button', 'remove', 'Delete')
      remove.hidden = true
      remove.onclick = () => {
        if (busy) return
        selectedIndex = entry.index
        document.getElementById('selected').textContent = entry.description + ' · ' + entry.amount + ' · ' + entry.date
        confirmBox.returnValue = 'keep'
        confirmBox.showModal()
      }
      const front = element('div', 'front')
      const details = element('div', 'details')
      details.append(element('div', 'description', entry.description), element('small', '', entry.date))
      const more = element('button', 'more', '···')
      more.setAttribute('aria-label', 'Delete options for ' + entry.description)
      more.setAttribute('aria-expanded', 'false')
      more.onclick = () => { if (!busy) showDelete(row, openRow !== row) }
      front.append(details, element('span', 'amount', entry.amount), more)
      row.append(front, remove)
      list.append(row)
      enableSwipe(row, front, remove)
    }
  }
  copy.onclick = () => send({ type: 'csv' })
  confirmBox.addEventListener('close', () => {
    if (confirmBox.returnValue === 'delete') send({ type: 'delete', index: selectedIndex })
  })
</script>
</html>`

// ---------- widget ----------
const BG = Color.dynamic(new Color("#FFFFFF"), new Color("#1C1C1E"))
const FG = Color.dynamic(new Color("#111111"), new Color("#F2F2F7"))
const DIM = Color.dynamic(new Color("#6E6E73"), new Color("#A1A1A6"))
const ACCENT = Color.dynamic(new Color("#248A3D"), new Color("#30D158"))

function addText(stack, str, font, color, lines = 1) {
  const t = stack.addText(str)
  t.font = font
  t.textColor = color
  t.lineLimit = lines
  t.minimumScaleFactor = 0.6
  return t
}

function addStat(stack, label, value) {
  const s = stack.addStack()
  s.layoutVertically()
  addText(s, label.toUpperCase(), Font.semiboldSystemFont(9), DIM)
  addText(s, money(value), Font.semiboldRoundedSystemFont(13), FG)
}

function addRecent(stack, entries, count) {
  const recent = entries.slice(-count).reverse()
  if (!recent.length) {
    addText(stack, "No expenses yet", Font.systemFont(12), DIM)
    return
  }
  for (const e of recent) {
    const row = stack.addStack()
    row.layoutHorizontally()
    row.centerAlignContent()
    addText(row, e.description, Font.systemFont(12), FG)
    row.addSpacer()
    addText(row, money(e.amount), Font.mediumRoundedSystemFont(12), FG)
    stack.addSpacer(3)
  }
}

function buildWidget(entries) {
  const family = config.widgetFamily || "medium"
  const t = totals(entries)
  const monthLabel = MONTHS[new Date().getMonth()].toUpperCase()

  const w = new ListWidget()
  w.url = URLScheme.forRunningScript()
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000)

  // Lock Screen widgets
  if (family.startsWith("accessory")) {
    if (family === "accessoryRectangular") {
      addText(w, monthLabel, Font.semiboldSystemFont(10), Color.white())
      addText(w, money(t.month), Font.boldRoundedSystemFont(18), Color.white())
      addText(w, `Today ${money(t.today)}`, Font.systemFont(11), Color.white())
    } else {
      addText(w, money(t.month), Font.boldRoundedSystemFont(14), Color.white())
    }
    return w
  }

  w.backgroundColor = BG
  w.setPadding(14, 14, 14, 14)

  if (family === "small") {
    addText(w, monthLabel, Font.semiboldSystemFont(10), DIM)
    addText(w, money(t.month), Font.boldRoundedSystemFont(26), FG)
    w.addSpacer(6)
    const row = w.addStack()
    addStat(row, "Today", t.today)
    row.addSpacer()
    addStat(row, "Week", t.week)
    w.addSpacer()
    addText(w, "＋ Tap to log", Font.semiboldSystemFont(11), ACCENT)
    return w
  }

  if (family === "medium") {
    const main = w.addStack()
    main.layoutHorizontally()

    const left = main.addStack()
    left.layoutVertically()
    addText(left, monthLabel, Font.semiboldSystemFont(10), DIM)
    addText(left, money(t.month), Font.boldRoundedSystemFont(26), FG)
    left.addSpacer(6)
    const stats = left.addStack()
    addStat(stats, "Today", t.today)
    stats.addSpacer(12)
    addStat(stats, "Week", t.week)
    left.addSpacer()
    addText(left, "＋ Tap to log", Font.semiboldSystemFont(11), ACCENT)

    main.addSpacer(16)

    const right = main.addStack()
    right.layoutVertically()
    addText(right, "RECENT", Font.semiboldSystemFont(10), DIM)
    right.addSpacer(4)
    addRecent(right, entries, 4)
    right.addSpacer()
    return w
  }

  // large / extra large
  addText(w, monthLabel, Font.semiboldSystemFont(11), DIM)
  addText(w, money(t.month), Font.boldRoundedSystemFont(34), FG)
  w.addSpacer(8)
  const stats = w.addStack()
  addStat(stats, "Today", t.today)
  stats.addSpacer(20)
  addStat(stats, "This week", t.week)
  w.addSpacer(14)
  addText(w, "RECENT", Font.semiboldSystemFont(10), DIM)
  w.addSpacer(6)
  addRecent(w, entries, 9)
  w.addSpacer()
  addText(w, "＋ Tap to log", Font.semiboldSystemFont(12), ACCENT)
  return w
}

// ---------- main ----------
try {
  const entries = await load()
  if (config.runsInWidget) {
    Script.setWidget(buildWidget(entries))
  } else {
    while (await logExpense(entries)) {}
  }
} catch (err) {
  if (config.runsInWidget) {
    const w = new ListWidget()
    w.addText("⚠️ " + err.message)
    Script.setWidget(w)
  } else {
    await notice("Error", err.message)
  }
}
Script.complete()
