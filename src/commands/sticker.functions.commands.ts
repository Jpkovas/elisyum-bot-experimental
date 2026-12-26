import { GroupMetadata, WASocket } from "@whiskeysockets/baileys"
import { Bot } from "../interfaces/bot.interface.js"
import { Group } from "../interfaces/group.interface.js"
import { Message } from "../interfaces/message.interface.js"
import * as waUtil from '../utils/whatsapp.util.js'
import * as imageUtil from '../utils/image.util.js'
import * as stickerUtil from '../utils/sticker.util.js'
import * as quoteUtil from '../utils/quote.util.js'
import { buildText, messageErrorCommandUsage} from "../utils/general.util.js"
import { UserController } from "../controllers/user.controller.js"
import { getContactFromStore } from "../helpers/contacts.store.helper.js"
import { replaceMentionIdsWithNames } from "../utils/mention.util.js"

// Mensagens dos comandos de sticker (para evitar dependência circular)
const stickerMsgs = {
    s: {
        error_limit: 'O video/gif deve ter no máximo 9 segundos e 10MB.',
        error_message: "Houve um erro ao obter os dados da mensagem.",
        error_no_text: 'A mensagem citada não possui texto.',
        error_too_long: 'A mensagem é muito longa. Máximo de 500 caracteres.',
        author_text: 'Solicitado por: {$1}'
    },
    simg: {
        error_sticker: `Este comando pode ser usado apenas respondendo stickers.`
    },
    ssf: {
        wait: `[AGUARDE] 📸 O fundo da imagem está sendo removido e o sticker será enviado em breve.`,
        error_image: `Este comando é válido apenas para imagens.`,
        error_message: "Houve um erro ao obter os dados da mensagem.",
        author_text: 'Solicitado por: {$1}'
    }
}

const MAX_STICKER_MEDIA_BYTES = 10 * 1024 * 1024
const MAX_STICKER_VIDEO_SECONDS = 9

export function normalizeFileLength(fileLength?: number | Long | null) {
    if (typeof fileLength === 'number') {
        return Number.isFinite(fileLength) ? fileLength : undefined
    }

    if (fileLength && typeof (fileLength as { toNumber?: () => number }).toNumber === 'function') {
        const value = (fileLength as { toNumber: () => number }).toNumber()
        return Number.isFinite(value) ? value : undefined
    }

    return undefined
}

export function validateStickerMedia(type: string, seconds?: number, fileLength?: number | Long | null) {
    const normalizedFileLength = normalizeFileLength(fileLength)

    if (!normalizedFileLength || normalizedFileLength <= 0 || normalizedFileLength > MAX_STICKER_MEDIA_BYTES) {
        throw new Error(stickerMsgs.s.error_limit)
    }

    if (type === 'videoMessage' && typeof seconds === 'number' && Number.isFinite(seconds) && seconds > MAX_STICKER_VIDEO_SECONDS) {
        throw new Error(stickerMsgs.s.error_limit)
    }
}

export function buildSafeStickerMediaUrl(directPath?: string | null) {
    if (!directPath || !directPath.startsWith('/') || directPath.startsWith('//')) {
        throw new Error(stickerMsgs.simg.error_sticker)
    }

    if (directPath.includes('@') || directPath.includes('\\') || directPath.includes('..') || directPath.includes('\0')) {
        throw new Error(stickerMsgs.simg.error_sticker)
    }

    const mediaUrl = new URL(directPath, 'https://mmg.whatsapp.net')

    if (mediaUrl.origin !== 'https://mmg.whatsapp.net') {
        throw new Error(stickerMsgs.simg.error_sticker)
    }

    return mediaUrl.toString()
}

function getGroupParticipantName(participant: GroupMetadata['participants'][number]) {
    const participantData = participant as GroupMetadata['participants'][number] & {
        notify?: string
        name?: string
        verifiedName?: string
    }

    return participantData.notify || participantData.name || participantData.verifiedName
}

function createMentionNameResolver(client: WASocket, group: Group | undefined, userController: UserController) {
    let groupMetadataPromise: Promise<GroupMetadata> | undefined

    return async (mentionedJid: string) => {
        const normalizedMentionedJid = waUtil.normalizeWhatsappJid(mentionedJid) || mentionedJid

        if (group) {
            try {
                groupMetadataPromise ??= client.groupMetadata(group.id)
                const groupMetadata = await groupMetadataPromise
                const participant = groupMetadata.participants.find((participant) => {
                    const normalizedParticipantId = waUtil.normalizeWhatsappJid(participant.id) || participant.id
                    return normalizedParticipantId === normalizedMentionedJid || participant.id === mentionedJid
                })
                const participantName = participant ? getGroupParticipantName(participant) : undefined

                if (participantName?.trim()) {
                    return participantName.trim()
                }
            } catch {
                    console.warn('[STICKER] Metadados de menção indisponíveis.')
            }
        }

        const user = await userController.getUser(normalizedMentionedJid, mentionedJid)

        if (user?.name?.trim()) {
            return user.name.trim()
        }

        const contact = getContactFromStore(normalizedMentionedJid) || getContactFromStore(mentionedJid)
        const contactName = contact?.notify || contact?.name || contact?.verifiedName

        if (contactName?.trim()) {
            return contactName.trim()
        }

        return undefined
    }
}

