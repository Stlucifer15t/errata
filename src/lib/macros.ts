/**
 * Prompt macros shared by the server (context compilation) and the client
 * (showing already-expanded text). `{{user}}` is the active persona's name,
 * `{{user_description}}` its description. Unknown macros are left untouched
 * so agent-specific templates (`{{count}}`, `{{characterName}}`) keep working.
 */

export interface MacroVars {
  user: string
  userDescription: string
}

export const DEFAULT_USER_NAME = 'User'

const MACRO_RE = /\{\{\s*([a-zA-Z_][\w-]*)\s*\}\}/g

export function expandMacros(text: string, vars: MacroVars): string {
  if (!text || !text.includes('{{')) return text
  return text.replace(MACRO_RE, (match, rawName: string) => {
    switch (rawName.toLowerCase()) {
      case 'user':
      case 'username':
      case 'user_name':
      case 'persona':
        return vars.user
      case 'user_description':
      case 'userdescription':
      case 'persona_description':
        return vars.userDescription
      default:
        return match
    }
  })
}

/** A short note telling the model who the author/user is, or '' when unset. */
export function personaNote(vars: MacroVars): string {
  if (!vars.userDescription) return ''
  return `## Author persona\n${vars.user}: ${vars.userDescription}`
}

/**
 * Append the persona note to the system message (or the first user message
 * when there is no system message), so the model knows the description and
 * not only the name that `{{user}}` substitutes.
 */
export function injectPersonaNote<M extends { role: string; content: string }>(
  messages: M[],
  vars: MacroVars,
): M[] {
  const note = personaNote(vars)
  if (!note) return messages
  const systemIndex = messages.findIndex((m) => m.role === 'system')
  const targetIndex = systemIndex >= 0 ? systemIndex : messages.findIndex((m) => m.role === 'user')
  if (targetIndex < 0) return messages
  return messages.map((m, i) =>
    i === targetIndex ? { ...m, content: `${m.content}\n\n${note}` } : m,
  )
}
