import React from 'react';
import type { IconSet } from '../../types';

export type IconName =
  | 'alertCircle'
  | 'bookmark'
  | 'brainCircuit'
  | 'check'
  | 'checkCircle'
  | 'chevronDown'
  | 'chevronRight'
  | 'chevronUp'
  | 'clock'
  | 'eye'
  | 'zap'
  | 'clipboard'
  | 'code'
  | 'copy'
  | 'cpu'
  | 'downloadCloud'
  | 'file'
  | 'fileCode'
  | 'filePlus'
  | 'fileText'
  | 'folder'
  | 'folderOpen'
  | 'globe'
  | 'gpu'
  | 'hammer'
  | 'identity'
  | 'info'
  | 'lightbulb'
  | 'messagePlus'
  | 'messageSquare'
  | 'model'
  | 'moon'
  | 'palette'
  | 'panelLeftClose'
  | 'panelLeftOpen'
  | 'paperclip'
  | 'play'
  | 'plus'
  | 'ram'
  | 'refresh'
  | 'search'
  | 'send'
  | 'server'
  | 'settings'
  | 'sliders'
  | 'sparkles'
  | 'spinner'
  | 'stop'
  | 'sun'
  | 'terminal'
  | 'trash'
  | 'uploadCloud'
  | 'x'
  | 'xCircle';

export type IconComponentType = React.ElementType;
export type IconMap = Record<IconName, IconComponentType>;
export type PartialIconMap = Partial<Record<IconName, IconComponentType>>;

export const AnimatedSpinner: React.FC<{ IconComponent: React.ElementType; className?: string }> = ({
  IconComponent,
  className,
  ...rest
}) => React.createElement(IconComponent, { ...rest, className: `${className || ''} animate-spin` });

declare global {
  interface Window {
    __LOCAL_LLM_ICON_SETS__?: Partial<Record<IconSet, PartialIconMap>>;
    __LOCAL_LLM_REACT__?: typeof React;
    __LOCAL_LLM_JSX_RUNTIME__?: unknown;
  }
}

export const registerIconSet = (setName: Exclude<IconSet, 'default'>, map: PartialIconMap) => {
  if (typeof window === 'undefined') return;
  if (!window.__LOCAL_LLM_ICON_SETS__) {
    window.__LOCAL_LLM_ICON_SETS__ = {};
  }
  window.__LOCAL_LLM_ICON_SETS__[setName] = map;
};
