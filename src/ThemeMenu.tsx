import { useState } from 'react'
import { defaultPreset, matchesPreset, presets, type Preset, type Theme } from './themes'

interface Props {
  theme: Theme
  onChange: (theme: Theme) => void
  disabled: boolean
  initialPreset?: Preset
  onPresetChange?: (preset: Preset) => void
}

export function ThemeMenu({ theme, onChange, disabled, initialPreset = defaultPreset, onPresetChange }: Props) {
  const [selected, setSelected] = useState<Preset>(initialPreset)
  const colors = ['accent', 'text', 'background'] as const

  return <>
    <button className="theme-toggle" popoverTarget="themes" aria-label="Theme" disabled={disabled}>
      <span style={{ background: theme.background, borderColor: theme.accent, color: theme.text }}>Aa</span>
      <span>Theme</span>
    </button>
    <div id="themes" popover="auto" aria-label="Slide theme">
      <fieldset disabled={disabled}>
        <legend>Slide theme</legend>
        <div className="presets">
          {Object.entries(presets).map(([name, preset]) =>
            <button key={name} aria-pressed={name === selected} onClick={() => {
              setSelected(name as Preset)
              onPresetChange?.(name as Preset)
              onChange(preset)
            }}>
              <span style={{ color: preset.text, background: preset.background,
                borderLeftColor: preset.accent, fontFamily: preset.font }} aria-hidden="true">Aa</span>
              {name}
            </button>)}
        </div>
        <label>Font
          <select value={theme.font} onChange={event => onChange({ ...theme, font: event.target.value })}>
            {['Arial', 'Georgia', 'Verdana', 'Times New Roman'].map(font => <option key={font}>{font}</option>)}
          </select>
        </label>
        {colors.map(key => <label key={key}>
          {key[0].toUpperCase() + key.slice(1)}
          <input type="color" value={theme[key]} onChange={event => onChange({ ...theme, [key]: event.target.value })}/>
        </label>)}
        <button className="reset" disabled={matchesPreset(theme, selected)}
          onClick={() => onChange(presets[selected])}>Reset to {selected}</button>
      </fieldset>
    </div>
  </>
}
