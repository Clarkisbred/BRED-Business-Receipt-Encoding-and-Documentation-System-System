import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ModuleSelect } from './ModuleSelect';

describe('ModuleSelect', () => {
  it('filters options and selects the active result with the keyboard', () => {
    const onChange = vi.fn();
    render(
      <label className="module-field">
        <span>Project</span>
        <ModuleSelect value="" onChange={onChange}>
          <option value="">All projects</option>
          <option value="project-1">North site</option>
          <option value="project-2">South site</option>
        </ModuleSelect>
      </label>,
    );

    const combobox = screen.getByRole('combobox', { name: 'Project' });
    fireEvent.change(combobox, { target: { value: 'north' } });
    expect(screen.getByRole('option', { name: 'North site' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'South site' })).not.toBeInTheDocument();

    fireEvent.keyDown(combobox, { key: 'ArrowDown' });
    fireEvent.keyDown(combobox, { key: 'Enter' });

    expect(onChange).toHaveBeenLastCalledWith({ target: { value: 'project-1' } });
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });
});
