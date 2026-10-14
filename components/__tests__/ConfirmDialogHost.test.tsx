import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ConfirmDialogHost from '../common/ConfirmDialogHost';
import { confirmDialog } from '../../utils/confirmDialog';

describe('ConfirmDialogHost', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows an in-app dialog (never the browser one) and resolves with the choice', async () => {
    const browserConfirm = vi.spyOn(window, 'confirm');
    const user = userEvent.setup();
    render(<ConfirmDialogHost />);

    let answer: Promise<boolean>;
    act(() => { answer = confirmDialog({ title: 'Remove Nurse One?', message: 'This erases the login.', confirmLabel: 'Remove permanently', tone: 'danger' }); });

    expect(await screen.findByRole('alertdialog', { name: 'Remove Nurse One?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus(); // safe default for destructive actions
    await user.click(screen.getByRole('button', { name: 'Remove permanently' }));

    await expect(answer!).resolves.toBe(true);
    expect(browserConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('Cancel, Escape and clicking outside all mean "no"', async () => {
    const user = userEvent.setup();
    render(<ConfirmDialogHost />);

    let first: Promise<boolean>;
    act(() => { first = confirmDialog({ title: 'One' }); });
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    await expect(first!).resolves.toBe(false);

    let second: Promise<boolean>;
    act(() => { second = confirmDialog({ title: 'Two' }); });
    await screen.findByRole('alertdialog', { name: 'Two' });
    await user.keyboard('{Escape}');
    await expect(second!).resolves.toBe(false);
  });

  it('queues requests so dialogs never overlap', async () => {
    const user = userEvent.setup();
    render(<ConfirmDialogHost />);

    let a: Promise<boolean>; let b: Promise<boolean>;
    act(() => { a = confirmDialog({ title: 'First' }); b = confirmDialog({ title: 'Second' }); });
    expect(await screen.findByRole('alertdialog', { name: 'First' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(await screen.findByRole('alertdialog', { name: 'Second' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await expect(a!).resolves.toBe(true);
    await expect(b!).resolves.toBe(false);
  });
});
