import React from 'react';
import { motion } from 'framer-motion';

interface AnalyticsCardProps {
  children: React.ReactNode;
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  className?: string;
  headerGradient?: string;
}

const AnalyticsCard: React.FC<AnalyticsCardProps> = ({
  children,
  title,
  subtitle,
  icon,
  className = '',
}) => {
  return (
    <motion.div
      className={`flex h-full w-full flex-col overflow-hidden rounded-2xl border border-sky-100 bg-white shadow-sm ${className}`}
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
    >
      <div className="border-b border-sky-100 bg-sky-50/70 px-5 py-4">
        <div className="flex items-center gap-3">
          {icon && (
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-sky-100 bg-white text-sky-600">
              {icon}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
          </div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-5">{children}</div>
    </motion.div>
  );
};

export default AnalyticsCard;
