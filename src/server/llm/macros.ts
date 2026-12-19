/**
 * Prompt macros. `{{user}}` resolves to the active persona's name from global
 * settings (Settings > Persona), `{{user_description}}` to its description.
 * The pure expansion lives in `@/lib/macros` (shared with the client); this
 * module resolves the persona and applies it to compiled messages.
 */
import { getGlobalConfig } from '../config/storage'
import { getActivePersona } from '../config/schema'
import { DEFAULT_USER_NAME, expandMacros, type MacroVars } from '@/lib/macros'

export { DEFAULT_USER_NAME, expandMacros }
export type { MacroVars }

export async function getMacroVars(dataDir: string, overrides?: Partial<MacroVars>): Promise<MacroVars> {
  const config = await getGlobalConfig(dataDir)
  const active = getActivePersona(config.persona)
  const name = (overrides?.user ?? active?.name ?? '').trim()
  const description = (overrides?.userDescription ?? active?.description ?? '').trim()
  return {
    user: name || DEFAULT_USER_NAME,
    userDescription: description,
  }
}

export async function expandMessagesMacros<T extends { content: string }>(
  messages: T[],
  dataDir: string,
  overrides?: Partial<MacroVars>,
): Promise<T[]> {
  const vars = await getMacroVars(dataDir, overrides)
  return messages.map((msg) => ({ ...msg, content: expandMacros(msg.content, vars) }))
}
