// icon-color: deep-gray; icon-glyph: sync-alt;
const URL = "https://raw.githubusercontent.com/grantpauker/spending/refs/heads/main/spending.js"
const NAME = "spending.js"

const req = new Request(URL)
const code = await req.loadString()
if (req.response.statusCode !== 200) throw new Error(`Download failed: HTTP ${req.response.statusCode}`)

let fm
try { fm = FileManager.iCloud(); fm.documentsDirectory() } catch (e) { fm = FileManager.local() }
fm.writeString(fm.joinPath(fm.documentsDirectory(), NAME), code)

const a = new Alert()
a.title = `Updated ${NAME}`
a.addAction("OK")
await a.presentAlert()
