/**
 * Glassmorphism Design System for Neolink Healthcare App
 *
 * Medical-grade sky blue / white tokens for a clean clinical interface.
 */

export const glassmorphism = {
  /**
   * Backdrop blur variations for glass effect
   */
  backdrop: {
    light: 'backdrop-blur-xl bg-white/70',
    medium: 'backdrop-blur-2xl bg-white/85',
    heavy: 'backdrop-blur-3xl bg-white/95',
    // Default tinted glass — soft clinical sky
    tinted: 'backdrop-blur-xl bg-gradient-to-br from-white/80 to-sky-50/80',
    tintedPink: 'backdrop-blur-xl bg-gradient-to-br from-white/80 to-sky-50/80',
    tintedPurple: 'backdrop-blur-xl bg-gradient-to-br from-white/80 to-sky-50/70',
    tintedGreen: 'backdrop-blur-xl bg-gradient-to-br from-white/70 to-emerald-50/70',
    dark: 'backdrop-blur-xl bg-slate-900/80',
    darkTinted: 'backdrop-blur-xl bg-gradient-to-br from-slate-900/80 to-slate-800/80',
  },

  /**
   * Border styles with subtle opacity and glows
   */
  border: {
    light: 'border border-sky-100/80',
    medium: 'border border-sky-200/70',
    heavy: 'border border-sky-200',
    glow: 'border border-sky-200/60 shadow-lg shadow-sky-500/10',
    glowPink: 'border border-sky-200/60 shadow-lg shadow-sky-500/12',
    glowPurple: 'border border-sky-200/60 shadow-lg shadow-sky-500/10',
    glowGreen: 'border border-white/30 shadow-lg shadow-emerald-500/10',
    glowRed: 'border border-white/30 shadow-lg shadow-red-500/10',
    glowYellow: 'border border-white/30 shadow-lg shadow-amber-500/10',
  },

  /**
   * Shadow elevations for depth hierarchy
   */
  shadow: {
    soft: 'shadow-2xl shadow-black/5',
    elevated: 'shadow-2xl shadow-sky-500/15',
    floating: 'shadow-[0_20px_70px_-10px_rgba(14,165,233,0.22)]',
    floatingHover: 'shadow-[0_25px_80px_-10px_rgba(14,165,233,0.30)]',
    card: 'shadow-[0_8px_30px_rgba(14,165,233,0.08)]',
    cardHover: 'shadow-[0_12px_40px_rgba(14,165,233,0.12)]',
    inner: 'shadow-inner shadow-black/10',
  },

  /**
   * Animation configurations (for Framer Motion)
   */
  animation: {
    spring: {
      type: 'spring' as const,
      stiffness: 300,
      damping: 25,
    },
    springBouncy: {
      type: 'spring' as const,
      stiffness: 400,
      damping: 20,
    },
    springSmooth: {
      type: 'spring' as const,
      stiffness: 200,
      damping: 30,
    },
    smooth: {
      duration: 0.3,
      ease: [0.4, 0, 0.2, 1] as [number, number, number, number],
    },
    fast: {
      duration: 0.15,
      ease: [0.4, 0, 0.2, 1] as [number, number, number, number],
    },
    slow: {
      duration: 0.5,
      ease: [0.4, 0, 0.2, 1] as [number, number, number, number],
    },
  },

  /**
   * Gradient backgrounds — medical sky primary
   */
  gradient: {
    primary: 'bg-gradient-to-br from-sky-400 to-sky-600',
    primarySubtle: 'bg-gradient-to-br from-sky-50 to-sky-100',
    success: 'bg-gradient-to-br from-emerald-400 to-green-600',
    successSubtle: 'bg-gradient-to-br from-emerald-50 to-green-100',
    warning: 'bg-gradient-to-br from-amber-400 to-orange-500',
    warningSubtle: 'bg-gradient-to-br from-amber-50 to-orange-100',
    danger: 'bg-gradient-to-br from-red-400 to-rose-600',
    dangerSubtle: 'bg-gradient-to-br from-red-50 to-rose-100',
    purple: 'bg-gradient-to-br from-sky-400 to-cyan-600',
    purpleSubtle: 'bg-gradient-to-br from-sky-50 to-cyan-100',
    glass: 'bg-gradient-to-br from-white/40 to-white/10',
  },

  /**
   * Status-based glow colors for patient priorities
   */
  statusGlow: {
    critical: 'border-2 border-red-300 shadow-[0_0_30px_rgba(239,68,68,0.35)]',
    urgent: 'border-2 border-orange-300 shadow-[0_0_20px_rgba(249,115,22,0.28)]',
    routine: 'border border-sky-200 shadow-[0_0_15px_rgba(14,165,233,0.14)]',
    improving: 'border border-emerald-200 shadow-[0_0_15px_rgba(16,185,129,0.2)]',
  },

  /**
   * Common class combinations for components
   */
  components: {
    card: 'backdrop-blur-xl bg-white/85 border border-sky-100 rounded-2xl shadow-[0_12px_40px_-12px_rgba(14,165,233,0.18)] transition-all duration-300',
    cardHover: 'hover:shadow-[0_18px_48px_-12px_rgba(14,165,233,0.24)] hover:bg-white',
    button: 'backdrop-blur-lg bg-white/80 border border-sky-100 rounded-xl shadow-sm hover:bg-sky-50/80 transition-all duration-200',
    input: 'backdrop-blur-lg bg-white border border-sky-200 rounded-lg shadow-sm focus:bg-white focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20 transition-all',
    modal: 'backdrop-blur-2xl bg-white/95 border border-sky-100 rounded-3xl shadow-[0_30px_90px_-10px_rgba(14,165,233,0.18)]',
    chip: 'backdrop-blur-lg bg-sky-50 border border-sky-100 rounded-full px-4 py-1.5 text-sm font-medium text-sky-800 shadow-sm',
  },
};

