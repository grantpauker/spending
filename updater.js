// Variables used by Scriptable.
// These must be at the very top of the file. Do not edit.
// icon-color: deep-gray; icon-glyph: sync-alt;

// Install this script in Scriptable as “Track Spending Updater”.
const NAME = "Track Spending.js"
const URL = "https://raw.githubusercontent.com/grantpauker/spending/refs/heads/main/spending.js"

const alert = new Alert()

try {
  const matches = []

  function findScript(fm, cloud) {
    const path = fm.joinPath(fm.documentsDirectory(), NAME)
    if (fm.fileExists(path)) matches.push({ fm, path, cloud })
  }

  try {
    findScript(FileManager.iCloud(), true)
  } catch (err) {
    console.log(`Couldn't check iCloud: ${err.message}`)
  }
  findScript(FileManager.local(), false)

  if (!matches.length) {
    throw new Error(`Couldn't find ${NAME}. Set NAME to the exact script name shown in Scriptable, plus .js.`)
  }
  if (matches.length > 1) {
    throw new Error(`Found ${NAME} in both iCloud and local storage. Neither copy was changed.`)
  }

  const { fm, path, cloud } = matches[0]
  const scriptName = NAME.replace(/\.js$/, "")
  const req = new Request(`${URL}?t=${Date.now()}`)
  const code = await req.loadString()
  if (req.response.statusCode !== 200 || !code.trim()) {
    throw new Error(`Download failed (HTTP ${req.response.statusCode}).`)
  }

  if (cloud && !fm.isFileDownloaded(path)) await fm.downloadFileFromiCloud(path)
  if (fm.readString(path) === code) {
    alert.title = "Already up to date"
    alert.message = `“${scriptName}” already matches the version on GitHub. Nothing was changed.`
  } else {
    fm.writeString(path, code)
    if (fm.readString(path) !== code) {
      throw new Error(`Couldn't verify “${scriptName}” after saving. Run the updater again before opening it.`)
    }
    alert.title = "Update installed"
    alert.message = `Open “${scriptName}” from your Scriptable list to use the new version.`
  }
} catch (err) {
  alert.title = "Update failed"
  alert.message = err.message
}

alert.addAction("OK")
await alert.presentAlert()
Script.complete()
