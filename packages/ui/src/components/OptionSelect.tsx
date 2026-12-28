/**
 * OptionSelect - Desplegable con el estilo de la app (el <select> nativo abre el selector del sistema en Android).
 * Reutiliza los estilos del desplegable de carpetas.
 */

import React, { useState } from 'react';
import './CreateProfileModal.css';

interface OptionSelectProps<T extends string> {
  id?: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}

export default function OptionSelect<T extends string>({ id, value, options, onChange }: OptionSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value) ?? options[0];

  return (
    <div className="folder-dropdown-wrapper">
      <button
        type="button"
        id={id}
        className="folder-dropdown-trigger"
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      >
        <span className="folder-dropdown-label">{selected?.label}</span>
        <span className="folder-dropdown-chevron">▾</span>
      </button>
      {open && (
        <div className="folder-dropdown-menu">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`folder-dropdown-option${option.value === value ? ' folder-dropdown-option--selected' : ''}`}
              onMouseDown={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
