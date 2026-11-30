import React from 'react';
import { useTooltipTrigger } from '../../hooks/useTooltipTrigger';

export const PREDEFINED_COLORS = [
  // Grayscale
  '#f8fafc', '#f1f5f9', '#e2e8f0', '#94a3b8', '#64748b', '#334155', '#1e293b', '#0f172a',
  // Accent Colors
  '#ef4444', '#f97316', '#f59e0b', '#10b981', '#3b82f6', '#6366f1', '#8b5cf6', '#ec4899',
];

const ColorSwatchButton: React.FC<{ color: string; isSelected: boolean; onSelect: (color: string) => void }> = ({
  color,
  isSelected,
  onSelect,
}) => {
  const tooltipProps = useTooltipTrigger(color);
  return (
    <button
      type="button"
      {...tooltipProps}
      onClick={() => onSelect(color)}
      className={`w-7 h-7 rounded-full border-2 transition-all ${
        isSelected
          ? 'ring-2 ring-offset-2 ring-offset-[--bg-secondary] ring-[--border-focus] border-[--border-focus]'
          : 'border-transparent hover:border-[--border-secondary]'
      }`}
      style={{ backgroundColor: color }}
      aria-label={color}
    />
  );
};

export const ColorSelector: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <div>
    <label className="block text-sm font-medium text-[--text-muted] mb-2">{label}</label>
    <div className="flex flex-wrap gap-2">
      {PREDEFINED_COLORS.map(color => (
        <ColorSwatchButton
          key={color}
          color={color}
          isSelected={value.toLowerCase() === color.toLowerCase()}
          onSelect={onChange}
        />
      ))}
    </div>
  </div>
);

export const PreviewBox: React.FC<{ label: string; bgColor: string; textColor: string }> = ({
  label,
  bgColor,
  textColor,
}) => (
  <div>
    <h4 className="text-sm font-medium text-[--text-muted] mb-2">{label}</h4>
    <div
      style={{ backgroundColor: bgColor, color: textColor }}
      className="p-3 rounded-lg border border-[--border-secondary] transition-colors"
    >
      <p className="font-semibold">Aa Bb Cc</p>
      <p className="text-xs opacity-90">This is a preview of the message style.</p>
    </div>
  </div>
);
