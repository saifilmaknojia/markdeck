// Slide colors are independent of the editor's light/dark switch.
export const presets = {
  Minimal: { background: '#ffffff', text: '#20214d', accent: '#5653df', font: 'Arial' },
  Executive: { background: '#faf7ef', text: '#163e39', accent: '#bf853a', font: 'Georgia' },
  Midnight: { background: '#141a32', text: '#f2f5ff', accent: '#65dfc4', font: 'Verdana' },
}

export type Preset = keyof typeof presets
export type Theme = typeof presets.Minimal
export const defaultPreset: Preset = 'Executive'

// Moving a color picker back to the original value also restores the preset.
export function matchesPreset(theme: Theme, preset: Preset) {
  const defaults = presets[preset]
  return theme.accent === defaults.accent && theme.background === defaults.background
    && theme.text === defaults.text && theme.font === defaults.font
}
