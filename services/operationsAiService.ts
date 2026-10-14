import { callOpenAIProxy } from './aiProxyClient';
import { OperationsOverview } from './operationsIntelligenceService';

export interface OperationsPriority {
  title: string;
  reason: string;
  action: string;
  urgency: 'urgent' | 'next shift' | 'improvement';
}

export interface OperationsBrief {
  executiveSummary: string;
  priorities: OperationsPriority[];
  generatedAt: string;
  source: 'ai' | 'deterministic fallback';
  limitations: string[];
}

const fallbackBrief = (overview: OperationsOverview): OperationsBrief => {
  const priorities: OperationsPriority[] = [];
  const urgent = overview.surveillance.filter((item) => item.level === 'Urgent review').length;
  const priority = overview.surveillance.filter((item) => item.level === 'Priority review').length;
  const occupancyAlert = overview.occupancy.find((item) => (item.occupancyRate || 0) >= 90);

  if (urgent > 0) {
    priorities.push({
      title: `${urgent} patient${urgent === 1 ? '' : 's'} need urgent review`,
      reason: 'Structured observations or recent documentation contain high-concern signals.',
      action: 'Open the patient list, verify the current bedside status, and document the escalation decision.',
      urgency: 'urgent',
    });
  }
  if (occupancyAlert) {
    priorities.push({
      title: `${occupancyAlert.unit} capacity is under pressure`,
      reason: `${occupancyAlert.occupancyRate}% of recorded capacity is occupied.`,
      action: 'Review expected discharges, step-down candidates, referrals, and transfer readiness.',
      urgency: 'next shift',
    });
  }
  if (overview.dataQuality.activeWithoutRecentObservation > 0) {
    priorities.push({
      title: 'Close observation documentation gaps',
      reason: `${overview.dataQuality.activeWithoutRecentObservation} active record${overview.dataQuality.activeWithoutRecentObservation === 1 ? '' : 's'} may not have a recent structured observation.`,
      action: 'Complete current vitals and assessment before relying on any automated prioritization.',
      urgency: 'next shift',
    });
  }
  if (overview.deaths28d > 0) {
    priorities.push({
      title: 'Complete the mortality learning loop',
      reason: `${overview.deaths28d} death${overview.deaths28d === 1 ? '' : 's'} recorded in the last 28 days.`,
      action: 'Review each death for chronology, modifiable factors, notification, and a named improvement action.',
      urgency: 'improvement',
    });
  }

  return {
    executiveSummary: overview.activePatients === 0
      ? 'No active admissions are currently recorded. Review data freshness before treating this as a capacity signal.'
      : `${overview.activePatients} active patient${overview.activePatients === 1 ? '' : 's'} are recorded. Prioritize bedside review of flagged patients, then use capacity and quality signals for the next shift plan.`,
    priorities: priorities.slice(0, 5),
    generatedAt: new Date().toISOString(),
    source: 'deterministic fallback',
    limitations: [
      'This is an operational screening brief, not a diagnosis, PEWS, mortality prediction, or treatment recommendation.',
      'The forecast is a baseline from recorded admissions and needs local validation before staffing or transfer decisions.',
    ],
  };
};

const cleanBrief = (value: unknown, generatedAt: string): OperationsBrief | null => {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Record<string, unknown>;
  const priorities = Array.isArray(candidate.priorities)
    ? candidate.priorities
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .slice(0, 5)
      .map((item) => ({
        title: String(item.title || 'Priority'),
        reason: String(item.reason || 'Review the recorded evidence.'),
        action: String(item.action || 'Verify with the clinical team.'),
        urgency: ['urgent', 'next shift', 'improvement'].includes(String(item.urgency))
          ? String(item.urgency) as OperationsPriority['urgency']
          : 'next shift',
      }))
    : [];

  const executiveSummary = String(candidate.executiveSummary || '').trim();
  if (!executiveSummary) return null;

  return {
    executiveSummary,
    priorities,
    generatedAt,
    source: 'ai',
    limitations: [
      'AI summarizes recorded aggregate data. It does not diagnose, score, or authorize treatment.',
      'Every priority must be verified against the live patient record and local clinical policy.',
    ],
  };
};

export const generateOperationsBrief = async (
  overview: OperationsOverview
): Promise<OperationsBrief> => {
  const fallback = fallbackBrief(overview);
  const generatedAt = new Date().toISOString();

  const safeContext = {
    activePatients: overview.activePatients,
    admissions24h: overview.admissions24h,
    admissions7d: overview.admissions7d,
    admissions28d: overview.admissions28d,
    deaths28d: overview.deaths28d,
    completedOutcomes28d: overview.completedOutcomes28d,
    caseFatalityRate28d: overview.caseFatalityRate28d,
    referrals28d: overview.referrals28d,
    discharges28d: overview.discharges28d,
    medianLengthOfStayDays: overview.medianLengthOfStayDays,
    forecastAdmissionsNext24h: overview.forecastAdmissionsNext24h,
    forecastBasisDays: overview.forecastBasisDays,
    peakAdmissionHour: overview.peakAdmissionHour,
    occupancy: overview.occupancy,
    qualityIndicators: overview.qualityIndicators,
    dataQuality: overview.dataQuality,
    surveillanceCounts: {
      urgent: overview.surveillance.filter((item) => item.level === 'Urgent review').length,
      priority: overview.surveillance.filter((item) => item.level === 'Priority review').length,
      dataGap: overview.surveillance.filter((item) => item.level === 'Data gap').length,
    },
  };

  const prompt = `You are an operations-improvement analyst supporting a PICU/NICU hospital command centre.
Use only the aggregate facts below. Do not identify patients. Do not diagnose, calculate a PEWS/PRISM score, recommend medicines, or invent a clinical fact.
Produce a concise shift brief that helps clinicians and administrators reduce preventable deterioration, morbidity, mortality, unsafe capacity pressure, and documentation gaps.
Prioritize actions that a hospital team can verify and act on today. Distinguish urgent bedside verification from next-shift operations and longer-term quality improvement.

Return only JSON:
{
  "executiveSummary": "one short paragraph",
  "priorities": [
    {"title":"short title","reason":"fact-based reason","action":"specific verification or system action","urgency":"urgent|next shift|improvement"}
  ]
}

Aggregate data:
${JSON.stringify(safeContext)}`;

  try {
    const response = await callOpenAIProxy({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a safety-conscious hospital quality-improvement analyst. Be concise, evidence-bound, and explicit about uncertainty.',
        },
        { role: 'user', content: prompt },
      ],
      temperature: 0.1,
      maxTokens: 1200,
      jsonMode: true,
    });
    const parsed = JSON.parse(response.text.replace(/```json|```/g, '').trim());
    return cleanBrief(parsed, generatedAt) || fallback;
  } catch (error) {
    console.error('Operations AI brief unavailable; using deterministic fallback');
    return fallback;
  }
};

