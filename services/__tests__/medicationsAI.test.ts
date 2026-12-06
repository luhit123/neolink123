import { beforeEach, describe, expect, it, vi } from 'vitest';

const ai = vi.hoisted(() => ({ consent: true, reply: '', calls: [] as Array<{ messages: Array<{ content: string }> }>, fail: false }));

vi.mock('../aiAnalysis/aiNarrative', () => ({ hasAIConsent: async () => ai.consent }));
vi.mock('../aiProxyClient', () => ({
  callOpenAIProxy: async (payload: { messages: Array<{ content: string }> }) => {
    ai.calls.push(payload);
    if (ai.fail) throw new Error('functions/unavailable');
    return { text: ai.reply };
  },
}));

import { extractOrders, orderContextFor } from '../medications/orderExtraction';

const patient = { name: 'Baby of Anjali Kalita', motherName: 'Anjali Kalita', unit: 'Neonatal Intensive Care Unit', age: 3, ageUnit: 'days' } as never;
const TEXT = 'Anjali Kalita baby, day 3. Culture positive. Plan: stop ampicillin. Start meropenem 20 mg/kg IV q8h for sepsis. Continue caffeine 5 mg/kg PO OD.';

describe('AI order reading', () => {
  beforeEach(() => {
    ai.consent = true;
    ai.fail = false;
    ai.calls = [];
  });

  it('sends no names, checks the reply against the text, and adds orders the AI missed', async () => {
    ai.reply = JSON.stringify({
      orders: [
        { drug: 'Meropenem', action: 'start', dose: '20 mg/kg', route: 'IV', frequency: 'q8h', indication: 'sepsis', evidence: 'Start meropenem 20 mg/kg IV q8h for sepsis' },
        { drug: 'Vancomycin', action: 'start', dose: '15 mg/kg', route: 'IV', frequency: 'q12h', evidence: 'start vancomycin 15 mg/kg' },
        { drug: 'Caffeine citrate', action: 'continue', dose: '5 mg/kg', route: 'PO', frequency: 'q24h', evidence: 'Continue caffeine 5 mg/kg PO OD' },
      ],
    });
    const r = await extractOrders(TEXT, orderContextFor(patient, ['Ampicillin', 'Caffeine citrate']));
    const sent = ai.calls[0].messages.map((m) => m.content).join('\n');
    expect(sent).not.toMatch(/Anjali|Kalita/);
    expect(sent).toMatch(/\[name\] \[name\] baby/);
    expect(r.method).toBe('ai');
    const ids = r.orders.map((o) => o.drugId);
    expect(ids).toContain('meropenem');
    expect(ids).not.toContain('vancomycin'); // invented: not in the text
    expect(ids).toContain('ampicillin'); // missed by the AI, read on the device
    expect(r.orders.find((o) => o.drugId === 'ampicillin')?.action).toBe('stop');
    expect(r.note).toMatch(/1 suggestion was left out/);
  });

  it('reads on the device when AI is off, or fails', async () => {
    ai.consent = false;
    const off = await extractOrders(TEXT, orderContextFor(patient, []));
    expect(off.method).toBe('on-device');
    expect(off.note).toMatch(/AI is off/);
    expect(ai.calls).toHaveLength(0);

    ai.consent = true;
    ai.fail = true;
    const failed = await extractOrders(TEXT, orderContextFor(patient, []));
    expect(failed.method).toBe('on-device');
    expect(failed.orders.map((o) => o.drugId)).toEqual(expect.arrayContaining(['ampicillin', 'meropenem', 'caffeine']));
  });
});
