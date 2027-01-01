// Chat answers wrap code in a fence.
export const unfenced = (text: string) =>
  /^\s*```[\w-]*[^\S\n]*\n([\s\S]*?)\n?```\s*$/.exec(text)?.[1] ?? text
// Whether text is code that draws something, not a sentence with a sign in it.
export function drawsCode(text: string) {
  const code = unfenced(text).trim()
  return (
    code.length < 2000000 &&
    /^(<[a-z!>]|import\s|const\s|let\s|export\s|(async\s+)?function\s|type\s|interface\s|\/\/|\/\*|["']use client|\()/i.test(code) &&
    /<([a-z][\w.-]*)[^<]*(\/>|<\/|>)/i.test(code) &&
    /\b(class|className|style)\s*=|<style[\s>]|<\/(div|p|h[1-6]|section|main|button|ul|header|article)>/.test(code)
  )
}