export async function sCommand(client: WASocket, botInfo: Bot, message: Message, group? : Group){
    let stickerType : "resize" | "contain" | "circle" =  'resize'

    if (message.args[0] === '1') {
        stickerType = 'circle'
    } else if (message.args[0] === '2') {
        stickerType = 'contain'
    }

    let messageData = {
        type : (message.isQuoted) ? message.quotedMessage?.type : message.type,
        message: (message.isQuoted) ? message.quotedMessage?.wa_message  : message.wa_message,
        seconds: (message.isQuoted) ? message.quotedMessage?.media?.seconds : message.media?.seconds,
        fileLength: (message.isQuoted) ? message.quotedMessage?.media?.file_length : message.media?.file_length
    }

    if (!messageData.type || !messageData.message) {
        throw new Error(stickerMsgs.s.error_message)
    }

    // Se for mensagem de texto citada, criar balão do WhatsApp
    if (message.isQuoted && (messageData.type === "conversation" || messageData.type === "extendedTextMessage")) {
        const quotedText = message.quotedMessage?.body || message.quotedMessage?.caption
        
        if (!quotedText) {
            throw new Error(stickerMsgs.s.error_no_text)
        }

        if (quotedText.length > 500) {
            throw new Error(stickerMsgs.s.error_too_long)
        }

        // Obter foto de perfil
        let avatarUrl: string | undefined
        try {
            const profilePicUrl = await client.profilePictureUrl(message.quotedMessage!.sender, 'image')
            avatarUrl = profilePicUrl
        } catch (err) {
            // Se não conseguir obter a foto, continua sem ela
            avatarUrl = undefined
        }

        // Obter nome do autor do grupo
        let authorName = 'Membro do grupo';
        try {
            const quotedSender = message.quotedMessage!.sender;
            const userController = new UserController();

            if (group) {
                try {
                    const metadata = await client.groupMetadata(group.id)
                    const participant = metadata.participants.find(p => p.id === quotedSender)
                    const name = participant && getGroupParticipantName(participant)?.trim()
                    if (name) {
                        authorName = name
                        await userController.setName(quotedSender, authorName)
                    }
                } catch {
                    console.warn('[STICKER] Metadados do grupo indisponíveis.')
                }
            }

            if (authorName === 'Membro do grupo') {
                const name = message.quotedMessage?.pushname?.trim()
                    || (await userController.getUser(quotedSender))?.name?.trim()
                if (name) {
                    authorName = name
                } else {
                    const contact = getContactFromStore(quotedSender)
                    const contactName = (contact?.notify || contact?.name || contact?.verifiedName)?.trim()
                    if (contactName) {
                        authorName = contactName
                        await userController.setName(quotedSender, authorName)
                    }
                }
            }
        } catch {
            console.warn('[STICKER] Não foi possível obter o nome do autor.')
        }

        // Obter horário
        const now = new Date()
        const time = `${now.getHours().toString().padStart(2, '0')}:${now.getMinutes().toString().padStart(2, '0')}`

        const userController = new UserController()
        const stickerText = await replaceMentionIdsWithNames(
            quotedText,
            message.quotedMessage?.mentioned || [],
            createMentionNameResolver(client, group, userController)
        )

        const imageBuffer = await quoteUtil.createWhatsAppBubble({
            text: stickerText,
            authorName: authorName,
            avatarUrl: avatarUrl,
            time: time
        })

        const authorText = buildText(stickerMsgs.s.author_text, message.pushname)
        const stickerBuffer = await stickerUtil.createSticker(imageBuffer, {pack: botInfo.name, author: authorText, fps: 9, type: 'resize'})
        await waUtil.sendSticker(client, message.chat_id, stickerBuffer, {expiration: message.expiration})
        return
    }

    // Comportamento original para imagens/vídeos
    if (messageData.type != "imageMessage" && messageData.type != "videoMessage") {
        throw new Error(messageErrorCommandUsage(botInfo.prefix, message))
    }

    validateStickerMedia(messageData.type, messageData.seconds, messageData.fileLength)
    
    const mediaBuffer = await waUtil.downloadMessageAsBuffer(client, messageData.message)
    const authorText = buildText(stickerMsgs.s.author_text, message.pushname)
    const stickerBuffer = await stickerUtil.createSticker(mediaBuffer, {pack: botInfo.name, author: authorText, fps: 9, type: stickerType})
    await waUtil.sendSticker(client, message.chat_id, stickerBuffer, { expiration: message.expiration })
}

export async function simgCommand(client: WASocket, botInfo: Bot, message: Message, group? : Group){
    if (!message.isQuoted || !message.quotedMessage) {
        throw new Error(messageErrorCommandUsage(botInfo.prefix, message))
    } else if (message.quotedMessage.type != "stickerMessage") {
        throw new Error(stickerMsgs.simg.error_sticker)
    }

    let messageQuotedData = message.quotedMessage.wa_message

    if (messageQuotedData.message?.stickerMessage?.url == "https://web.whatsapp.net") {
        messageQuotedData.message.stickerMessage.url = buildSafeStickerMediaUrl(messageQuotedData.message.stickerMessage.directPath)
    }

    const stickerBuffer = await waUtil.downloadMessageAsBuffer(client, message.quotedMessage.wa_message)
    const imageBuffer = await stickerUtil.stickerToImage(stickerBuffer)
    await waUtil.replyFileFromBuffer(client, message.chat_id, 'imageMessage', imageBuffer, '', message.wa_message, {expiration: message.expiration, mimetype: 'image/png'})
}
