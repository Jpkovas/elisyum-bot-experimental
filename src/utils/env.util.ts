export function getRequiredEnv(name: string){
    const value = process.env[name]?.trim()

    if (!value) {
        throw new Error(`${name} is not configured`)
    }

    return value
}

export function getEnvList(name: string){
    return process.env[name]
        ?.split(',')
        .map(value => value.trim())
        .filter(Boolean) || []
}

export function getPositiveIntegerEnv(name: string, fallback: number) {
    const rawValue = process.env[name]
    const parsedValue = rawValue ? Number(rawValue) : fallback

    return Number.isFinite(parsedValue) && parsedValue >= 1 ? Math.floor(parsedValue) : fallback
}
