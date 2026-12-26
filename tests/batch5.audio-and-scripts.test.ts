import { Database } from "bun:sqlite"
import { mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { expect, test } from "bun:test"

test("save audio rejects oversized quoted media before downloading it", async () => {
    const { saveCommand } = await import("../src/commands/utility.functions.commands.ts")

    await expect(saveCommand({} as any, { prefix: "!" } as any, {
        isQuoted: true,
        args: ["grande"],
        text_command: "grande",
        sender: "5511999990004@s.whatsapp.net",
        chat_id: "120363audio@g.us",
        wa_message: {},
        quotedMessage: {
            type: "audioMessage",
            media: {
                mimetype: "audio/ogg; codecs=opus",
                file_length: 11 * 1024 * 1024,
                seconds: 5,
            },
            wa_message: {},
        },
    } as any)).rejects.toThrow(/grande|limite|tamanho/i)

})

test("save audio rejects unsupported MIME types before downloading them", async () => {
    const { saveCommand } = await import("../src/commands/utility.functions.commands.ts")

    await expect(saveCommand({} as any, { prefix: "!" } as any, {
        isQuoted: true,
        args: ["documento"],
        text_command: "documento",
        sender: "5511999990005@s.whatsapp.net",
        chat_id: "120363audio@g.us",
        wa_message: {},
        quotedMessage: {
            type: "audioMessage",
            media: {
                mimetype: "application/pdf",
                file_length: 1024,
                seconds: 5,
            },
            wa_message: {},
        },
    } as any)).rejects.toThrow(/formato|mime|audio/i)

})

test("legacy owners survive explicit migration and normal startup does not rebuild saved_audios", () => {
    const cwd = mkdtempSync(join(tmpdir(), "elisyum-legacy-"))
    mkdirSync(join(cwd, "storage"))
    const filename = join(cwd, "storage/bot.db")
    const db = new Database(filename)
    const boot = () => Bun.spawnSync([process.execPath, "-e", "import " + JSON.stringify(new URL("../src/database/db.ts", import.meta.url).href)], { cwd })
    try {
        db.run("CREATE TABLE saved_audios (id INTEGER PRIMARY KEY, user_jid TEXT, audio_name TEXT, file_path TEXT, mime_type TEXT, seconds INTEGER, ptt BOOLEAN, created_at DATETIME, UNIQUE(user_jid,audio_name))")
        db.run("INSERT INTO saved_audios (user_jid, audio_name, file_path, mime_type) VALUES ('a','same','a.opus','audio/ogg'), ('b','same','b.opus','audio/ogg')")
        const refused = boot()
        expect(refused.exitCode).not.toBe(0)
        expect(refused.stderr.toString()).toContain("migrate-audios-to-global.ts")
        expect(db.query("SELECT user_jid FROM saved_audios ORDER BY id").all()).toEqual([{ user_jid: "a" }, { user_jid: "b" }])

        const result = Bun.spawnSync([process.execPath, join(import.meta.dir, "../scripts/migrate-audios-to-global.ts")], { cwd })
        expect(result.exitCode, result.stderr.toString()).toBe(0)
        expect(db.query("SELECT owner_jid FROM saved_audios").get()).toEqual({ owner_jid: "b" })
        expect(db.query("SELECT * FROM saved_audios_migration_backup").all()).toHaveLength(2)
        expect(db.query("SELECT * FROM saved_audios_migration_conflicts").all()).toHaveLength(2)
        db.run("CREATE INDEX sentinel ON saved_audios(seconds)")
        const startup = boot()
        expect(startup.exitCode, startup.stderr.toString()).toBe(0)
        expect(db.query("SELECT name FROM sqlite_master WHERE name='sentinel'").get()).toBeTruthy()
    } finally {
        db.close()
        rmSync(cwd, { recursive: true, force: true })
    }
})

test("installer writes the run wrapper in the current project root", async () => {
    const installer = await Bun.file(new URL("../scripts/setup/install.sh", import.meta.url)).text()

    expect(installer).toContain('cat > ./run.sh')
    expect(installer).toContain('chmod +x ./run.sh')
    expect(installer).not.toContain('cat > elisyum-bot/run.sh')
    expect(installer).not.toContain('chmod +x elisyum-bot/run.sh')
})
