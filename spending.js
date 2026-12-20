// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: green; icon-glyph: dollar-sign;

// ─────────────────────────────────────────────────────────────
// Spending Tracker
//   • Widget: this month's total, today/this week, recent entries.
//   • Tap the widget (or run the script): log an expense with a
//     description + price. "Recent" lets you delete entries or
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
  a.addTextField("Description", draft.desc)
  const priceField = a.addTextField("Price", draft.price)
  priceField.setDecimalPadKeyboard()
  a.addAction("Log")
  a.addAction("Recent / Delete")
  a.addCancelAction("Cancel")

  const choice = await a.presentAlert()
  if (choice === -1) return false
  if (choice === 1) {
    await manage(entries)
    return true
  }

  const description = a.textFieldValue(0).trim() || "Untitled"
  const priceText = a.textFieldValue(1)
  const amount = parsePrice(priceText)
  if (amount === null) {
    draft = { desc: description, price: priceText }
    await notice("Enter a valid price", "Use a number greater than 0, like 12.50")
    return true
  }

  entries.push({ date: new Date().toISOString(), description, amount })
  save(entries)
  draft = { desc: "", price: "" }

  const t = totals(entries)
  const done = new Alert()
  done.title = `Logged ${money(amount)}`
  done.message = `${description}\n\nToday ${money(t.today)} · Week ${money(t.week)} · Month ${money(t.month)}`
  done.addAction("Log another")
  done.addCancelAction("Done")
  return (await done.presentAlert()) === 0
}

// ---------- in-app: recent / delete / export ----------
async function manage(entries) {
  if (!entries.length) {
    await notice("Nothing logged yet")
    return
  }
  const recent = entries.map((e, i) => ({ e, i })).slice(-20).reverse()

  const s = new Alert()
  s.title = "Recent expenses"
  s.message = "Tap an entry to delete it."
  s.addAction("📋 Copy all as CSV")
  for (const { e } of recent) {
    s.addAction(`${shortDate(e.date)}  ${e.description} — ${money(e.amount)}`)
  }
  s.addCancelAction("Back")

  const pick = await s.presentSheet()
  if (pick === -1) return
  if (pick === 0) {
    const rows = entries.map(e =>
      `${e.date},"${e.description.replace(/"/g, '""')}",${e.amount.toFixed(2)}`)
    Pasteboard.copy(["date,description,amount", ...rows].join("\n"))
    await notice("Copied", `${entries.length} entries copied to the clipboard.`)
    return
  }

  const { e, i } = recent[pick - 1]
  const c = new Alert()
  c.title = "Delete this entry?"
  c.message = `${shortDate(e.date)}  ${e.description} — ${money(e.amount)}`
  c.addDestructiveAction("Delete")
  c.addCancelAction("Keep")
  if ((await c.presentAlert()) === 0) {
    entries.splice(i, 1)
    save(entries)
  }
}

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
