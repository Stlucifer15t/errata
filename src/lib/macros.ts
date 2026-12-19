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
