import { afterEach, beforeEach, expect, mock, test } from "bun:test"

const logs: string[] = []
const originalConsoleLog = console.log

const askCacheGetMock = mock((_hash: string, _role: string): { answer: string, hit_count: number } | null => null)
const askCacheSetMock = mock(() => undefined)

mock.module("../src/database/db.js", () => ({
    askCacheDb: {
        get: askCacheGetMock,
        set: askCacheSetMock,
        cleanOld: mock(() => 0),
        enforceLimit: mock(() => 0),
        stats: mock(() => ({ total: 0, topQuestions: [] })),
    },
}))

const { generateQuestionHash, getCachedAnswer, setCachedAnswer } = await import("../src/helpers/ask.cache.helper.ts")

beforeEach(() => {
    logs.length = 0
    askCacheGetMock.mockClear()
    askCacheSetMock.mockClear()
    console.log = (...args: unknown[]) => {
        logs.push(args.map(String).join(" "))
    }
})

afterEach(() => {
    console.log = originalConsoleLog
})

test("ask cache hit/miss/save logs never include raw question text", async () => {
    const secretQuestion = "qual comando usa o segredo ultra-secreto 123"

    expect(await getCachedAnswer(secretQuestion, false, false)).toBeNull()
    askCacheGetMock.mockReturnValueOnce({ hit_count: 1, answer: "answer" })
    expect(await getCachedAnswer(secretQuestion, false, false)).toBe("answer")
    setCachedAnswer(secretQuestion, "answer", false, false)

    const output = logs.join("\n")
    expect(output).not.toContain(secretQuestion)
    expect(output).not.toContain("ultra-secreto")
    expect(output).toContain("hash=")
})

test("one normalized lookup per question, scoped to the current role", async () => {
    askCacheGetMock.mockReturnValueOnce({ answer: "resposta", hit_count: 2 })
    expect(await getCachedAnswer("Como JOGAR?", false, true)).toBe("resposta")
    expect(await getCachedAnswer("como jogar", false, false)).toBeNull()
    expect(askCacheGetMock.mock.calls).toEqual([
        [generateQuestionHash("como jogar"), "admin"],
        [generateQuestionHash("como jogar"), "user"],
    ])
})
