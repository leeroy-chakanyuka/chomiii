/** The all-round model of each provider: good at using tools, and not the dearest. Its version is left open, so a new one is found by itself. */
const EVERYDAY: Record<string, RegExp> = {
  gemini: /^(models\/)?gemini-[\d.]+-flash$/,
  openai: /^gpt-[\d.]+$/,
  anthropic: /^claude-sonnet-[\d-]+$/,
  xai: /^grok-[\d.-]+$/,
  openrouter: /^google\/gemini-[\d.]+-flash$/,
  groq: /^openai\/gpt-oss-\d+b$/,
  deepseek: /^deepseek-chat$/,
}
/** A date in a name, like 20250929, is not a version. */
const version = (name: string) => (name.match(/\d+/g) ?? []).map(Number).filter(part => part < 1000)

export function goodModel(provider: string, models: string[]): string | undefined {
  if (provider === 'ollama' || (provider === 'custom' && models.length === 1)) return models[0]
  const fits = models.filter(name => EVERYDAY[provider]?.test(name))
  return fits.sort((a, b) => {
    const left = version(a), right = version(b)
    for (let index = 0; index < Math.max(left.length, right.length); index++) {
      const more = (right[index] ?? 0) - (left[index] ?? 0)
      if (more) return more
    }
    return 0
  })[0]
}
