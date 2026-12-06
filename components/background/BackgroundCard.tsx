import React, { useMemo, useState } from 'react';
import { ClipboardList } from 'lucide-react';
import type { Patient } from '../../types';
import { backgroundProgress } from '../../services/background/questions';
import { Button, Card, CardHeader, cn } from '../ui';
import BackgroundDialog from './BackgroundDialog';

/**
 * How much of the background for the mortality review is filled in, by
 * section, with what is still open. Opens the form.
 */
const BackgroundCard: React.FC<{
  patient: Patient;
  canEdit: boolean;
  onSave?: (updated: Patient) => Promise<void> | void;
  userName: string;
  userEmail: string;
}> = ({ patient, canEdit, onSave, userName, userEmail }) => {
  const [open, setOpen] = useState(false);
  const progress = useMemo(() => backgroundProgress(patient), [patient]);
  const missing = progress.sections.flatMap((s) => s.missing);
  const complete = progress.answered === progress.asked;
  const editable = canEdit && !!onSave;

  return (
    <Card padding="sm">
      <CardHeader
        icon={<ClipboardList className="h-4 w-4" />}
        title="Background for review"
        description={complete
          ? 'Complete: AI Analysis can use every detail for this baby.'
          : `${progress.answered} of ${progress.asked} answered. AI Analysis uses these to find gaps in care.`}
        action={editable ? (
          <Button size="sm" variant={complete ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>
            {complete ? 'Review' : 'Fill in'}
          </Button>
        ) : undefined}
      />
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
        <div className="h-full rounded-full bg-primary-600" style={{ width: `${progress.asked ? (progress.answered / progress.asked) * 100 : 0}%` }} />
      </div>
      <ul className="mt-3 flex flex-wrap gap-1.5">
        {progress.sections.map((s) => (
          <li key={s.id}>
            <span className={cn(
              'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
              s.answered === s.asked ? 'bg-success-50 text-success-700' : 'bg-surface-muted text-ink-muted ring-1 ring-line',
            )}>
              {s.label} {s.answered}/{s.asked}
            </span>
          </li>
        ))}
      </ul>
      {missing.length > 0 && (
        <p className="mt-2 text-xs text-ink-subtle">
          Still open: {missing.slice(0, 6).join(', ')}{missing.length > 6 ? ` and ${missing.length - 6} more` : ''}.
        </p>
      )}
      {open && onSave && (
        <BackgroundDialog
          patient={patient}
          open
          onClose={() => setOpen(false)}
          onSave={onSave}
          userName={userName}
          userEmail={userEmail}
        />
      )}
    </Card>
  );
};

export default BackgroundCard;
