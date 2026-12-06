import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Patient, Unit } from '../../types';

const NOTE = 'S: Day 6, 31-week preterm on CPAP\nA: FiO2 down to 35%\nR: CRP at 6 pm; watch SpO2 below 90';

vi.mock('../../services/openaiService', () => ({
  generateHandoffNote: vi.fn(async () => NOTE),
  generateRoundingSheet: vi.fn(async () => '1. Rina Das: CPAP, wean FiO2'),
}));

import SmartHandoff from '../SmartHandoff';

const patient = {
  id: 'p1',
  name: 'Rina Das',
  age: 6,
  ageUnit: 'days',
  gender: 'Female',
  unit: Unit.SNCU,
  admissionDate: '2026-12-01T06:00:00.000Z',
  diagnosis: 'Preterm, RDS',
  outcome: 'In Progress',
  institutionId: 'inst-1',
  progressNotes: [],
} as unknown as Patient;

describe('SmartHandoff', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows each handoff as short S / A / R lines and copies without a browser alert', async () => {
    const browserAlert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const user = userEvent.setup();
    render(<SmartHandoff patients={[patient]} unit={Unit.SNCU} onClose={() => {}} />);

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Write handoffs for 1 patient/ }));

    const line = await screen.findByText('Day 6, 31-week preterm on CPAP', { exact: false });
    expect(line.tagName).toBe('P');
    expect(line.querySelector('span')?.textContent).toBe('S');
    expect(screen.getByText('CRP at 6 pm; watch SpO2 below 90', { exact: false })).toBeInTheDocument();

    const copyButtons = screen.getAllByRole('button', { name: 'Copy' });
    await user.click(copyButtons[copyButtons.length - 1]);
    expect(await navigator.clipboard.readText()).toBe(NOTE);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
    expect(browserAlert).not.toHaveBeenCalled();
  });
});
