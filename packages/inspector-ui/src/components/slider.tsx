import './slider.css';

export function Slider({
  value,
  onChange,
  min = 0,
  max = 100,
  step,
  label,
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
}) {
  const share = ((value - min) / (max - min)) * 100;
  return (
    <input
      className="dh-slider"
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      style={{ '--dh-value': share + '%' } as React.CSSProperties}
      onChange={(event) => onChange(Number(event.target.value))}
    />
  );
}
