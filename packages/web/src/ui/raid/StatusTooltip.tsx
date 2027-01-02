import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { StatusTooltipContent } from './statusEffectInfo';

export interface StatusTooltipProps {
  content: StatusTooltipContent;
  children: React.ReactNode;
  focusable?: boolean;
}

interface TooltipCoords {
  left: number;
  top: number;
  placement: 'above' | 'below';
}

export const StatusTooltip: React.FC<StatusTooltipProps> = ({
  content,
  children,
  focusable = false,
}) => {
  const [coords, setCoords] = useState<TooltipCoords | null>(null);

  const openTooltip = (e: React.MouseEvent<HTMLElement> | React.FocusEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const placement: 'above' | 'below' = rect.top < 115 ? 'below' : 'above';
    const top = placement === 'above' ? rect.top - 8 : rect.bottom + 8;
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const left = Math.max(132, Math.min(viewportW - 132, rect.left + rect.width / 2));
    setCoords({ left, top, placement });
  };

  const closeTooltip = () => {
    setCoords(null);
  };

  useEffect(() => {
    if (!coords || typeof window === 'undefined') {
      return undefined;
    }
    const dismiss = () => setCoords(null);
    window.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
    };
  }, [coords !== null]);

  return (
    <>
      <span
        className="status-tooltip-trigger"
        tabIndex={focusable ? 0 : undefined}
        onMouseEnter={openTooltip}
        onMouseLeave={closeTooltip}
        onFocus={focusable ? openTooltip : undefined}
        onBlur={focusable ? closeTooltip : undefined}
      >
        {children}
      </span>
      {coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="tooltip"
            className={`status-tooltip-card tone-${content.tone} place-${coords.placement}`}
            style={{ left: coords.left, top: coords.top }}
          >
            <div className="status-tooltip-title">{content.title}</div>
            <div className="status-tooltip-body">{content.summary}</div>
            {content.cure && <div className="status-tooltip-cure">{content.cure}</div>}
          </div>,
          document.body
        )}
    </>
  );
};
