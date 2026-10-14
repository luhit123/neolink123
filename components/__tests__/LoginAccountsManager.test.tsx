import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const svc = vi.hoisted(() => ({
  listInstitutionStaff: vi.fn(),
  listAllLoginAccounts: vi.fn(),
  createInstitutionStaffAccount: vi.fn(),
  updateInstitutionStaffAccount: vi.fn(),
  resetInstitutionStaffPassword: vi.fn(),
  deleteInstitutionStaffAccount: vi.fn(),
}));
vi.mock('../../services/institutionStaffService', () => svc);
vi.mock('../CredentialsModal', () => ({
  default: ({ isOpen, password }: { isOpen: boolean; password: string }) =>
    isOpen ? <div data-testid="credentials">{password}</div> : null,
}));

import LoginAccountsManager from '../LoginAccountsManager';

const row = (over: Record<string, unknown>) => ({
  id: 'x', collection: 'approved_users', uid: 'x', email: 'x@a.org', displayName: 'X', role: 'Doctor',
  institutionId: 'hospA', institutionName: 'Hospital A', enabled: true, canManage: true, ...over,
});

describe('LoginAccountsManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
  });

  it('hospital admin: staff are manageable, Admin logins are read-only, Admin role not offered', async () => {
    svc.listInstitutionStaff.mockResolvedValue({
      viewerIsSuperAdmin: false,
      staff: [
        row({ id: 'adm', email: 'admin@a.org', displayName: 'Admin A', role: 'Admin', canManage: false }),
        row({ id: 'n1', email: 'nurse@a.org', displayName: 'Nurse One', role: 'Nurse' }),
      ],
    });
    render(<LoginAccountsManager mode={{ kind: 'institution', institutionId: 'hospA', institutionName: 'Hospital A' }} />);

    expect(await screen.findByText('Nurse One')).toBeInTheDocument();
    expect(screen.getByText('Managed by the NeoLink SuperAdmin')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Remove' })).toHaveLength(1);
    const roleSelect = screen.getAllByRole('combobox')[0];
    expect(within(roleSelect).queryByRole('option', { name: 'Admin' })).toBeNull();
  });

  it('creating a login shows the NeoLink-generated password once', async () => {
    svc.listInstitutionStaff.mockResolvedValue({ viewerIsSuperAdmin: false, staff: [] });
    svc.createInstitutionStaffAccount.mockResolvedValue({ initialPassword: 'Kp7m-Q2xr-9Hdw' });
    const user = userEvent.setup();
    render(<LoginAccountsManager mode={{ kind: 'institution', institutionId: 'hospA', institutionName: 'Hospital A' }} />);

    await user.type(screen.getByLabelText('Full name'), 'Dr New');
    await user.type(screen.getByLabelText('Email'), 'New@A.org');
    await user.click(screen.getByRole('button', { name: 'Create login' }));

    await waitFor(() => expect(svc.createInstitutionStaffAccount).toHaveBeenCalledWith({
      institutionId: 'hospA', displayName: 'Dr New', email: 'new@a.org', role: 'Doctor',
    }));
    expect(await screen.findByTestId('credentials')).toHaveTextContent('Kp7m-Q2xr-9Hdw');
  });

  it('remove asks for confirmation that the login is erased, and passes the account collection', async () => {
    svc.listInstitutionStaff.mockResolvedValue({ viewerIsSuperAdmin: true, staff: [row({ id: 'hospA', collection: 'institutions', role: 'Admin', displayName: 'Old Admin' })] });
    const user = userEvent.setup();
    render(<LoginAccountsManager mode={{ kind: 'institution', institutionId: 'hospA', institutionName: 'Hospital A' }} />);

    await user.click(await screen.findByRole('button', { name: 'Remove' }));
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('ERASES their sign-in account'));
    expect(svc.deleteInstitutionStaffAccount).toHaveBeenCalledWith('hospA', 'institutions');
  });

  it('SuperAdmin all-accounts view groups logins hospital-wise and filters by hospital', async () => {
    svc.listAllLoginAccounts.mockResolvedValue({
      institutions: [{ id: 'hospA', name: 'Hospital A', isActive: true }, { id: 'hospB', name: 'Hospital B', isActive: true }],
      accounts: [
        row({ id: 'a1', displayName: 'Doc A', institutionId: 'hospA', institutionName: 'Hospital A' }),
        row({ id: 'b1', displayName: 'Doc B', institutionId: 'hospB', institutionName: 'Hospital B' }),
        row({ id: 'o1', collection: 'officials', displayName: 'Officer', role: 'Official', institutionId: null, institutionName: '' }),
      ],
    });
    const user = userEvent.setup();
    render(<LoginAccountsManager mode={{ kind: 'all' }} />);

    expect(await screen.findByText('Officials (all hospitals)')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Hospital A/ })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Hospital B/ })).toBeInTheDocument();

    const filter = screen.getByDisplayValue('All hospitals');
    await user.selectOptions(filter, 'hospB');
    expect(screen.queryByText('Doc A')).toBeNull();
    expect(screen.getByText('Doc B')).toBeInTheDocument();
  });
});
