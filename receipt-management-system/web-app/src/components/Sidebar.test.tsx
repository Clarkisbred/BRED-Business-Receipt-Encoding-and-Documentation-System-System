import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Sidebar, SIDEBAR_WIDTH_PX } from './Sidebar';

describe('Sidebar', () => {
  afterEach(() => cleanup());

  it('uses the source sidebar width and filters navigation by the signed-in role', () => {
    const onNavigate = vi.fn();
    const onAccountClick = vi.fn();
    const { container } = render(
      <Sidebar
        role="encoder"
        fullName="Riley Encoder"
        email="riley@example.test"
        companyName="BRED Company"
        activeModule="DASHBOARD"
        onNavigate={onNavigate}
        onAccountClick={onAccountClick}
      />,
    );

    const sidebar = container.querySelector('aside.sidebar');
    expect(sidebar).not.toBeNull();
    expect(sidebar).toHaveStyle(`--sidebar-width: ${SIDEBAR_WIDTH_PX}px`);
    expect(SIDEBAR_WIDTH_PX).toBe(252);
    expect(container.querySelector('.brand-duck[aria-hidden="true"]')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Receipts' })).toBeInTheDocument();
    const duckyItem = screen.getByRole('button', { name: 'Ducky' });
    expect(duckyItem.querySelector('svg.lucide-bot')).not.toBeNull();
    expect(duckyItem.querySelector('img')).toBeNull();
    expect(container.querySelector('.profile-mark')).toHaveTextContent('RE');
    expect(screen.queryByRole('button', { name: 'Users' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Activity Log' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Companies' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'ACCOUNT' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Account details for Riley Encoder' }));
    expect(onAccountClick).toHaveBeenCalledOnce();

    const financialGroup = within(screen.getByRole('navigation', { name: 'Main navigation' }))
      .getByRole('region', { name: 'FINANCIAL & OPERATIONS' });
    expect(within(financialGroup).getAllByRole('button').map((button) => button.textContent?.trim()))
      .toEqual(['Billing & Finance', 'Royalties', 'Suppliers', 'Reports']);

    fireEvent.click(screen.getByRole('button', { name: 'Projects' }));
    expect(onNavigate).toHaveBeenCalledWith('PROJECTS');
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' }))
      .getByRole('heading', { name: 'PROJECT MANAGEMENT' })).toBeInTheDocument();
  });

  it('marks direct financial destinations as the active page', () => {
    render(
      <Sidebar
        role="admin"
        fullName="Riley Admin"
        email="riley@example.test"
        companyName="BRED Company"
        activeModule="ROYALTIES"
        onNavigate={vi.fn()}
        onAccountClick={vi.fn()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Royalties' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'Billing & Finance' })).toBeInTheDocument();
  });

  it('shows every workspace destination to creators and restricts administration by role', () => {
    const renderSidebar = (role: 'creator' | 'admin') => render(
      <Sidebar
        role={role}
        fullName="Riley"
        email="riley@example.test"
        companyName="BRED Company"
        activeModule="DASHBOARD"
        onNavigate={vi.fn()}
        onAccountClick={vi.fn()}
      />,
    );

    const creator = renderSidebar('creator');
    expect(within(screen.getByRole('navigation', { name: 'Main navigation' }))
      .getAllByRole('button').map((button) => button.textContent?.trim())).toEqual([
      'Dashboard',
      'Custom Messages',
      'Ducky',
      'Receipts',
      'Projects',
      'Live Project Map',
      'Construction',
      'Billing & Finance',
      'Royalties',
      'Suppliers',
      'Reports',
      'Users',
      'Activity Log',
      'Companies',
      'History',
      'Settings',
    ]);
    creator.unmount();

    renderSidebar('admin');
    expect(screen.getByRole('button', { name: 'Users' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Activity Log' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Companies' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'History' })).not.toBeInTheDocument();
  });
});
