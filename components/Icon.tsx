import React from 'react';
import { useIconSet } from './IconProvider';
import { defaultIconMap } from './iconSets/default';
import type { IconName } from './iconSets/types';

export type { IconName };

interface IconProps extends React.SVGProps<SVGSVGElement> {
  name: IconName;
  className?: string;
}

const Icon: React.FC<IconProps> = ({ name, ...rest }) => {
  const { iconSet, activeIconMap } = useIconSet();
  const IconComponent = (iconSet !== 'default' ? activeIconMap?.[name] : undefined) || defaultIconMap[name];

  if (!IconComponent) {
    console.warn(`Icon "${name}" not found in set "${iconSet}" or default set.`);
    return null;
  }

  const props = { ...rest, strokeWidth: iconSet === 'heroicons' ? 2 : rest.strokeWidth };

  return <IconComponent {...props} />;
};

export default Icon;
