import React, { useMemo } from 'react';
import { renderAcademicHtml } from '../utils/academicContent';

interface AcademicTextProps {
  html: string;
  className?: string;
}

export const AcademicText: React.FC<AcademicTextProps> = ({ html, className = '' }) => {
  const sanitized = useMemo(() => renderAcademicHtml(html), [html]);

  return (
    <div
      className={`academic-prose leading-relaxed text-slate-800 ${className}`}
      dangerouslySetInnerHTML={{ __html: sanitized }}
    />
  );
};
