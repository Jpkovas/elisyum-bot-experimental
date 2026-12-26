import crypto from 'crypto'
import { askCacheDb } from '../database/db.js'
import { safeCount } from '../utils/privacy.util.js'

/**
 * Normaliza pergunta para aumentar hit rate do cache
 * - Remove pontuação
 * - Converte para lowercase
 * - Remove espaços extras
 * - Remove acentos
 */
function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // Remove acentos
    .replace(/[^\w\s]/g, ' ') // Remove pontuação
    .replace(/\s+/g, ' ') // Remove espaços duplicados
    .trim()
}

/**
 * Gera hash SHA-256 da pergunta normalizada
 */
export function generateQuestionHash(question: string): string {
  const normalized = normalizeQuestion(question)
  return crypto
    .createHash('sha256')
    .update(normalized)
    .digest('hex')
}

/**
 * Determina tipo de usuário para cache
 */
export function getUserType(isBotOwner: boolean, isGroupAdmin: boolean): string {
  if (isBotOwner) return 'owner'
  if (isGroupAdmin) return 'admin'
  return 'user'
}

/**
 * Consulta apenas a chave normalizada: cada acerto também atualiza o contador no SQLite.
 */
export async function getCachedAnswer(
  question: string, 
  isBotOwner: boolean, 
  isGroupAdmin: boolean
): Promise<string | null> {
  const userType = getUserType(isBotOwner, isGroupAdmin)
  const questionHash = generateQuestionHash(question)
  const cached = askCacheDb.get(questionHash, userType)

  if (cached) {
    console.log(`[ASK-CACHE] ✅ Cache HIT hash=${questionHash.slice(0, 12)} len=${safeCount(question)} hits=${cached.hit_count}`)
    return cached.answer
  }
  
  console.log(`[ASK-CACHE] ❌ Cache MISS hash=${questionHash.slice(0, 12)} len=${safeCount(question)}`)
  return null
}

/**
 * Salva resposta no cache
 */
export function setCachedAnswer(
  question: string, 
  answer: string, 
  isBotOwner: boolean, 
  isGroupAdmin: boolean
): void {
  const userType = getUserType(isBotOwner, isGroupAdmin)
  const questionHash = generateQuestionHash(question)
  
  askCacheDb.set(questionHash, question, answer, userType)
  console.log(`[ASK-CACHE] 💾 Salvou resposta hash=${questionHash.slice(0, 12)} len=${safeCount(question)} user_type=${userType}`)
}

/**
 * Executa manutenção do cache (limpeza + limite)
 */
export function performCacheMaintenance(): void {
  console.log('[ASK-CACHE] 🔧 Iniciando manutenção do cache...')
  
  const oldEntriesRemoved = askCacheDb.cleanOld()
  const limitEntriesRemoved = askCacheDb.enforceLimit(500)
  
  const stats = askCacheDb.stats()
  console.log(`[ASK-CACHE] ✅ Manutenção concluída:`)
  console.log(`  - Entradas antigas removidas: ${oldEntriesRemoved}`)
  console.log(`  - Entradas por limite removidas: ${limitEntriesRemoved}`)
  console.log(`  - Total de entradas no cache: ${stats.total}`)
}
