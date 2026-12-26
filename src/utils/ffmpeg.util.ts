import type ffmpeg from 'fluent-ffmpeg'
import fs from 'fs-extra'

export function removeFileIfExists(filePath?: string) {
    if (filePath && fs.existsSync(filePath)) {
        fs.unlinkSync(filePath)
    }
}

export function runFfmpegToFile(command: ReturnType<typeof ffmpeg>, outputPath: string, timeoutMessage: string, timeoutMs: number) {
    return new Promise<void>((resolve, reject) => {
        let settled = false
        const timeoutId = setTimeout(() => {
            command.kill('SIGKILL')
            finish(reject, new Error(timeoutMessage))
        }, timeoutMs)

        const finish = (callback: (value?: any) => void, value?: any) => {
            if (settled) {
                return
            }

            settled = true
            clearTimeout(timeoutId)
            callback(value)
        }

        command
            .on('end', () => finish(resolve))
            .on('error', (err: Error) => finish(reject, err))
            .save(outputPath)
    })
}
