// Os serviços abrem bancos relativos ao diretório de trabalho já no import.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const original = process.cwd()
const sandbox = mkdtempSync(join(tmpdir(), "elisyum-test-"))
mkdirSync(join(sandbox, "storage"))
process.chdir(sandbox)
process.once("exit", () => {
    process.chdir(original)
    rmSync(sandbox, { recursive: true, force: true })
})