/**
 * Utility function to combine glassmorphism classes
 */
export const glassClasses = (...classes: string[]) => {
  return classes.filter(Boolean).join(' ');
};

/**
 * Priority-based styling helper
 */
export const getPriorityStyle = (priority: 'critical' | 'urgent' | 'routine' | 'improving' = 'routine') => {
  return glassmorphism.statusGlow[priority];
};

/**
 * Outcome-based color scheme
 */
export const outcomeColors = {
  'In Progress': {
    bg: 'bg-sky-500',
    text: 'text-sky-700',
    border: 'border-sky-300',
    glow: 'shadow-[0_0_15px_rgba(14,165,233,0.2)]',
    subtle: 'bg-sky-50',
  },
  'Discharged': {
    bg: 'bg-green-500',
    text: 'text-green-700',
    border: 'border-green-300',
    glow: 'shadow-[0_0_15px_rgba(34,197,94,0.2)]',
    subtle: 'bg-green-50',
  },
  'Deceased': {
    bg: 'bg-red-500',
    text: 'text-red-700',
    border: 'border-red-300',
    glow: 'shadow-[0_0_15px_rgba(239,68,68,0.2)]',
    subtle: 'bg-red-50',
  },
  'Referred': {
    bg: 'bg-orange-500',
    text: 'text-orange-700',
    border: 'border-orange-300',
    glow: 'shadow-[0_0_15px_rgba(249,115,22,0.2)]',
    subtle: 'bg-orange-50',
  },
  'Step Down': {
    bg: 'bg-cyan-500',
    text: 'text-cyan-700',
    border: 'border-cyan-300',
    glow: 'shadow-[0_0_15px_rgba(6,182,212,0.2)]',
    subtle: 'bg-cyan-50',
  },
} as const;

/**
 * Unit-based color scheme — clinical differentiation within medical blues/teals
 */
export const unitColors = {
  NICU: {
    primary: 'from-sky-400 to-cyan-600',
    light: 'from-sky-50 to-cyan-100',
    glow: 'shadow-cyan-500/20',
  },
  PICU: {
    primary: 'from-blue-400 to-sky-600',
    light: 'from-blue-50 to-sky-100',
    glow: 'shadow-sky-500/20',
  },
  SNCU: {
    primary: 'from-teal-400 to-emerald-600',
    light: 'from-teal-50 to-emerald-100',
    glow: 'shadow-emerald-500/20',
  },
  HDU: {
    primary: 'from-amber-400 to-orange-500',
    light: 'from-amber-50 to-orange-100',
    glow: 'shadow-orange-500/20',
  },
  'General Ward': {
    primary: 'from-slate-400 to-slate-600',
    light: 'from-slate-50 to-slate-100',
    glow: 'shadow-slate-500/20',
  },
} as const;

export default glassmorphism;
