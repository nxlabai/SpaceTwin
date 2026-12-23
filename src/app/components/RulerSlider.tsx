import { useId } from 'react';

interface Props {
  readonly label: string;
  readonly hint?: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Value as shown and as read aloud. */
  readonly shown: string;
  readonly onChange: (value: number) => void;
}

export function RulerSlider({ label, hint, value, min, max, step, shown, onChange }: Props) {
  const id = useId();
  return (
    <div className="slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>{shown}</output>
      <input
        id={id} type="range" min={min} max={max} step={step} value={value} aria-valuetext={shown}
        {...(hint === undefined ? {} : { 'aria-describedby': `${id}-hint` })}
        onChange={(e) => { onChange(e.currentTarget.valueAsNumber); }}
      />
      {hint === undefined ? null : <p id={`${id}-hint`}>{hint}</p>}
    </div>
  );
}
