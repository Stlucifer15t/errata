/**
 * Prompt macros. `{{user}}` resolves to the persona name from global settings
 * (Settings > Persona), `{{user_description}}` to its description. Unknown
 * macros (e.g. `{{count}}`, `{{characterName}}`) are left untouched so the
 * agent-specific template replacers keep working.
 */
import { getGlobalConfig } from '../config/storage'

export interface MacroVars {
  user: string
  userDescription: string
}

export const DEFAULT_USER_NAME = 'User'

export async function getMacroVars(dataDir: string, overrides?: Partial<MacroVars>): Promise<MacroVars> {
  const config = await getGlobalConfig(dataDir)
  const name = (overrides?.user ?? config.persona?.name ?? '').trim()
  const description = (overrides?.userDescription ?? config.persona?.description ?? '').trim()
  return {
    user: name || DEFAULT_USER_NAME,
    userDescription: description,
  }
}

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

export async function expandMessagesMacros<T extends { content: string }>(
  messages: T[],
  dataDir: string,
  overrides?: Partial<MacroVars>,
): Promise<T[]> {
  const vars = await getMacroVars(dataDir, overrides)
  return messages.map((msg) => ({ ...msg, content: expandMacros(msg.content, vars) }))
}
