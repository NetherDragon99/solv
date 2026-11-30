import React from 'react';
import { useHorizontalScroll } from '../hooks/useHorizontalScroll';

interface HorizontalScrollStripProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

/**
 * Reusable horizontal scroll container that enables mouse-wheel (`deltaY` -> `scrollLeft`)
 * and click-drag scrolling on desktop while keeping native touch/trackpad swipes untouched.
 */
export const HorizontalScrollStrip: React.FC<HorizontalScrollStripProps> = ({
  children,
  className = '',
  ...rest
}) => {
  const scrollRef = useHorizontalScroll<HTMLDivElement>();

  return (
    <div ref={scrollRef} className={className} {...rest}>
      {children}
    </div>
  );
};
